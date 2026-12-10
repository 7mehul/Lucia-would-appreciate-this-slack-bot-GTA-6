import type { DoneCard, JobCard } from "../render/model.js";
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
  return { ...job, thanks, meta: `${key} · done`, rep: award.rep, level: award.level, streakDays: award.streakDays };
}
