// Turns a task into the job card people see.

import type { Task } from "../connectors/kit.js";
import type { JobCard, Sender } from "../render/model.js";
import { isOverdue } from "./diff.js";
import { detailFor, metaFor, objectiveFor } from "./titles.js";

export type CardKind = "assigned" | "reopened" | "overdue";

export function jobFor(task: Task, sender: Sender, kind: CardKind, now = new Date(), zone?: string): JobCard {
  const late = kind === "overdue" || isOverdue(task, now.getTime(), zone);
  const objective = objectiveFor(task.title, { key: task.key });
  return {
    objective: kind === "reopened" ? "Take another look" : objective,
    sender,
    line: late ? "will really appreciate this" : "will appreciate this",
    detail: kind === "reopened" ? objectiveFor(task.title, { key: task.key, maxLength: 90 }) : detailFor(task),
    meta: metaFor(task, now, zone),
    ...(kind === "reopened" ? { title: objective } : {}),
  };
}
