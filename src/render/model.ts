import type { PersonaKey } from "./personas.js";

export interface Sender {
  /** Shown on the card, e.g. "Priya", "Future you", "The crew". */
  name: string;
  /** Profile photo as a PNG/JPEG data URI. Filled in just before rendering, never stored. */
  avatar?: string;
  /** Slack user whose profile photo to use (fetched and cached at render time). */
  slackUserId?: string;
  /** Otherwise, a public photo URL from the ticket tool (fetched at render time). */
  photoUrl?: string;
  /** Illustrated avatar for made-up demo people. Used when there's no photo. */
  persona?: PersonaKey;
  /** Override the initials shown when there's no photo or persona. */
  initials?: string;
}

/** Everything needed to draw a job card. */
export interface JobCard {
  /** Short objective, e.g. "Fix the checkout bug". Rendered uppercase. */
  objective: string;
  sender: Sender;
  /** Follows the sender's name: "will appreciate this", "will really appreciate this". */
  line: string;
  /** One plain sentence, e.g. "Checkout times out on slow 3G." */
  detail: string;
  /** Small print, e.g. "ENG-142 · due tomorrow". */
  meta: string;
  /**
   * The ticket's own short title, when the objective says something else ("Take another look").
   * Done and closed messages use it, so they name the ticket.
   */
  title?: string;
}

/** What to call the ticket once it's done or closed. */
export const titleOf = (job: JobCard): string => job.title ?? job.objective;

/** The completed version of a job card. */
export interface DoneCard extends JobCard {
  /** Follows the sender's name after completion: "appreciated this". */
  thanks: string;
  rep: number;
  level: number;
  streakDays: number;
}
