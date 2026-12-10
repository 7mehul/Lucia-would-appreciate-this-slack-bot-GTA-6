// Renders sample cards to ./preview so you can check the look without Slack.
// Usage: npm run preview
import { mkdirSync, writeFileSync } from "node:fs";
import { demoDone, demoJobs } from "../src/demo.js";
import { renderDoneCardPng, renderDoneFramePng, renderDoneGif, renderJobCardPng } from "../src/render/render.js";

const outDir = new URL("../preview/", import.meta.url);
mkdirSync(outDir, { recursive: true });

function save(name: string, buf: Buffer) {
  writeFileSync(new URL(name, outDir), buf);
  console.log(`${name.padEnd(22)} ${(buf.length / 1024).toFixed(0).padStart(5)} KB`);
}

async function timed<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const start = performance.now();
  const result = await fn();
  console.log(`  ${label}: ${Math.round(performance.now() - start)} ms`);
  return result;
}

for (const [key, job] of Object.entries(demoJobs)) {
  save(`job-${key}.png`, await timed(`job-${key}`, () => renderJobCardPng(job)));
}

const done = demoDone(demoJobs.assigned!);
save("done-final.png", await renderDoneCardPng(done));
save("done.gif", await timed("done.gif", () => renderDoneGif(done)));

// PREVIEW_FRAMES=3,8,14 also writes those animation frames as PNGs.
for (const f of (process.env.PREVIEW_FRAMES ?? "").split(",").filter(Boolean).map(Number)) {
  save(`done-frame-${String(f).padStart(2, "0")}.png`, await renderDoneFramePng(done, f));
}
