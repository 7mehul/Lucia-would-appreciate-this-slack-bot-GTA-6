import type { Sender } from "../render/model.js";
import { firstName } from "../core/sender.js";
import type { SlackClient } from "./files.js";

/**
 * Real people on the cards: Slack names and profile photos.
 *
 * Photos are downloaded and turned into data URIs just before rendering, and cached in
 * memory. They're never stored in messages or button values (Slack caps those at 2,000
 * characters).
 */

interface Person {
  firstName: string;
  photoUrl?: string;
  timeZone?: string;
}

const TEN_MINUTES = 10 * 60_000;
const people = new Map<string, { at: number; person: Promise<Person | undefined> }>();
const photos = new Map<string, Promise<string | undefined>>();

/** First name, photo and time zone of a Slack user, cached for ten minutes. */
export function slackPerson(client: SlackClient, userId: string): Promise<Person | undefined> {
  const hit = people.get(userId);
  if (hit && Date.now() - hit.at < TEN_MINUTES) return hit.person;
  const person = client.users
    .info({ user: userId })
    .then((res) => {
      const u = res.user;
      if (!u) return undefined;
      const p = u.profile ?? {};
      const full = p.real_name || u.real_name || p.display_name || u.name || "A teammate";
      return {
        // Slack makes "Rivera," the first name of "Rivera, Sam".
        firstName: p.first_name && !p.first_name.endsWith(",") ? p.first_name : firstName(full),
        photoUrl: p.image_192 || p.image_72,
        timeZone: u.tz,
      };
    })
    .catch(() => {
      people.delete(userId); // don't remember a hiccup: ask again next time
      return undefined;
    });
  people.set(userId, { at: Date.now(), person });
  return person;
}

/** Downloads a photo as a PNG/JPEG data URI. Slack's (and most tools') avatar URLs are public. */
function photoDataUri(url: string): Promise<string | undefined> {
  let photo = photos.get(url);
  if (!photo) {
    photo = (async () => {
      if (!url.startsWith("https://")) return undefined;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const type = res.headers.get("content-type")?.split(";")[0] ?? "";
        // The renderer reads PNG and JPEG.
        if (!/^image\/(png|jpe?g)$/.test(type)) return undefined;
        return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
      } catch {
        photos.delete(url); // this card goes without, but the next one tries again
        return undefined;
      }
    })();
    if (photos.size > 300) photos.delete(photos.keys().next().value!);
    photos.set(url, photo);
  }
  return photo;
}

/**
 * Fills in the sender's profile photo for rendering: their Slack photo, or else the ticket
 * tool's photo URL. Without one (or if the download fails) the card falls back to the
 * illustration or initials.
 */
export async function withPhoto<T extends { sender: Sender }>(client: SlackClient, card: T): Promise<T> {
  const { slackUserId, photoUrl, avatar: existing } = card.sender;
  if (existing || (!slackUserId && !photoUrl)) return card;
  const url = slackUserId ? (await slackPerson(client, slackUserId))?.photoUrl : photoUrl;
  const avatar = url ? await photoDataUri(url) : undefined;
  return avatar ? { ...card, sender: { ...card.sender, avatar } } : card;
}

let roster: { at: number; ids: Promise<string[]> } | undefined;

/** A random real teammate (not a bot, not `exceptUserId`), for demo jobs. */
export async function randomTeammate(client: SlackClient, exceptUserId: string): Promise<string | undefined> {
  if (!roster || Date.now() - roster.at > TEN_MINUTES) {
    const ids = client.users
      .list({ limit: 200 })
      .then((res) =>
        (res.members ?? [])
          .filter((m) => m.id && !m.deleted && !m.is_bot && !m.is_app_user && m.id !== "USLACKBOT")
          .map((m) => m.id!),
      )
      .catch(() => {
        roster = undefined;
        return [] as string[];
      });
    roster = { at: Date.now(), ids };
  }
  const others = (await roster.ids).filter((id) => id !== exceptUserId);
  return others[Math.floor(Math.random() * others.length)];
}
