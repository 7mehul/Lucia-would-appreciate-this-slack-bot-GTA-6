// Turns a task into the job card people see.

import type { Task } from "../connectors/kit.js";
import type { JobCard, Sender } from "../render/model.js";
import { isOverdue } from "./diff.js";
import { detailFor, metaFor, objectiveFor } from "./titles.js";

export type CardKind = "assigned" | "reopened" | "overdue";

export function jobFor(task: Task, sender: Sender, kind: CardKind, now = new Date()): JobCard {
  const late = kind === "overdue" || isOverdue(task, now.getTime());
  return {
    objective: kind === "reopened" ? "Take another look" : objectiveFor(task.title),
    sender,
    line: late ? "will really appreciate this" : "will appreciate this",
    detail: kind === "reopened" ? objectiveFor(task.title, 90) : detailFor(task),
    meta: metaFor(task, now),
    ...(kind === "reopened" ? { title: objectiveFor(task.title) } : {}),
  };
}
