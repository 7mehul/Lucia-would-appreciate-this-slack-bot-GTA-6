import { titleOf, type DoneCard, type JobCard } from "../render/model.js";
import type { Award } from "./players.js";

/** The finished version of a job card: "Priya appreciated this", with the rep earned. */
export function doneCardFor(job: JobCard, award: Award): DoneCard {
  const thanks =
    job.sender.name === "Future you"
      ? "appreciated this. Thanks, past you."
      : job.line.includes("really")
        ? "appreciated this. Finally."
        : "appreciated this";
  const key = job.meta.split(" · ")[0] ?? "";
  // The finished card names the ticket, even if the open one said "Take another look".
  const { title: _title, ...card } = job;
  return { ...card, objective: titleOf(job), thanks, meta: `${key} · done`, rep: award.rep, level: award.level, streakDays: award.streakDays };
}
