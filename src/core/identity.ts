// Who is this person in Slack? Matches by email first, then by /crew link.

import type { Person } from "../connectors/kit.js";
import type { SlackClient } from "../slack/files.js";
import { slackPerson } from "../slack/people.js";
import { isTimeZone } from "./days.js";
import type { Store } from "./store.js";

export interface Identity {
  /** Undefined if they aren't in Slack. Throws if Slack couldn't say, so the caller can try again. */
  slackUserFor(connector: string, person: Person | undefined): Promise<string | undefined>;
  /** The Slack user with this email, if there is one. */
  slackUserByEmail(email: string): Promise<string | undefined>;
  /** Their time zone from their Slack profile, like "Europe/Paris". Undefined if it isn't known. */
  timeZone(slackUserId: string): Promise<string | undefined>;
}

const HOUR = 3_600_000;
/** Slack's ways of saying "nobody has that email". Any other error means "ask again later". */
const NOBODY = new Set(["users_not_found", "invalid_arguments"]);

export class SlackIdentity implements Identity {
  private readonly byEmail = new Map<string, { at: number; id?: string }>();

  constructor(
    private readonly client: SlackClient,
    private readonly store: Store,
  ) {}

  async slackUserFor(connector: string, person: Person | undefined): Promise<string | undefined> {
    if (!person) return undefined;
    if (person.slackUserId) return person.slackUserId;
    // Email wins over a link, so nobody can point someone else's tickets at themselves.
    const byEmail = person.email ? await this.slackUserByEmail(person.email) : undefined;
    return byEmail ?? this.store.link(connector, person.id);
  }

  async slackUserByEmail(address: string): Promise<string | undefined> {
    const email = address.toLowerCase();
    const hit = this.byEmail.get(email);
    // Remember matches for an hour and misses for ten minutes.
    if (hit && Date.now() - hit.at < (hit.id ? HOUR : HOUR / 6)) return hit.id;
    let id: string | undefined;
    try {
      const res = await this.client.users.lookupByEmail({ email });
      if (res.user && !res.user.deleted && !res.user.is_bot) id = res.user.id;
    } catch (err) {
      if (!NOBODY.has((err as { data?: { error?: string } }).data?.error ?? "")) throw err;
    }
    this.byEmail.set(email, { at: Date.now(), id });
    return id;
  }

  async timeZone(slackUserId: string): Promise<string | undefined> {
    const zone = (await slackPerson(this.client, slackUserId))?.timeZone;
    return zone && isTimeZone(zone) ? zone : undefined;
  }
}
