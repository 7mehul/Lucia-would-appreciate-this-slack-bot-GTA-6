# Troubleshooting

Most problems show up in two places: Crew's log (the terminal, `docker compose logs crew` or `journalctl -u crew`)
and `/crew status` in Slack. Start there. For more detail, set `LOG_LEVEL=debug` and restart.

## Crew won't start

**"Crew can't start. Check your .env file"**
Each line underneath names the setting and where to find the right value. The usual causes:

- `.env` isn't in the folder you started Crew from, or is still called `.env.example`.
- The tokens are swapped. `SLACK_BOT_TOKEN` starts with `xoxb-`; `SLACK_APP_TOKEN` starts with `xapp-`.
- A ticket tool is only half set up: Jira needs all three of `JIRA_BASE_URL`, `JIRA_EMAIL` and `JIRA_API_TOKEN`.
  Comment out a tool's lines entirely to turn it off.

**"Crew couldn't connect to Slack: invalid_auth" (or `not_authed`, `account_inactive`)**
The token is wrong, was revoked, or belongs to another app. Copy both tokens again from your app's settings. If you
reinstalled the app, the bot token changed.

**"Crew couldn't connect to Slack" with an app-token error**
The `xapp-` token needs the `connections:write` scope, and **Socket Mode** must be on (**Settings → Socket Mode**).
An app created from `slack-manifest.yml` has Socket Mode on already.

## Slack says something's wrong

**`/crew` gives "dispatch_failed", or "/crew is not a valid command"**
Crew isn't running or isn't connected: Slack only delivers commands while the process is up. Check the log. If you
changed the manifest, reinstall the app (**Install App → Reinstall to Workspace**) so Slack picks up the command.

**Buttons do nothing, or Slack shows a warning sign next to them**
Same cause: Crew wasn't running when you clicked. Start it and click again.

**A card has no picture**
The app is missing the `files:write` scope. Add it under **OAuth & Permissions** (or update the manifest) and
reinstall the app.

**People get every card twice**
Two copies of Crew are running with the same tokens: maybe `npm run dev` on a laptop plus a server. Stop one.
See [Run one copy per Slack app](DEPLOY.md).

## Crew doesn't answer messages

Crew works through its cards and `/crew`, so it isn't a chatbot. If you write to it, it points you to `/crew help`
(once an hour at most). If it says nothing at all, your Slack app was probably created with an older manifest, which didn't
pass messages on. Everything else works without this. To turn it on, open your app at
[api.slack.com/apps](https://api.slack.com/apps) → **App Manifest**, add `im:history` to the bot scopes and
`message.im` to the bot events (see [`slack-manifest.yml`](../slack-manifest.yml)), save, and reinstall the app when
Slack asks.

## The wrong day on a card, or a streak that looks off

"Due today", "overdue" and streaks go by the time zone in each person's Slack profile (**Preferences → Language &
region**). A streak ends when a whole weekday passes without a finished job; weekends off are fine.

## Tickets don't arrive

1. **Is the tool connected?** `/crew status` lists each tool and its last sync. If a tool is missing, its settings
   aren't in `.env` (or Crew wasn't restarted after you added them). If it says it couldn't connect, the log says
   why: usually a wrong URL, email or token.
2. **Only new tickets get cards.** The first sync after connecting just learns what's already assigned, so nobody's
   DMs fill up with old work. Assign a fresh ticket to test.
3. **Is the person matched?** Crew matches people by **email**: the address in Jira or Linear must match their
   Slack email. The log says so when it can't match someone ("isn't matched to anyone in Slack yet"). That person
   can run `/crew link <their name or email>` in Slack.
4. **Jira hides some emails.** People whose Atlassian profile shows their email only to themselves can't be matched
   automatically. `/crew link` fixes it.
5. **Is the ticket in scope?** `JIRA_JQL` and `LINEAR_TEAMS` limit what Crew watches. Leave them out to watch
   everything the Crew account can see.
6. **Can the Crew account see it?** Jira and Linear only show Crew what the account behind the token can see. Give
   that account access to the projects or teams you care about.
7. **Just impatient?** Crew checks every `POLL_SECONDS` (60 by default). `/crew sync` checks right away.

**It worked for months, then stopped (HTTP 401)**
The ticket tool's token expired or was revoked. Atlassian API tokens always have an expiry date. Make a new token,
put it in `.env` and restart. Crew then catches up on what it missed.

**"Couldn't reach …" in the log or `/crew status`**
Crew can't connect to that address. `ENOTFOUND` usually means a typo in `JIRA_BASE_URL`; anything else is more likely
the network, a proxy or a firewall between Crew and the tool. "Didn't answer like an API" means something is there, but
it isn't Jira: check the address too.

**HTTP 429 in the log**
The ticket tool is rate-limiting Crew. Syncs back off and retry by themselves. If it keeps happening on a busy site,
raise `POLL_SECONDS`, or narrow what Crew watches with `JIRA_JQL` or `LINEAR_TEAMS`.

## Done doesn't close the ticket

- **Jira: "There's no way to move … to …"** Your workflow doesn't allow that move from the ticket's current status.
  Set `JIRA_DONE_STATUS` to a status your workflow can reach, or add a transition in Jira.
- **Jira: "Jira needs … to move …"** The Done transition has a screen with a required field that Crew can't fill in
  (Crew fills in Resolution by itself). Finish that ticket in Jira, or make the field optional on that screen.
- **Jira: HTTP 401 with a token that should work** You may have made a *scoped* API token. Crew needs a classic one
  (**Create API token**, without scopes); see the [connector guide](CONNECTORS.md#jira).
- **Permissions.** The Crew account must be allowed to edit and transition the ticket.
- The card says what went wrong and keeps its buttons. The ticket is left as it was, so click **Done** again once
  it's fixed.

## Docker

**"permission denied" writing to `/data`**
The container runs as the unprivileged `node` user (uid 1000). A named volume, as in `compose.yaml`, just works. If
you bind-mount a host folder instead, give it to uid 1000: `sudo chown -R 1000:1000 ./crew-data`.

**State resets after every update**
The container is writing state inside itself. Mount a volume at `/data` and make sure `DATA_DIR` is `/data`.
`compose.yaml` sets both.

## Still stuck?

[Open a bug report](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/new/choose) with the
log lines around the problem. **Remove tokens, emails and ticket titles first.**

Found the cause yourself? Feel free to open a pull request and help out! See [CONTRIBUTING.md](../CONTRIBUTING.md)
to get set up.
