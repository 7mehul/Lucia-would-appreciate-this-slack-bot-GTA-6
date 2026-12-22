// What changed? Compares the last version of a task Crew saw with the new one.
// Connectors never have to work this out themselves.

import type { Task } from "../connectors/kit.js";
import { dayIn } from "./days.js";

export type TaskEvent = "assigned" | "reopened" | "completed" | "canceled";

export function diffTask(prev: Task | undefined, next: Task): TaskEvent[] {
  const events: TaskEvent[] = [];
  const isOpen = next.status === "open";
  const assigneeChanged = prev?.assignee?.id !== next.assignee?.id;

  if (isOpen && next.assignee) {
    if (!prev || assigneeChanged) events.push("assigned");
    else if (prev.status !== "open") events.push("reopened");
  }
  if (prev?.status === "open" && next.status === "done") events.push("completed");
  if (prev?.status === "open" && next.status === "canceled") events.push("canceled");
  return events;
}

/** The day it's due where `zone` is. A due date without a time is the same day everywhere. */
export function dueDay(dueAt: string, zone?: string): string {
  return isDateOnly(dueAt) ? dueAt : dayIn(Date.parse(dueAt), zone);
}

/** Due dates without a time run until the end of that day, wherever `zone` is. */
export function isOverdue(task: Task, now = Date.now(), zone?: string): boolean {
  if (task.status !== "open" || !task.dueAt) return false;
  return isDateOnly(task.dueAt) ? task.dueAt < dayIn(now, zone) : Date.parse(task.dueAt) < now;
}

const isDateOnly = (dueAt: string) => /^\d{4}-\d{2}-\d{2}$/.test(dueAt);
