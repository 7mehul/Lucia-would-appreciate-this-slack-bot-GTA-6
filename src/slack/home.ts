import type { types } from "@slack/bolt";
import type { ConnectorStatus } from "../core/engine.js";
import { currentStreak, levelFor } from "../core/players.js";
import type { Player } from "../core/store.js";
import { esc, slackTime } from "./blocks.js";

type KnownBlock = types.KnownBlock;
type View = types.View;

const scenarios: Array<[key: string, label: string]> = [
  ["assigned", "From a teammate"],
  ["self", "From future you"],
  ["crew", "No assigner"],
  ["overdue", "Overdue"],
  ["long", "Long title"],
];

const mrkdwn = (text: string): KnownBlock => ({ type: "section", text: { type: "mrkdwn", text } });
const context = (text: string): KnownBlock => ({ type: "context", elements: [{ type: "mrkdwn", text }] });

export function statusLine(s: ConnectorStatus): string {
  if (s.error) return `:warning: *${s.name}*: ${esc(s.error)}`;
  if (!s.connectedAs && !s.lastPollAt) return `:hourglass_flowing_sand: *${s.name}*: connecting…`;
  const synced = s.lastPollAt ? `, last synced ${slackTime(new Date(s.lastPollAt))}` : ", first sync running";
  return `:large_green_circle: *${s.name}*: connected${s.connectedAs ? ` as ${esc(s.connectedAs)}` : ""}${synced}`;
}

type Stats = Pick<Player, "rep" | "jobsDone" | "streakDays" | "lastDoneDay">;

/** "150 · level 1 · 1 job done · 1-day streak", or a nudge before the first one. */
export function repLine(p: Stats, now = new Date(), zone?: string): string {
  if (!p.jobsDone && !p.rep) return "*Your rep:* none yet. Finish a job to get your first +♥.";
  const jobs = `${p.jobsDone} job${p.jobsDone === 1 ? "" : "s"} done`;
  const streak = currentStreak(p, now, zone);
  return `*Your rep:* ${p.rep} · level ${levelFor(p.rep)} · ${jobs}${streak ? ` · ${streak}-day streak` : ""}`;
}

export function homeView(statuses: ConnectorStatus[], links: string[], player?: Stats, zone?: string): View {
  const tools = statuses.filter((s) => s.id !== "sandbox");
  const sandbox = statuses.some((s) => s.id === "sandbox");
  const blocks: KnownBlock[] = [
    { type: "header", text: { type: "plain_text", text: "Crew" } },
    mrkdwn(
      "Your tickets, delivered like a job from the crew. When a ticket lands on you, the person who assigned it " +
        "*will appreciate this*. Finish it and you get the +♥.",
    ),
    ...(player ? [mrkdwn(repLine(player, new Date(), zone))] : []),
    { type: "divider" },
  ];

  if (tools.length) {
    blocks.push(mrkdwn(tools.map(statusLine).join("\n")));
    blocks.push(
      context(
        links.length
          ? `You're linked by hand to ${links.join(", ")}. Everyone else is matched by email.`
          : "Tickets come to whoever has the same email in Slack. If yours differ, type `/crew link your-name`.",
      ),
    );
  } else {
    blocks.push(
      mrkdwn("*No ticket tool connected yet.* Add Jira or Linear to `.env` and restart Crew. The README shows how."),
    );
  }
  if (sandbox) {
    blocks.push(context("Sandbox is on: `/crew sandbox new Fix the login page` sends you a pretend ticket."));
  }

  blocks.push(
    { type: "divider" },
    mrkdwn("*Try it:* send yourself a demo job. Nothing in any ticket tool changes."),
    {
      type: "actions",
      block_id: "home_demo",
      elements: scenarios.map(([key, label]) => ({
        type: "button" as const,
        action_id: `home_demo_${key}`,
        text: { type: "plain_text" as const, text: label },
        value: key,
      })),
    },
    context(
      "Demo jobs come from a random teammate, with their real Slack photo (or Priya, if it's just you here). Type `/crew help` for everything else.",
    ),
  );
  return { type: "home", blocks };
}
