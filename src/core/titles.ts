// Turns a ticket into the words on a card. Plain and predictable: AI-written titles can
// replace `objectiveFor` later, with this as the fallback.

import type { Task } from "../connectors/kit.js";
import { dayIn, dayNumber, nameDay } from "./days.js";
import { dueDay, isOverdue } from "./diff.js";

// Emoji, and the invisible bits that go with them: skin tones, flag letters, joiners.
const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u{FE0F}\u{200D}\u{20E3}\u{E0020}-\u{E007F}]/gu;

/** Not ticket keys, though they look like them: "UTF-8", "SHA-256", "CVE-2026-1234". */
const NOT_A_KEY = /^(UTF|SHA|ISO|RFC|CVE|AES|RSA|MD|PEP|COVID)-/;

/**
 * Drops a ticket key from the front of a title. The ticket's own project always counts
 * ("ENG-142 fix login" on ENG-142's card); others only if they're set apart, as in "PAY-7: refunds".
 */
function withoutKey(title: string, key: string): string {
  const [, found, apart] = title.match(/^\s*([A-Z][A-Z0-9]+-\d+)(\s*[:\-–—|]\s*|\s+|$)/) ?? [];
  if (!found || NOT_A_KEY.test(found)) return title;
  const own = found.split("-")[0] === key.split("-")[0];
  return own || apart?.trim() ? title.slice(title.indexOf(found) + found.length + apart!.length) : title;
}

/** "[BE] ENG-142: checkout 504 on slow 3G 🔥" → "Checkout 504 on slow 3G" */
export function objectiveFor(title: string, { key = "", maxLength = 44 } = {}): string {
  const untagged = title
    .replace(EMOJI, "")
    .replace(/^\s*(\[[^\]]*\]\s*|\([^)]*\)\s+)+/, ""); // leading [tags] and (tags), but not "(Re)design"
  let t = withoutKey(untagged, key)
    .replace(/\s+/g, " ")
    .trim();
  if (!t) t = title.trim() || "Untitled job";
  if (t.length > maxLength) {
    const cut = t.slice(0, maxLength - 1);
    t = `${cut.slice(0, cut.lastIndexOf(" ") > 20 ? cut.lastIndexOf(" ") : cut.length).replace(/[\s,;:.-]+$/, "")}…`;
  }
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** The first sentence of the description, or a short summary of the ticket. */
export function detailFor(task: Task, maxLength = 90): string {
  const text = (task.description ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(EMOJI, "")
    .replace(/^\s*(#{1,6}|>+)\s+/gm, " ") // headings and quotes
    .replace(/(?<![\p{L}\p{N}])[*_~`]+|[*_~`]+(?![\p{L}\p{N}])/gu, "") // *bold*, `code`, but not snake_case
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const first = text.match(/^.{12,}?[.!?](\s|$)/)?.[0]?.trim() ?? text;
  if (first) return first.length > maxLength ? `${first.slice(0, maxLength - 1).replace(/\s+\S*$/, "")}…` : first;
  const bits = [task.priority && task.priority !== "none" ? `${cap(task.priority)} priority` : "", task.project ?? ""];
  return bits.filter(Boolean).join(" · ") || "No description yet.";
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "ENG-142 · due tomorrow", "ENG-142 · 2 days overdue", "ENG-142 · Payments". `zone` is the reader's. */
export function metaFor(task: Task, now = new Date(), zone?: string): string {
  if (!task.dueAt) return [task.key, task.project].filter(Boolean).join(" · ");
  const due = dueDay(task.dueAt, zone);
  const days = dayNumber(due) - dayNumber(dayIn(now, zone));
  let when: string;
  if (days < -1) when = `${-days} days overdue`;
  else if (days === -1) when = "1 day overdue";
  else if (days === 0) when = isOverdue(task, now.getTime(), zone) ? "overdue" : "due today";
  else if (days === 1) when = "due tomorrow";
  else if (days < 7) when = `due ${nameDay(due, { weekday: "long" })}`;
  else when = `due ${nameDay(due, { month: "short", day: "numeric" })}`;
  return `${task.key} · ${when}`;
}
