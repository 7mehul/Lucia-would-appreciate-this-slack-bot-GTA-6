import type { Delivery } from "../core/engine.js";
import { demoJobs } from "../demo.js";
import type { Sender } from "../render/model.js";
import type { SlackClient } from "./files.js";
import { randomTeammate, slackPerson } from "./people.js";

const DEMO_URL = "https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6";

/**
 * Who a demo job is "from". Real people where possible, so cards show real profile photos:
 * - "self": Future you, with your own photo.
 * - "crew": the whole team (illustration).
 * - anything else: a random teammate from the workspace, or Priya if you're alone.
 */
async function demoSender(client: SlackClient, userId: string, scenario: string, fallback: Sender): Promise<Sender> {
  if (scenario === "self") return { ...fallback, slackUserId: userId };
  if (scenario === "crew") return fallback;
  const mate = await randomTeammate(client, userId);
  const person = mate ? await slackPerson(client, mate) : undefined;
  return mate && person ? { name: person.firstName, slackUserId: mate } : fallback;
}

/** Sends a demo job to the user's DM with the app and returns that DM's channel ID. */
export async function sendDemoJob(client: SlackClient, delivery: Delivery, userId: string, name: string): Promise<string> {
  const scenario = Object.hasOwn(demoJobs, name.toLowerCase()) ? name.toLowerCase() : "assigned";
  const base = demoJobs[scenario]!;
  const job = { ...base, sender: await demoSender(client, userId, scenario, base.sender) };
  const card = await delivery.sendJob(userId, job, { url: DEMO_URL, demo: true });
  return card.channel;
}
