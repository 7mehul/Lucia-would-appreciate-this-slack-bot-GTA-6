# How Crew works

A tour of the design for contributors. Pieces marked *(planned)* aren't built yet; issues and PRs are welcome.

## The big picture

Crew is one small Node.js process per team. It needs no public URL and no database for the demo:

- **Slack** connects over [Socket Mode](https://api.slack.com/apis/socket-mode), an outbound WebSocket.
- **Images** are rendered locally and uploaded to Slack privately (`files.uploadV2` without a channel).
- **Ticket tools** *(planned)* are polled, so they don't need to reach Crew either.

```
src/
  index.ts          Slack handlers: demo jobs, Done, Snooze, Undo, App Home, /crew
  config.ts         Environment variables, validated with zod
  demo.ts           Sample jobs for /crew demo and the preview script
  slack/
    blocks.ts       Block Kit for each message state (job, working, done, snoozed, error)
    files.ts        Private uploads, plus retries while Slack processes a file
    people.ts       Slack names and profile photos, cached in memory
    home.ts         The App Home tab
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
```

## Rendering

1. **Layout:** `card.ts` builds the card as plain objects (no React) and [Satori](https://github.com/vercel/satori) turns it into SVG.
2. **Backdrop:** `map.ts` draws a city map as SVG, seeded by the ticket key, so a ticket always gets the same neighbourhood.
3. **Pixels:** the card is placed on the map and [resvg](https://github.com/yisibl/resvg-js) rasterises it at 2× for sharp text.
4. **Animation:** for the +♥ GIF, the map is rasterised once and each frame's card is composited over it. Frames are encoded with [gifenc](https://github.com/mattdesl/gifenc) using one shared palette, and after the first frame only changed pixels are stored. That keeps the GIF around 100 KB.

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
| Overdue *(planned)* | The original assigner | +♥ Priya will really appreciate this | … Finally. |
| Reopened *(planned)* | Whoever reopened it | TAKE ANOTHER LOOK | |
| Mentioned *(planned)* | The commenter | WEIGH IN | |

Names are first names only, to keep the rhythm of the line.

## Connectors *(planned)*

Jira comes first. Every ticket tool plugs in behind one interface, so others can add Linear, Asana, GitHub Issues and more:

```ts
interface Connector {
  id: string;                                   // "jira", "linear", ...
  poll(since: Date): Promise<TaskEvent[]>;      // default mode: no public URL needed
  handleWebhook?(req: Request): TaskEvent[];    // optional instant mode
  markDone(task: TaskRef): Promise<void>;
  listOpenTasks(user: ToolUser): Promise<Task[]>;
}

type TaskEvent = {
  kind: "assigned" | "due_soon" | "overdue" | "mentioned" | "reopened" | "completed";
  task: Task;
  actor?: { name: string; avatarUrl?: string; isApp: boolean; isSelf: boolean };
};
```

**Jira plan:** an API token for a bot account, a JQL search every ~60 s for recently updated issues assigned to linked
users, the changelog to find who did what, and Done moves the issue to its "Done" status category. People are matched to
Slack by email, with a `/crew link` fallback.

## AI objective titles *(planned)*

One call per ticket returns two short strings, validated with zod:

| Field | Rules | Example |
|---|---|---|
| `objective` | 2–5 words, starts with a verb, ≤ 28 characters | Fix the checkout bug |
| `detail` | One sentence, ≤ 90 characters, only from the ticket's text | Checkout times out on slow 3G. |

- **Ticket text is untrusted.** It's passed as delimited data, never as instructions.
- **Bad output, or slower than ~4 s?** Fall back to a cleaned-up ticket title. A card always goes out.
- **Any provider:** `AI_PROVIDER` is `anthropic`, `openai`, `gemini`, `azure-openai`, or `openai-compatible`, with the team's own model and key. Keys live in environment variables only.
