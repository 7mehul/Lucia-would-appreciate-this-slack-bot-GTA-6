// Not every letter can be drawn. The card's fonts cover the Latin, Cyrillic and Greek alphabets.
// Slack itself can show anything, so for other scripts (Japanese, Arabic, Hindi…) the words go in
// the message under the card, and the card sticks to the ticket key.

import satori from "satori";
import { fonts, TITLE_FONT } from "./fonts.js";
import { h } from "./h.js";
import { titleOf, type JobCard } from "./model.js";

const OTHER_SCRIPT = /(?![\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}])\p{L}/u;

const canDraw = (text: string) => !OTHER_SCRIPT.test(text);

/** Does the message need to spell out what the card can't? */
export function needsText(m: JobCard): boolean {
  return ![m.objective, titleOf(m), m.sender.name, m.detail].every(canDraw);
}

/** Takes out what the fonts don't have (emoji, arrows, rare symbols), rather than drawing empty boxes. */
async function clean(text: string): Promise<string> {
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  const missing = new Set<string>();
  await satori(h("div", { style: { fontFamily: TITLE_FONT } }, text) as never, {
    width: 4000,
    height: 100,
    fonts: fonts(),
    // Satori calls this for every bit of text it has no letters for.
    loadAdditionalAsset: async (_language, segment) => {
      missing.add(segment);
      return [];
    },
  });
  let out = text;
  for (const m of [...missing].sort((a, b) => b.length - a.length)) {
    for (const part of [m, ...m]) if (part === m || !/[\x20-\x7e]/.test(part)) out = out.replaceAll(part, "");
  }
  return out.replace(/\s+/g, " ").trim();
}

/** The card with only what the fonts can draw. */
export async function legible<T extends JobCard>(m: T): Promise<T> {
  const key = m.meta.split(" · ")[0]?.trim() || "New job";
  const objective = canDraw(m.objective) ? await clean(m.objective) : "";
  const name = canDraw(m.sender.name) ? await clean(m.sender.name) : "";
  const meta = await clean(m.meta.split(" · ").filter(canDraw).join(" · "));
  return {
    ...m,
    objective: objective || key,
    detail: canDraw(m.objective) && canDraw(m.detail) ? await clean(m.detail) : "Read it below this card.",
    meta: meta || key,
    // No name to take initials from, so without a photo it's the crew's picture.
    sender: name ? { ...m.sender, name } : { persona: "crew", ...m.sender, name: "Your teammate" },
  };
}
