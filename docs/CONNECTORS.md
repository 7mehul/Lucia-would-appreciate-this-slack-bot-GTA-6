# Connectors

A connector plugs a ticket tool into Crew. It's one file, usually 100–200 lines, and it only answers two questions:

1. **Which tasks are assigned to people right now?**
2. **Mark this one done.**

Crew's core does everything else, the same way for every tool:

- Polling on a timer, with back-off when the tool is down.
- **Working out what changed** by comparing each sync with the last one. A new task means "assigned", open to done means "completed", done to open means "reopened", a new assignee means "reassigned". It also handles due dates going overdue.
- Matching people to Slack by email, with `/crew link` for everyone else.
- Who the card is from (a teammate, Future you, or The crew), the titles, the rendering, Slack, rep and streaks.

So connectors never have to understand a tool's webhooks or event history.

| Connector | Status | Turn it on with |
|---|---|---|
| [Jira](#jira) | ✅ Built in | `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN` |
| [Linear](#linear) | ✅ Built in | `LINEAR_API_KEY` |
| [Sandbox](#the-sandbox) | ✅ Built in | `CREW_SANDBOX=on` |
| [GitHub Issues](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/15), [Asana](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/16), [Trello](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/17), [ClickUp…](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/18) | 🙋 [Open job](#write-your-own) | |

You can turn on several at once. Each runs on its own.

> 🐛 **Jira and Linear are new.** They're checked against Atlassian's and Linear's published APIs and fully tested,
> but they haven't met many real teams yet. If something's off with your setup, feel free to
> [open a pull request](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/pulls) and help out, or [open an issue](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/new/choose) with what you saw.

## Jira

For **Jira Cloud** (`yourteam.atlassian.net`). Jira Data Center and Server aren't supported yet; that would be a
welcome contribution.

1. Use a bot account if you can (any Jira user works). It needs to **browse** the projects, **transition** issues
   (for Done), and **browse users** (for `/crew link`).
2. Create an API token for it at [id.atlassian.com → API tokens](https://id.atlassian.com/manage-profile/security/api-tokens).
   Use **Create API token**, not *Create API token with scopes*: scoped tokens only work through a different
   Atlassian address that Crew doesn't use yet. Atlassian tokens **expire** (you pick 1 to 365 days), so note the date;
   an expired token shows up as HTTP 401 in Crew's log and in `/crew status`. Once there's a new one, Crew catches up.
3. Add to `.env` and restart Crew:

```bash
JIRA_BASE_URL=https://yourteam.atlassian.net
JIRA_EMAIL=crew-bot@yourteam.com
JIRA_API_TOKEN=...
# Optional: only watch some projects
JIRA_JQL=project in (ENG, PAY)
# Optional: the status Done moves tickets to (its exact name)
JIRA_DONE_STATUS=Done
```

- **What counts as done:** anything in Jira's *Done* status category. If its resolution or status is *Won't Do*,
  *Duplicate*, *Declined* and the like, the card is closed quietly with no +♥. The status in `JIRA_DONE_STATUS` counts as
  done too, whatever its category, so a team that hands over at *Ready for QA* gets its +♥ there.
- **Filter by what a ticket is, not by how far along it is.** With `JIRA_JQL=resolution = Unresolved` or
  `sprint in openSprints()`, a ticket drops out of Crew's sight as it's finished, and its card may never hear of it.
  Projects, labels, components and teams are safe.
- **Settings can be pasted as they are.** `JIRA_BASE_URL` can be the link of any page on your site, and an `ORDER BY`
  at the end of `JIRA_JQL` is ignored.
- **Who assigned it:** the person in the issue's history who last gave it to the current assignee, or else whoever
  created it. Jira Automation counts as "The crew".
- **Done in Slack** moves the issue through a transition into the Done category (never *Won't Do*). If that transition
  has a screen that requires a **Resolution**, Crew fills it in (*Done* or *Fixed*). If it requires anything else, the
  card says which field, and you finish that one in Jira. **Undo** moves it back to the status it came from. If someone already finished the
  issue in Jira, Done just celebrates.
- **Emails:** Jira hides emails for people who set their profile to private. They won't be matched automatically;
  they can type `/crew link their-name` once.

## Linear

1. Create a personal API key: **Linear → Settings → Security & access → Personal API keys**. Crew acts as whoever
   owns the key, so a bot user is tidiest. If you limit what the key can do, it needs to **read** issues and users,
   and to **write** issues (for Done and Undo). If you limit it to some teams, include every team Crew should watch.
2. Add to `.env` and restart Crew:

```bash
LINEAR_API_KEY=lin_api_...
# Optional: only these teams, by key
LINEAR_TEAMS=ENG,DES
```

- **What counts as done:** a *Completed* state. *Canceled* and *Duplicate* close the card quietly.
- **Who assigned it:** the issue history's actor for the latest change to the current assignee, or else the
  creator. Integrations and automations count as "The crew".
- **Done in Slack** moves it to the team's first completed state (preferring one called *Done*). **Undo** puts it back.

## The sandbox

A pretend ticket tool that lives in `data/sandbox.json`. Use it to try Crew end to end, or to demo it, without Jira or
Linear. Turn it on with `CREW_SANDBOX=on` in `.env`, restart, then in Slack:

| Command | What happens |
|---|---|
| `/crew sandbox new Fix the login page` | A teammate assigns you a ticket (a random real person from your workspace) |
| `/crew sandbox self Write the launch notes` | You assign yourself one: it's from **Future you** |
| `/crew sandbox bot Rotate the keys` | An automation assigns one: it's from **The crew** |
| `/crew sandbox overdue` | One that was due yesterday: *will **really** appreciate this* |
| `/crew sandbox done SBX-1` | Finish it "in the tool": the card celebrates without you clicking anything |
| `/crew sandbox cancel SBX-1` | Close it without doing it: the card is struck through |
| `/crew sandbox reopen SBX-1` | Reopen it: a **Take another look** card |
| `/crew sandbox list` | Everything in the sandbox |

It's also the smallest complete connector, so [`src/connectors/sandbox.ts`](../src/connectors/sandbox.ts) is a good
one to read first.

## People and `/crew link`

Crew matches people in a ticket tool to Slack by **email**. When that fails (different emails, or a tool that hides
them), people type `/crew link their-name` once and pick themselves from the list. `/crew unlink jira` undoes it.

An email match always wins: if someone in Slack has the same email as an account, nobody else can claim it, and an
older link to it is ignored. An account that's already linked can't be claimed by someone else either.

What's left works on trust. If the tool hides a person's email, or nobody in Slack has it, Crew can't tell whose
account it is, so anyone in your Slack workspace can claim it and would then get its cards. Every new link is written
to the log.

## Write your own

```bash
npm run new-connector -- trello
```

That creates three files and registers the connector:

- `src/connectors/trello.ts`, with the shape filled in and `TODO`s where the tool's API goes.
- `test/connectors/trello.test.ts`, which runs the shared contract test against a saved response.
- `test/fixtures/trello/tasks.json`, a placeholder for that saved response.

### 1. Fill in the connector

```ts
export default defineConnector({
  id: "trello",
  name: "Trello",
  // The settings it needs. The connector turns on when any of them is set in .env,
  // and Crew explains clearly when one is missing or malformed.
  env: z.object({ TRELLO_KEY: z.string(), TRELLO_TOKEN: z.string() }),

  create(env, ctx) {
    return {
      id: "trello",
      name: "Trello",
      async check() { /* any cheap call; return who you're connected as */ },
      async fetchAssigned({ since }) { /* see below */ },
      async fetchTask(task) { /* optional: that task as it is now, or undefined if it's been deleted */ },
      async whoAssigned(task) { /* optional: the person who gave it to the assignee */ },
      async markDone(task) { /* mark it done; return what undoDone needs */ },
      async undoDone(task, token) { /* optional: put it back */ },
      async searchPeople(query) { /* optional: for /crew link */ },
    };
  },
});
```

The rules for `fetchAssigned`:

- **Without `since`** (the first sync): every **open** task that has an assignee. Crew only learns these and sends no
  cards, so nobody gets flooded on day one.
- **With `since`**: every task **updated since then, in any status, assigned or not**. That's how Crew sees tasks
  being finished, reopened, handed to someone else or unassigned. Overlap is fine: Crew ignores tasks that haven't
  changed, and tasks that were never assigned.

Each task is a plain object (see `Task` in [`kit.ts`](../src/connectors/kit.ts)):

```ts
{
  id: "6571f0…",                 // stable, never shown
  key: "TRL-42",                 // short, shown on the card
  title: "Fix the flaky login test",
  url: "https://trello.com/c/…",
  description: "Plain text. Only the first sentence is used.",
  status: "open",                // "open" | "done" | "canceled" (won't do, duplicate…)
  assignee: { id: "u1", name: "Sam Rivera", email: "sam@acme.com", avatarUrl: "https://…" },
  dueAt: "2026-12-24",           // optional, date or date-time
  priority: "high",              // optional: urgent | high | medium | low | none
  project: "Website",            // optional
  updatedAt: "2026-12-10T09:00:00Z",
}
```

Tips:

- **Use `ctx.fetch` and `requestJson`**, not the global `fetch`. Tests swap it for a fake, and `requestJson` turns
  HTTP errors into readable messages ("check the credentials" on a 401).
- **Emails matter.** They're how people are matched to Slack. If the tool hides them, `searchPeople` lets people
  link themselves with `/crew link`.
- **Add `fetchTask` if you can.** Tools rarely announce deleted tasks, so without it people can be nudged about a
  ticket that no longer exists.
- **`whoAssigned` is what makes the joke land.** Without it, every card is from "The crew". Mark automations
  `isBot: true` so they are too.
- **Never log tokens or ticket contents.** Errors should say what failed, not echo the request.

### 2. Try it on your own account

```bash
echo "TRELLO_KEY=…" >> .env    # your credentials stay in .env, which git ignores
npm run connector:try -- trello
```

This is **read-only**: it never calls `markDone`. It prints every task it finds, flags anything Crew couldn't read,
and renders the first few cards into `preview/` so you can see them without Slack:

```
Trello: connected as Crew Bot
12 open, assigned tasks

✓ TRL-42     open     Sam Rivera         Fix the flaky login test · due 2026-12-24
✗ TRL-43     open     Priya Shah         Update the onboarding emails
    url Invalid URL

Rendering 3 cards:
  preview/trello-TRL-42.png  from Priya: "Fix the flaky login test"
```

### 3. Test it

Save a real API response in `test/fixtures/trello/` (**replace names, emails and content with made-up ones**), point
the fake fetch in your test at it, then:

```bash
npm test
```

The shared contract test checks the basics for every connector. Add your own tests for the mapping and for `markDone`;
[`jira.test.ts`](../test/connectors/jira.test.ts) and [`linear.test.ts`](../test/connectors/linear.test.ts) show how.

### 4. Open a pull request

Include a `connector:try` card in the description, and add a section for your tool to this page. Thank you! 💖

## Questions people ask

**Why polling and not webhooks?** Polling needs no public URL, so Crew can run on a laptop or behind a firewall. A
minute's delay is fine for "a ticket landed on you". Webhooks could be an optional extra later.

**Why not one of the unified ticketing APIs?** They cover many tools with one integration, but they're paid services
with their own accounts, and your tickets would pass through them. Crew stays free and self-hosted. One of them could
still be added as an optional connector.

**Can a connector write comments?** Not yet. Connectors are read-mostly by design: the only writes are done and undo.
