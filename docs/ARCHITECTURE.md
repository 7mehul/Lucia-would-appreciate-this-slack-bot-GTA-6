# How Crew works

A tour of the design for contributors. Pieces marked *(planned)* aren't built yet; issues and PRs are welcome.

## The big picture

Crew is one small Node.js process per team. It needs no public URL and no database:

- **Slack** connects over [Socket Mode](https://api.slack.com/apis/socket-mode), an outbound WebSocket.
- **Images** are rendered locally and uploaded to Slack privately (`files.uploadV2` without a channel).
- **Ticket tools** are polled, so they don't need to reach Crew either.
- **State** is one JSON file (`data/crew-state.json`), written atomically. A team has hundreds of open tickets, not millions.

```
src/
  index.ts          Wires it all together and starts
  config.ts         Environment variables, validated with zod
  demo.ts           Sample jobs for /crew demo and the preview script
  connectors/
    kit.ts          The Connector interface, Task, defineConnector, requestJson
    index.ts        The registry: which connectors exist, and turning them on from .env
    jira.ts         Jira Cloud (REST v3)
    linear.ts       Linear (GraphQL)
    sandbox.ts      A pretend tracker in a JSON file, driven by /crew sandbox
  core/
    engine.ts       Polls connectors, works out what changed, sends/celebrates/closes cards
    diff.ts         Previous task + new task → assigned / completed / canceled / reopened
    store.ts        The state file: tasks seen, cards sent, links, rep
    identity.ts     Tool person → Slack user (by email, then by /crew link)
    sender.ts       Who the card is from: a teammate, Future you, or The crew
    jobs.ts         Task → job card; titles.ts tidies titles, descriptions and due dates
    players.ts      Rep, levels and streaks
    days.ts         What day it is where someone lives, for due dates and streaks
    done.ts         Job card → done card
  slack/
    delivery.ts     Sends, celebrates, restores and closes cards in Slack
    buttons.ts      Done, Snooze, Undo
    commands.ts     /crew: help, demo, status, sync, link, unlink, sandbox
    blocks.ts       Block Kit for each message state (job, working, done, closed, snoozed, error)
    files.ts        Private uploads, plus retries while Slack processes a file
    people.ts       Slack names and profile photos, cached in memory
    home.ts         The App Home tab
    demo-jobs.ts    /crew demo
  render/
    card.ts         The job card and the +♥ animation frames (Satori elements)
    map.ts          The procedural city map behind every card
    personas.ts     Illustrated avatars for made-up demo people
    render.ts       Map + card → PNG, and frames → GIF
    theme.ts        Colours and sizes
    fonts.ts        Anton and Inter (OFL), loaded from npm
scripts/
  preview.ts        npm run preview: cards and GIF into preview/
  readme-assets.ts  npm run assets: the images in docs/assets/
  new-connector.ts  npm run new-connector -- <name>: starts a connector
  connector-try.ts  npm run connector:try -- <name>: read-only check against your account
test/               npm test: the engine, titles, and each connector against saved responses
```

## Rendering

1. **Layout:** `card.ts` builds the card as plain objects (no React) and [Satori](https://github.com/vercel/satori) turns it into SVG.
2. **Backdrop:** `map.ts` draws a city map as SVG, seeded by the ticket key, so a ticket always gets the same neighbourhood.
3. **Pixels:** the card is placed on the map and [resvg](https://github.com/yisibl/resvg-js) rasterises it at 2× for sharp text.
4. **Animation:** for the +♥ GIF, the map is rasterised once and each frame's card is composited over it. Frames are encoded with [gifenc](https://github.com/mattdesl/gifenc) using one shared palette, and after the first frame only changed pixels are stored. That keeps the GIF around 100 KB.

**One picture at a time.** Drawing is the heaviest thing Crew does, so pictures queue up (`inTurn` in `render.ts`) and
each animation frame lets other work go first. That keeps memory flat and lets Crew answer clicks within Slack's
3 seconds, however many people finish at once.

**Letters.** Anton and Inter cover the Latin, Cyrillic and Greek alphabets. `legible.ts` leaves out symbols the fonts
don't have. If a title, name or detail is in another script, the card shows the ticket key and the message under it
has the words, because Slack can show any script.

Photos are downloaded just before rendering and passed to Satori as data URIs. They're never stored in Slack messages
or button values, which Slack caps at 2,000 characters.

## Slack delivery (learned the hard way)

- **Job cards** use an image block with `slack_file: { id }` pointing at a privately uploaded PNG.
- **Right after an upload,** Slack rejects blocks that reference the file (`invalid_blocks`, "invalid slack file") for about 1.5 s. `withFileRetry` retries with backoff.
- **GIFs don't animate in image blocks.** Slack shows a still thumbnail of the first frame. Instead, Done attaches the GIF to the job's own message with `chat.update({ file_ids: [id] })`, and attached GIFs do play.
- **Attaching too early** shows a plain file chip until Slack finishes the preview, so Done waits 1.5 s first.
- **Undo** sends `chat.update({ file_ids: [] })` to detach the GIF, then deletes the file. Detach first, delete second, and the message stays clean.
- **A public GIF URL** (`image_url`) also animates in an image block, but needs a public host, which a Socket Mode self-host doesn't have.

## Who the card is from

| Situation | Sender | Card line | After Done |
|---|---|---|---|
| A teammate assigned it | The assigner | +♥ Priya will appreciate this | +♥ Priya appreciated this |
| You assigned it to yourself | Future you (your photo) | +♥ Future you will appreciate this | … Thanks, past you. |
| Automation or no assigner | The crew | +♥ The crew will appreciate this | +♥ The crew appreciated this |
| Overdue | The original assigner | +♥ Priya will really appreciate this (the first card is closed) | … Finally. |
| Reopened in the tool | The original assigner | TAKE ANOTHER LOOK | |
| Closed as won't do / duplicate | | ~~Struck through~~, no +♥ | |
| Reassigned to someone else | | ~~Struck through~~: "Reassigned to Sam" | |
| Mentioned *(planned)* | The commenter | WEIGH IN | |

Names are first names only, to keep the rhythm of the line.

## Connectors and syncing

Every ticket tool plugs in behind one small interface ([`src/connectors/kit.ts`](../src/connectors/kit.ts)):
`fetchAssigned`, `markDone`, and optionally `fetchTask`, `whoAssigned`, `undoDone` and `searchPeople`. The
[connector guide](CONNECTORS.md) walks through writing one.

The engine ([`src/core/engine.ts`](../src/core/engine.ts)) is the same for every tool:

1. **First sync:** fetch every open, assigned task and remember it. No cards, so nobody is flooded on day one.
2. **Every `POLL_SECONDS` (60 by default):** fetch tasks updated since the last sync (with two minutes of overlap),
   check each against `taskSchema`, and compare it with what was stored. `diffTask` turns that into events:
   *assigned* (new, or a new assignee), *completed*, *canceled* or *reopened*. Open tasks that passed their due
   date get one "really" nudge, and another if the date is moved and missed again.
3. **Events become cards.** The assignee is matched to Slack (email, then `/crew link`). `whoAssigned` picks the
   sender, the card is rendered and DMed, and the message's channel and timestamp are stored so later events can
   update that same message.
4. **Done from Slack** claims the task first (so a sync running at the same moment can't celebrate it twice), calls
   `markDone`, then awards rep and celebrates. The connector's undo token rides in the Undo button.
5. **Nothing is lost on the way to Slack.** Each event is stored as `pending` before it's sent and cleared once it
   worked. The next syncs retry it, less and less often, for up to a day.
6. **Old news is ignored.** After Done or Undo, the tool can still report the old status: the sync had already
   started, or its search index lags (Jira's does). The engine skips those reports for up to five minutes and makes
   the next sync look back to the same point, so a real change isn't missed.
7. **Snooze** is a time stored with the ticket. Crew posts the card again when it's due, unless the ticket was
   finished, cancelled or reassigned by then. (Demo jobs aren't stored, so Slack schedules those.)

8. **Deleted tickets are noticed late, on purpose.** Tools leave them out of the list without a word. So before Crew
   nudges someone or brings back a snoozed card, it asks for that one ticket (`fetchTask`), and closes the card if
   it's gone. If it turns out to be finished or handed on, Crew acts on that right away: a ticket that dropped out of
   `JIRA_JQL` never shows up in the list again.

**Days belong to people, not to the server.** "Due today", "overdue" and streaks use the time zone in the person's
Slack profile (`days.ts`), and the server's if Slack doesn't say. A streak grows on each day with a finished job, and
ends when a whole weekday goes by without one. Weekends off don't count against it.

Failures back off exponentially (up to 10 minutes) per connector, and `/crew status` shows the last error.

## AI objective titles *(planned)*

One call per ticket returns two short strings, validated with zod:

| Field | Rules | Example |
|---|---|---|
| `objective` | 2–5 words, starts with a verb, ≤ 28 characters | Fix the checkout bug |
| `detail` | One sentence, ≤ 90 characters, only from the ticket's text | Checkout times out on slow 3G. |

- **Ticket text is untrusted.** It's passed as delimited data, never as instructions.
- **Bad output, or slower than ~4 s?** Fall back to a cleaned-up ticket title. A card always goes out.
- **Any provider:** `AI_PROVIDER` is `anthropic`, `openai`, `gemini`, `azure-openai`, or `openai-compatible`, with the team's own model and key. Keys live in environment variables only.
