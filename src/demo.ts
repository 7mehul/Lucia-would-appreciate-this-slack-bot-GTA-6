import { doneCardFor } from "./core/done.js";
import type { DoneCard, JobCard } from "./render/model.js";

// Sample jobs for `/crew demo` and the preview script.
export const demoJobs: Record<string, JobCard> = {
  assigned: {
    objective: "Fix the checkout bug",
    sender: { name: "Priya", persona: "priya" },
    line: "will appreciate this",
    detail: "Checkout times out on slow 3G.",
    meta: "ENG-142 · due tomorrow",
  },
  self: {
    objective: "Ship the pricing page",
    sender: { name: "Future you", persona: "future-you" },
    line: "will appreciate this",
    detail: "Final copy and the annual-plan toggle.",
    meta: "WEB-88 · due Friday",
  },
  crew: {
    objective: "Rotate the API keys",
    sender: { name: "The crew", persona: "crew" },
    line: "will appreciate this",
    detail: "Quarterly rotation for the payments service.",
    meta: "OPS-31 · due tomorrow",
  },
  overdue: {
    objective: "Fix the checkout bug",
    sender: { name: "Priya", persona: "priya" },
    line: "will really appreciate this",
    detail: "Checkout times out on slow 3G.",
    meta: "ENG-142 · 2 days overdue",
  },
  long: {
    objective: "Migrate billing webhooks to v2",
    sender: { name: "Marcus", persona: "marcus" },
    line: "will appreciate this",
    detail: "Stripe deprecates the v1 endpoints at the end of the quarter, so every handler needs a port.",
    meta: "PAY-204 · due in 3 days",
  },
};

/** Demo jobs always earn the same rep, so the preview images stay the same. */
export function demoDone(job: JobCard): DoneCard {
  return doneCardFor(job, { rep: 150, level: 4, streakDays: 4 });
}
