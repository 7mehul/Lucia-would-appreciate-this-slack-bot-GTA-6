import { App, type LogLevel } from "@slack/bolt";
import { resolve } from "node:path";
import { loadConfig, readEnv } from "./config.js";
import { loadConnectors } from "./connectors/index.js";
import { Engine } from "./core/engine.js";
import { SlackIdentity } from "./core/identity.js";
import { Store } from "./core/store.js";
import { demoJobs } from "./demo.js";
import { renderJobCardPng } from "./render/render.js";
import { describe, registerButtons } from "./slack/buttons.js";
import { registerCommands } from "./slack/commands.js";
import { SlackDelivery } from "./slack/delivery.js";

const env = readEnv();
const config = loadConfig(env);
const dataDir = resolve(config.DATA_DIR);

const app = new App({
  token: config.SLACK_BOT_TOKEN,
  appToken: config.SLACK_APP_TOKEN,
  socketMode: true,
  logLevel: config.LOG_LEVEL as LogLevel,
  // Check the tokens in app.init() below, so bad tokens get a friendly message.
  deferInitialization: true,
});

let store: Store;
try {
  store = new Store(dataDir, (m) => app.logger.error(m));
} catch (err) {
  console.error(`Crew can't use its data folder (${dataDir}): ${describe(err)}\nCheck DATA_DIR, and that Crew is allowed to read and write there.`);
  process.exit(1);
}
const { connectors, problems } = loadConnectors(env, {
  fetch: globalThis.fetch,
  log: (m) => app.logger.info(m),
  dataDir,
});
if (problems.length) {
  console.error(`Crew can't start. Check your .env file:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  process.exit(1);
}

const delivery = new SlackDelivery(app.client);
const identity = new SlackIdentity(app.client, store);
const engine = new Engine({
  connectors,
  store,
  identity,
  delivery,
  log: app.logger,
  pollMs: config.POLL_SECONDS * 1000,
});

registerButtons(app, { engine, delivery, snoozeMinutes: config.SNOOZE_MINUTES });
registerCommands(app, { engine, store, delivery, identity });
app.error(async (err) => {
  app.logger.error(err);
});

// ---------- Start ----------

await renderJobCardPng(demoJobs.assigned!); // Warm up fonts and the renderer before the first click.
try {
  await app.init();
  const auth = await app.client.auth.test();
  await app.start();
  app.logger.info(`Crew is running in ${auth.team} as @${auth.user}. Open the Crew app in Slack, or type /crew demo.`);
} catch (err) {
  console.error(
    `Crew couldn't connect to Slack: ${describe(err)}\n` +
      "Check SLACK_BOT_TOKEN and SLACK_APP_TOKEN in .env, and that the app is installed to your workspace.",
  );
  process.exit(1);
}

if (connectors.length) await engine.start();
else app.logger.info("No ticket tool connected yet. Add Jira or Linear to .env (or CREW_SANDBOX=on to try it out).");

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    engine.stop();
    void app.stop().finally(() => {
      store.flush(); // anything that changed while Slack was closing
      process.exit(0);
    });
  });
}
