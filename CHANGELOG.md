# Changelog

All notable changes to Crew. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
versions follow [Semantic Versioning](https://semver.org/).

## [1.1.1] - 2026-12-22

Fixes for expired Jira tokens, overdue cards and connector settings. Upgrading keeps your rep, streaks and links.

### Fixed

- **Jira: an expired token is reported.** Jira answers a search with "no tickets" instead of an error, so Crew looked
  connected, missed everything that happened, and closed the cards of overdue tickets as deleted. Now `/crew status`
  says what's wrong, and Crew catches up once there's a new token.
- **Jira: `JIRA_DONE_STATUS` can be a status outside Jira's Done category**, like *Ready for QA*. Those tickets used to
  come back a minute later as "Take another look", without their rep.
- **An overdue ticket has one card, not two.** The first card is closed when the overdue one arrives.
- **Tickets that drop out of `JIRA_JQL` when they're finished** are celebrated when Crew next checks on them, rather
  than being asked about every minute.
- **Linear: Done on a canceled ticket says so** instead of moving it to Done.
- **Linear: `LINEAR_TEAMS` works in lower case.** It used to find no tickets.
- **Jira: "Won’t do" with a curly apostrophe, "Not planned" and "Abandoned"** close the card without a +♥.
- **Connection problems name the address and the reason** instead of "fetch failed".
- **`/crew link` says when a tool couldn't be searched** instead of "nobody matches", and `/crew status` no longer
  claims you're matched by email when it can't know that.
- Teammates listed as "Rivera, Sam" show as Sam on demo cards too.

## [1.1.0] - 2026-12-22

Streaks, due dates and settings that behave the way you'd expect. Upgrading keeps your rep, streaks and links.

### Added

- **Crew answers if you write to it**, with a pointer to `/crew help`. Slack apps created before this version need
  the `im:history` scope and the `message.im` event for it
  ([how to add them](docs/TROUBLESHOOTING.md#crew-doesnt-answer-messages)). Everything else works without them.
- Connectors can offer `fetchTask`, so Crew can check a ticket still exists before it nudges anyone.

### Fixed

- **Streaks survive the weekend.** They end when a weekday goes by without a finished job, and no longer trip over
  daylight saving time.
- **"Due today", "overdue" and streaks go by each person's own time zone** (from their Slack profile), not the
  server's.
- **Deleted tickets don't get reminders.** Their card is closed instead.
- **A ticket whose due date moves gets a new nudge** if the new date is missed too.
- **Titles keep words that only look like ticket keys**, as in "UTF-8 names break the export" or "(Re)design the
  homepage", and `snake_case` survives in the line below.
- **`/crew sync` and sandbox tickets are quick** even when another sync is already running.
- **Jira: Done works when the ticket is already done there**, and says so if it was closed as won't do.
- **Jira: a pasted board link works as `JIRA_BASE_URL`**, and so does a `JIRA_JQL` ending in `ORDER BY`.
- **`docker run --env-file` copes with comments and quotes in `.env`**, and optional settings can be left blank.
- **`/crew status` recovers** when a ticket tool was down as Crew started.
- **Names written as "Rivera, Sam"** show as Sam on cards.
- **A profile photo that failed to load is tried again** on the next card.
- `/crew demo Overdue` works with capitals.

## [1.0.1] - 2026-12-22

Bug fixes from a thorough round of testing. Upgrading keeps your rep, streaks and links.

### Fixed

- **Cards aren't lost when Slack has a hiccup.** Crew writes down what it still has to tell Slack and keeps trying
  for a day, across restarts too.
- **Finished tickets no longer come back as "Take another look"** when Done is clicked during a sync, or while
  Jira's search is still catching up.
- **Undo on an old card can't take rep twice** after the ticket was reopened in Jira or Linear.
- **Snoozed cards keep up with the ticket.** If it's finished, cancelled or reassigned in the meantime, the card
  doesn't come back.
- **Small servers don't run out of memory** when several people finish tickets at once. Cards are drawn one at a
  time, without freezing the bot, and much faster.
- **A damaged state file no longer wipes everyone's rep.** Crew sets it aside and goes back to a daily backup.
- **`/crew link` can't be used to receive someone else's tickets** when their email is known: an email match in
  Slack always wins.
- **Ticket titles are shown as plain text in Slack**, so `<!channel>` in a title is just text.
- **Polish, Vietnamese, Russian, Greek and other Latin, Cyrillic and Greek text** is drawn properly on cards. For
  other scripts (Japanese, Arabic, Hindi…) the card shows the ticket key and the message has the words.
- Long titles, names and project names no longer spill out of the card, and emoji no longer leave empty boxes.

## [1.0.0] - 2026-12-20

The first release you can run for a team.

### Added

- **Running it for real:** a Docker image (published to GitHub Container Registry for amd64 and arm64 on every
  release), `compose.yaml`, and a [deploy guide](docs/DEPLOY.md) for Docker, a plain server with systemd, and
  hosting platforms.
- [Troubleshooting guide](docs/TROUBLESHOOTING.md) for setup, Slack, ticket matching and Docker problems.
- CI checks on Node.js 22 and 24, and Dependabot for npm, GitHub Actions and the Docker base image.
- The Home tab shows your rep, level, jobs done and current streak.

### Changed

- Crew now needs **Node.js 22 or newer**. Node 20 reached end of life in April 2026.

### Fixed

- **Jira:** Done now works on workflows whose Done transition requires a Resolution (Crew fills it in), and names
  any other required field instead of failing with a raw HTTP 400.
- Clearer errors for expired tokens (HTTP 401) and rate limits (HTTP 429).
- New cards no longer log Slack "invalid slack file" errors while Slack processes the image.
- A streak that has lapsed no longer shows in `/crew status`.
- **Rep can't be farmed by reopening.** A ticket that leaves Done in Jira or Linear (reopened, moved to Won't Do,
  or handed to someone else) gives back the rep it earned, so finishing the same ticket again only counts once.
- Finishing a reopened ticket now says "*Fix the checkout bug* is done", not "*Take another look* is done".

## 0.1.0 - 2026-12-10 (untagged)

### Added

- Job cards rendered locally with Satori and resvg: an original city map seeded by the ticket key, real Slack
  profile photos, illustrated demo avatars, and sender rules (a teammate, future you, the crew, overdue).
- Done turns the card into the +♥ animation in the same message, with rep, levels and streaks. Undo puts it back.
  Snooze sends it again later.
- Connector kit with **Jira**, **Linear** and a **sandbox**: polling, matching people by email or `/crew link`,
  and Done or Undo in Slack moving the real ticket.
- `/crew` commands (`help`, `demo`, `status`, `sync`, `link`, `unlink`, `sandbox`) and an App Home.
- `npm run preview`, `npm run new-connector` and `npm run connector:try` for contributors.

[1.1.1]: https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/releases/tag/v1.1.1
[1.1.0]: https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/releases/tag/v1.1.0
[1.0.1]: https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/releases/tag/v1.0.1
[1.0.0]: https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/releases/tag/v1.0.0
