// The game layer: rep, levels and streaks.

import type { Priority } from "../connectors/kit.js";
import type { Store } from "./store.js";

const REP: Record<Priority, number> = { urgent: 250, high: 200, medium: 150, low: 100, none: 100 };
export const REP_PER_LEVEL = 500;

export interface Award {
  rep: number;
  level: number;
  streakDays: number;
}

const day = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

export function awardRep(store: Store, slackUserId: string, priority: Priority | undefined, now = new Date()): Award {
  const p = store.player(slackUserId);
  const gained = REP[priority ?? "none"];
  const today = day(now);
  const yesterday = day(new Date(now.getTime() - 86_400_000));
  if (p.lastDoneDay === yesterday) p.streakDays += 1;
  else if (p.lastDoneDay !== today) p.streakDays = 1;
  p.lastDoneDay = today;
  p.rep += gained;
  p.jobsDone += 1;
  store.save();
  return { rep: gained, level: levelFor(p.rep), streakDays: p.streakDays };
}

/** The streak as of today: it only counts if the last job was done today or yesterday. */
export function currentStreak(p: { streakDays: number; lastDoneDay?: string }, now = new Date()): number {
  const yesterday = day(new Date(now.getTime() - 86_400_000));
  return p.lastDoneDay === day(now) || p.lastDoneDay === yesterday ? p.streakDays : 0;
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
