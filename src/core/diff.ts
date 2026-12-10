// What changed? Compares the last version of a task Crew saw with the new one.
// Connectors never have to work this out themselves.

import type { Task } from "../connectors/kit.js";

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

/** Due dates without a time count as due at the end of that day. */
export function dueTime(dueAt: string): number {
  return /^\d{4}-\d{2}-\d{2}$/.test(dueAt) ? Date.parse(`${dueAt}T23:59:59`) : Date.parse(dueAt);
}

export function isOverdue(task: Task, now = Date.now()): boolean {
  return task.status === "open" && !!task.dueAt && dueTime(task.dueAt) < now;
}
