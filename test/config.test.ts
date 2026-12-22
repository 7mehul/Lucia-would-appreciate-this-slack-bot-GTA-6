import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig, tidyEnv } from "../src/config.js";

test("comments and quotes in settings are taken off, as Docker's --env-file leaves them in", () => {
  assert.deepEqual(
    tidyEnv({
      POLL_SECONDS: "60                    # how often to check",
      JIRA_JQL: '"project in (ENG, PAY)"   # only these',
      LINEAR_TEAMS: "'ENG,DES'",
      JIRA_DONE_STATUS: "              # optional: where Done moves tickets",
      SNOOZE_MINUTES: "",
      TOKEN: "abc#123",
      EPIC: '"Epic Link" = "ENG-1"',
    }),
    { POLL_SECONDS: "60", JIRA_JQL: "project in (ENG, PAY)", LINEAR_TEAMS: "ENG,DES", TOKEN: "abc#123", EPIC: '"Epic Link" = "ENG-1"' },
  );
});

test("what dotenv read from .env is left as it is", () => {
  assert.deepEqual(tidyEnv({ A: "x # not a comment", B: "x # comment" }, { A: "x # not a comment" }), { A: "x # not a comment", B: "x" });
});

test("settings left blank use their defaults", () => {
  const c = loadConfig(tidyEnv({ SLACK_BOT_TOKEN: "xoxb-test", SLACK_APP_TOKEN: "xapp-test", SNOOZE_MINUTES: "", POLL_SECONDS: "  # soon" }));
  assert.deepEqual([c.SNOOZE_MINUTES, c.POLL_SECONDS, c.DATA_DIR], [60, 60, "data"]);
});
