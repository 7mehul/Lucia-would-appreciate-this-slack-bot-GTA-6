// Turns a ticket into the words on a card. Plain and predictable: AI-written titles can
// replace `objectiveFor` later, with this as the fallback.

import type { Task } from "../connectors/kit.js";
import { dueTime } from "./diff.js";

// Emoji, and the invisible bits that go with them: skin tones, flag letters, joiners.
const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u{FE0F}\u{200D}\u{20E3}\u{E0020}-\u{E007F}]/gu;

/** "[BE] ENG-142: checkout 504 on slow 3G 🔥" → "Checkout 504 on slow 3G" */
export function objectiveFor(title: string, maxLength = 44): string {
  let t = title
    .replace(EMOJI, "")
    .replace(/^\s*(\[[^\]]*\]\s*|\([^)]*\)\s*)+/, "") // leading [tags] and (tags)
    .replace(/^\s*[A-Z][A-Z0-9]+-\d+\s*[:\-–—]?\s*/, "") // leading ticket keys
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
    .replace(/[#>*_`~|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const first = text.match(/^.{12,}?[.!?](\s|$)/)?.[0]?.trim() ?? text;
  if (first) return first.length > maxLength ? `${first.slice(0, maxLength - 1).replace(/\s+\S*$/, "")}…` : first;
  const bits = [task.priority && task.priority !== "none" ? `${cap(task.priority)} priority` : "", task.project ?? ""];
  return bits.filter(Boolean).join(" · ") || "No description yet.";
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "ENG-142 · due tomorrow", "ENG-142 · 2 days overdue", "ENG-142 · Payments". */
export function metaFor(task: Task, now = new Date()): string {
  if (!task.dueAt) return [task.key, task.project].filter(Boolean).join(" · ");
  const due = new Date(dueTime(task.dueAt));
  const days = Math.round((startOfDay(due) - startOfDay(now)) / 86_400_000);
  let when: string;
  if (days < -1) when = `${-days} days overdue`;
  else if (days === -1) when = "1 day overdue";
  else if (days === 0) when = due.getTime() < now.getTime() ? "overdue" : "due today";
  else if (days === 1) when = "due tomorrow";
  else if (days < 7) when = `due ${due.toLocaleDateString("en-US", { weekday: "long" })}`;
  else when = `due ${due.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
  return `${task.key} · ${when}`;
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
