# Changelog

All notable changes to Crew. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
versions follow [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-20

The first release you can run for a team.

### Added

- **Running it for real:** a Docker image (published to GitHub Container Registry for amd64 and arm64 on every
  release), `compose.yaml`, and a [deploy guide](docs/DEPLOY.md) for Docker, a plain server with systemd, and
  hosting platforms.
- [Troubleshooting guide](docs/TROUBLESHOOTING.md) for setup, Slack, ticket matching and Docker problems.
- CI checks on Node.js 22 and 24, and Dependabot for npm, GitHub Actions and the Docker base image.

### Changed

- Crew now needs **Node.js 22 or newer**. Node 20 reached end of life in April 2026.

### Fixed

- **Jira:** Done now works on workflows whose Done transition requires a Resolution (Crew fills it in), and names
  any other required field instead of failing with a raw HTTP 400.
- Clearer errors for expired tokens (HTTP 401) and rate limits (HTTP 429).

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

[1.0.0]: https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/releases/tag/v1.0.0
