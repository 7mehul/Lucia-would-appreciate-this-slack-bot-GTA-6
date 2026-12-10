import { config as loadDotenv } from "dotenv";
import { z } from "zod";

const schema = z.object({
  SLACK_BOT_TOKEN: z
    .string({ error: "is missing (Slack app → OAuth & Permissions → Bot User OAuth Token)" })
    .startsWith("xoxb-", "should start with xoxb- (Slack app → OAuth & Permissions)"),
  SLACK_APP_TOKEN: z
    .string({ error: "is missing (Slack app → Basic Information → App-Level Tokens)" })
    .startsWith("xapp-", "should start with xapp- (Slack app → Basic Information → App-Level Tokens)"),
  JIRA_BASE_URL: z.url().optional(),
  SNOOZE_MINUTES: z.coerce.number().int().positive().default(60),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(): Config {
  loadDotenv({ quiet: true });
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    console.error(`Crew can't start. Check your .env file:\n${problems}\n\nCopy .env.example to .env and fill it in.`);
    process.exit(1);
  }
  return parsed.data;
}
