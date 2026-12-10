// Who is this person in Slack? Checks /crew link first, then matches by email.

import type { Person } from "../connectors/kit.js";
import type { SlackClient } from "../slack/files.js";
import type { Store } from "./store.js";

export interface Identity {
  slackUserFor(connector: string, person: Person | undefined): Promise<string | undefined>;
}

const HOUR = 3_600_000;

export class SlackIdentity implements Identity {
  private readonly byEmail = new Map<string, { at: number; id?: string }>();

  constructor(
    private readonly client: SlackClient,
    private readonly store: Store,
  ) {}

  async slackUserFor(connector: string, person: Person | undefined): Promise<string | undefined> {
    if (!person) return undefined;
    if (person.slackUserId) return person.slackUserId;
    const linked = this.store.link(connector, person.id);
    if (linked) return linked;
    if (!person.email) return undefined;

    const email = person.email.toLowerCase();
    const hit = this.byEmail.get(email);
    // Remember matches for an hour and misses for ten minutes.
    if (hit && Date.now() - hit.at < (hit.id ? HOUR : HOUR / 6)) return hit.id;
    let id: string | undefined;
    try {
      const res = await this.client.users.lookupByEmail({ email });
      if (res.user && !res.user.deleted && !res.user.is_bot) id = res.user.id;
    } catch {
      id = undefined; // users_not_found, or the email isn't visible to us
    }
    this.byEmail.set(email, { at: Date.now(), id });
    return id;
  }
}
