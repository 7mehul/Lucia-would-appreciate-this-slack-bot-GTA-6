// The game layer: rep, levels and streaks.

import type { Priority } from "../connectors/kit.js";
import { dayIn, dayNumber, isWeekend } from "./days.js";
import type { Store } from "./store.js";

const REP: Record<Priority, number> = { urgent: 250, high: 200, medium: 150, low: 100, none: 100 };
export const REP_PER_LEVEL = 500;

export interface Award {
  rep: number;
  level: number;
  streakDays: number;
}

type Streak = { streakDays: number; lastDoneDay?: string };

/** A streak lasts until a weekday goes by without a finished job. Weekends off don't break it. */
function isAlive(p: Streak, today: string): boolean {
  if (!p.lastDoneDay) return false;
  for (let day = dayNumber(p.lastDoneDay) + 1; day < dayNumber(today); day++) {
    if (!isWeekend(day)) return false;
  }
  return true;
}

/** `zone` is the person's time zone, so their day ends when theirs does, not the server's. */
export function awardRep(store: Store, slackUserId: string, priority: Priority | undefined, now = new Date(), zone?: string): Award {
  const p = store.player(slackUserId);
  const gained = REP[priority ?? "none"];
  const today = dayIn(now, zone);
  if (!p.lastDoneDay || dayNumber(p.lastDoneDay) < dayNumber(today)) {
    p.streakDays = isAlive(p, today) ? p.streakDays + 1 : 1;
    p.lastDoneDay = today;
  }
  p.rep += gained;
  p.jobsDone += 1;
  store.save();
  return { rep: gained, level: levelFor(p.rep), streakDays: p.streakDays };
}

/** The streak as of today, or 0 if it has lapsed. */
export function currentStreak(p: Streak, now = new Date(), zone?: string): number {
  return isAlive(p, dayIn(now, zone)) ? p.streakDays : 0;
}

/** For Undo. The streak stays: you did show up today. */
export function revokeRep(store: Store, slackUserId: string, gained: number): void {
  const p = store.player(slackUserId);
  p.rep = Math.max(0, p.rep - gained);
  p.jobsDone = Math.max(0, p.jobsDone - 1);
  store.save();
}

export function levelFor(rep: number): number {
  return 1 + Math.floor(rep / REP_PER_LEVEL);
}
