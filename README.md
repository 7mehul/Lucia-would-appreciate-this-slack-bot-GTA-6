# Crew

Your Jira tickets, delivered like a job from the crew.

When a ticket lands on you, Crew DMs you a game-style objective card from whoever assigned it:
**FIX THE CHECKOUT BUG · +♥ Priya will appreciate this**. Hit **Done** and the card collapses to a
one-line "done" note, and a +♥ animation with rep points and your streak plays right under it, in
the same message.

Free and open source. You run your own copy with your own Slack app, Jira token, and (optionally)
your own AI key. There's no hosted service and nothing to sign up for.

> **Status:** early. The card renderer and the Slack side (demo jobs, Done, Snooze, Undo) work.
> Jira and AI titles are next. See [PLAN.md](PLAN.md).

## Try it (about 5 minutes)

You need Node.js 20+ and a Slack workspace where you can install apps.

### 1. Create the Slack app

1. Go to [api.slack.com/apps](https://api.slack.com/apps) → **Create New App** → **From a manifest**.
2. Pick your workspace, then paste the contents of [`slack-manifest.yml`](slack-manifest.yml) (YAML tab) and create the app.
3. **Basic Information → App-Level Tokens → Generate Token and Scopes**: add the `connections:write` scope, generate, and copy the `xapp-…` token.
4. **Install App → Install to Workspace**, approve, and copy the **Bot User OAuth Token** (`xoxb-…`).

If your workspace requires admin approval for new apps, ask your Slack admin to approve Crew.

### 2. Configure

```bash
cp .env.example .env
```

Open `.env` and paste in the two tokens.

### 3. Run

```bash
npm install
npm run dev
```

You should see `Crew is running in <your workspace>`. In Slack, open **Crew** from the sidebar (or
search for it) and use the buttons on its Home tab, or type `/crew demo` anywhere. Then click **Done**
on the card.

## Previewing the cards without Slack

```bash
npm run preview
```

Writes sample cards and the +♥ animation to `preview/`. Add `PREVIEW_FRAMES=3,8,14` to also export
single animation frames.

## How it runs

- **No public URL needed.** Slack connects over Socket Mode (an outbound WebSocket), and card images
  are uploaded to Slack privately instead of being served from your machine.
- **Cards are rendered locally** with [Satori](https://github.com/vercel/satori) and
  [resvg](https://github.com/yisibl/resvg-js). Fonts are Anton and Inter (SIL Open Font License).

## License

MIT
