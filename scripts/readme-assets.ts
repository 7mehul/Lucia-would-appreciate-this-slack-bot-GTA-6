// Renders the images used in the README into docs/assets.
// Usage: npm run assets
import { mkdirSync, writeFileSync } from "node:fs";
import { demoDone, demoJobs } from "../src/demo.js";
import type { JobCard } from "../src/render/model.js";
import { renderDoneGif, renderJobCardPng } from "../src/render/render.js";
import { CANVAS_WIDTH } from "../src/render/theme.js";

const outDir = new URL("../docs/assets/", import.meta.url);
mkdirSync(outDir, { recursive: true });

function save(name: string, buf: Buffer) {
  writeFileSync(new URL(name, outDir), buf);
  console.log(`${name.padEnd(24)} ${(buf.length / 1024).toFixed(0).padStart(5)} KB`);
}

// The repo's own job card.
const install: JobCard = {
  objective: "Install Crew",
  sender: { name: "Your team", persona: "crew" },
  line: "will appreciate this",
  detail: "A free Slack bot that turns tickets into game-style jobs.",
  meta: "CREW-1 · open source · MIT",
};

save("hero.png", await renderJobCardPng(install));
// GitHub's social preview wants about 1280 x 640.
save("social-preview.png", await renderJobCardPng(install, 1280 / CANVAS_WIDTH));

save("card-assigned.png", await renderJobCardPng(demoJobs.assigned!));
save("card-self.png", await renderJobCardPng(demoJobs.self!));
save("card-crew.png", await renderJobCardPng(demoJobs.crew!));
save("card-long.png", await renderJobCardPng(demoJobs.long!));

// Job card → Done → +♥, on a loop.
save("done-loop.gif", await renderDoneGif(demoDone(demoJobs.assigned!), { loop: true }));
