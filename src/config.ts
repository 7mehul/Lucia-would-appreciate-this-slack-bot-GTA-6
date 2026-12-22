import { config as loadDotenv } from "dotenv";
import { z } from "zod";

const schema = z.object({
  SLACK_BOT_TOKEN: z
    .string({ error: "is missing (Slack app → OAuth & Permissions → Bot User OAuth Token)" })
    .startsWith("xoxb-", "should start with xoxb- (Slack app → OAuth & Permissions)"),
  SLACK_APP_TOKEN: z
    .string({ error: "is missing (Slack app → Basic Information → App-Level Tokens)" })
    .startsWith("xapp-", "should start with xapp- (Slack app → Basic Information → App-Level Tokens)"),
  SNOOZE_MINUTES: z.coerce.number().int().positive().default(60),
  /** How often to check ticket tools for changes. */
  POLL_SECONDS: z.coerce.number().int().min(10, "should be at least 10").default(60),
  /** Where Crew keeps its memory (crew-state.json). Keep it between restarts. */
  DATA_DIR: z.string().default("data"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type Config = z.infer<typeof schema>;

/**
 * The settings, read the way a .env file is meant. `docker run --env-file` and systemd pass each
 * line on as it is, with its "# comment" and quotes, so those are taken off here. Settings left
 * blank count as not set. (`fromFile` is what dotenv already read properly.)
 */
export function tidyEnv(env: NodeJS.ProcessEnv, fromFile: Record<string, string> = {}): NodeJS.ProcessEnv {
  const tidy = (value: string) => {
    const quoted = value.trim().match(/^(["'])((?:(?!\1).)*)\1(\s+#.*)?$/);
    return quoted ? quoted[2]! : value.replace(/(^|\s)#.*$/, "").trim();
  };
  return Object.fromEntries(
    Object.entries(env)
      .map(([key, value = ""]) => [key, value === fromFile[key] ? value.trim() : tidy(value)])
      .filter(([, value]) => value),
  );
}

/** Everything in .env and the environment. */
export function readEnv(): NodeJS.ProcessEnv {
  return tidyEnv(process.env, loadDotenv({ quiet: true }).parsed);
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    console.error(`Crew can't start. Check your .env file:\n${problems}\n\nCopy .env.example to .env and fill it in.`);
    process.exit(1);
  }
  return parsed.data;
}
