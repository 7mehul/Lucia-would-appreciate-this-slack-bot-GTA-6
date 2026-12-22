# Changelog

All notable changes to Crew. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
versions follow [Semantic Versioning](https://semver.org/).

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

[1.0.1]: https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/releases/tag/v1.0.1
[1.0.0]: https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/releases/tag/v1.0.0
