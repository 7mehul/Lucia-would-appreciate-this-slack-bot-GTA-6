// Try a connector against your real account, read-only: lists the tasks it finds and
// renders their cards to ./preview. It never changes anything in the tool.
// Usage: npm run connector:try -- linear [how many cards, default 3]

import { config as loadDotenv } from "dotenv";
import { mkdirSync, writeFileSync } from "node:fs";
import { connectorDefinitions, createConnector, envKeys, findDefinition } from "../src/connectors/index.js";
import { taskProblem } from "../src/connectors/kit.js";
import { jobFor } from "../src/core/jobs.js";
import { senderFor } from "../src/core/sender.js";
import { renderJobCardPng } from "../src/render/render.js";
import type { SlackClient } from "../src/slack/files.js";
import { withPhoto } from "../src/slack/people.js";

loadDotenv({ quiet: true });
const [id, howMany = "3"] = process.argv.slice(2);
const def = id ? findDefinition(id) : undefined;
if (!def) {
  console.error(`Usage: npm run connector:try -- <${connectorDefinitions.map((d) => d.id).join(" | ")}> [cards]`);
  process.exit(1);
}

const outDir = new URL("../preview/", import.meta.url);
mkdirSync(outDir, { recursive: true });
mkdirSync("data", { recursive: true });
const { connector, problems } = createConnector(def, process.env, { fetch, log: console.log, dataDir: "data" });
if (!connector) {
  console.error(`${def.name} needs these in .env (${envKeys(def).join(", ")}):\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  process.exit(1);
}

console.log(`${def.name}: connected as ${await connector.check()}`);
const tasks = await connector.fetchAssigned({});
console.log(`${tasks.length} open, assigned task${tasks.length === 1 ? "" : "s"}\n`);

let bad = 0;
for (const t of tasks) {
  const problem = taskProblem(t);
  if (problem) bad += 1;
  const due = t.dueAt ? ` · due ${t.dueAt}` : "";
  console.log(`${problem ? "✗" : "✓"} ${t.key.padEnd(10)} ${t.status.padEnd(8)} ${(t.assignee?.name ?? "-").padEnd(18)} ${t.title.slice(0, 60)}${due}`);
  if (problem) console.log(`    ${problem}`);
}

const sample = tasks.filter((t) => !taskProblem(t)).slice(0, Number(howMany) || 3);
if (sample.length) console.log(`\nRendering ${sample.length} card${sample.length === 1 ? "" : "s"}:`);
for (const t of sample) {
  const assignedBy = await connector.whoAssigned?.(t).catch((err: unknown) => {
    console.log(`  ${t.key}: whoAssigned failed: ${err instanceof Error ? err.message : String(err)}`);
    return undefined;
  });
  const job = jobFor(t, senderFor({ assignee: t.assignee!, assignedBy }), "assigned");
  // Without Slack, photos come from the tool's own avatar URLs.
  const png = await renderJobCardPng(await withPhoto(undefined as unknown as SlackClient, job));
  const name = `${def.id}-${t.key.replace(/[^\w-]/g, "_")}.png`;
  writeFileSync(new URL(name, outDir), png);
  console.log(`  preview/${name}  from ${job.sender.name}: "${job.objective}"`);
}
if (bad) {
  console.log(`\n${bad} task${bad === 1 ? "" : "s"} wouldn't be sent: fix what's listed above.`);
  process.exit(1);
}
