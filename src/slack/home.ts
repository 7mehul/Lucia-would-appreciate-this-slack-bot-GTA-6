import type { types } from "@slack/bolt";

type KnownBlock = types.KnownBlock;
type View = types.View;

const scenarios: Array<[key: string, label: string]> = [
  ["assigned", "From a teammate"],
  ["self", "From future you"],
  ["crew", "No assigner"],
  ["overdue", "Overdue"],
  ["long", "Long title"],
];

export function homeView(): View {
  const blocks: KnownBlock[] = [
    { type: "header", text: { type: "plain_text", text: "Crew" } },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text:
          "Your Jira tickets, delivered like a job from the crew. When a ticket lands on you, the person who assigned it " +
          "*will appreciate this*. Finish it and you get the +♥.\n\nJira hookup is coming next. For now, send yourself a demo job:",
      },
    },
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
    {
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: "Demo jobs come from a random teammate, with their real Slack photo (or Priya, if it's just you here). You can also type `/crew demo` anywhere.",
        },
      ],
    },
  ];
  return { type: "home", blocks };
}
