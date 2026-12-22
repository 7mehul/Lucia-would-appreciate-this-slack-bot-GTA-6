// Who is the card "from"? The rules that make the joke land.

import type { Person } from "../connectors/kit.js";
import type { Sender } from "../render/model.js";

export interface SenderInput {
  assignee: Person;
  /** Unknown in previews (`npm run connector:try`). */
  assigneeSlack?: string;
  assignedBy?: Person;
  assignedBySlack?: string;
}

export const theCrew: Sender = { name: "The crew", persona: "crew" };

export function senderFor({ assignee, assigneeSlack, assignedBy, assignedBySlack }: SenderInput): Sender {
  // Nobody, or a robot: the whole crew is asking.
  if (!assignedBy || assignedBy.isBot) return theCrew;
  // You did it to yourself: future you will appreciate it.
  if (assignedBy.id === assignee.id || (assignedBySlack && assignedBySlack === assigneeSlack)) {
    const photo = assigneeSlack ? { slackUserId: assigneeSlack } : assignee.avatarUrl ? { photoUrl: assignee.avatarUrl } : {};
    return { name: "Future you", persona: "future-you", ...photo };
  }
  // A teammate. First name only, with their Slack photo if we know them, else the tool's.
  return {
    name: firstName(assignedBy.name),
    ...(assignedBySlack ? { slackUserId: assignedBySlack } : assignedBy.avatarUrl ? { photoUrl: assignedBy.avatarUrl } : {}),
  };
}

/** What can follow a comma in a name without being a first name. */
const AFTER_COMMA = /^(jr|sr|esq|ph\.?d|m\.?d|mba|cpa|inc|ltd|llc)\b|^(II|III|IV)\b/i;

/** "Sam Rivera" → "Sam", and so is "Rivera, Sam", as some companies write it. */
export function firstName(name: string): string {
  const [, afterComma] = name.trim().match(/^[^,()]+,\s*(\p{L}[^,]*)$/u) ?? [];
  const given = afterComma && !AFTER_COMMA.test(afterComma) ? afterComma : name.trim();
  return given.split(/\s+/)[0] || name;
}
