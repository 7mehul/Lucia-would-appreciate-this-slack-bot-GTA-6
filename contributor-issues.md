# Contributor issues: draft, ready to file on GitHub

Each block becomes one issue. Labels in brackets.

---

## Good first issues

### 1. Check Crew on Slack's iOS and Android apps
[good first issue] [help wanted] [testing]

Nobody has checked the job cards, the +♥ animation and the Home tab on Slack's mobile apps yet.
Run Crew (`npm run dev`, or `/crew demo` in a workspace that already has it), open the cards on a phone, and post
screenshots plus anything that looks off: cropping, GIF playback, button layout, text size.
**Done when:** screenshots for iOS and/or Android are posted, with problems split into their own issues.

### 2. A new map palette: night city, snow or desert
[good first issue] [art]

Every card sits on a city map drawn in code (`src/render/map.ts`) and seeded by the ticket key. Add a palette and
pick it per card (for example by project or by time of day). Follow "The art rules" in CONTRIBUTING.md: original art
only, no game assets.
**Done when:** `npm run preview` shows the new palette, with a screenshot in the PR.

### 3. Draw another illustrated demo avatar
[good first issue] [art]

Demo people get hand-made SVG-style illustrations (`src/render/personas.ts`). Add one more with its own look (hair,
skin tone, accessories). Diversity welcome.
**Done when:** the new persona renders in `npm run preview` and has a test like the existing ones.

### 4. Try the Jira or Linear connector on a real team and report back
[good first issue] [connector] [testing]

The connectors are unit-tested and checked against Atlassian's and Linear's published API definitions, but they
need real-world mileage. `npm run connector:try -- jira` (or `linear`) is **read-only**: it lists your assigned
tickets and renders their cards without touching Slack.
**Done when:** you've posted what worked and what was odd. **Remove names, emails and ticket titles first.**

### 5. Replace hand-written API fixtures with real, anonymized ones
[good first issue] [tests] [connector]

`test/fixtures/jira/*.json` and `test/fixtures/linear/issues.json` were written by hand to match the docs. Real
responses catch surprises (extra nulls, missing fields). Capture them with `connector:try`, replace every name, email,
URL and title with made-up ones, and keep the tests green.
**Done when:** fixtures come from real responses (anonymized) and `npm test` passes.

### 6. A short GIF of creating the Slack app from the manifest
[good first issue] [docs]

The README's "Try it in 5 minutes" is all text. A 20–30 second screen recording of steps 1–4 (manifest, app token,
install, bot token) would save newcomers time. Blur the tokens.
**Done when:** the GIF is in `docs/assets/` and linked from the README.

---

## Connectors

Each one is a single file: `npm run new-connector -- <name>` starts it, and the
[connector guide](docs/CONNECTORS.md#write-your-own) walks through it.

### 7. GitHub Issues connector
[help wanted] [connector]

List open issues assigned to people (by repo or org), mark Done by closing the issue, and Undo by reopening it.
GitHub often hides emails, so `searchPeople` matters for `/crew link`.

### 8. Asana connector
[help wanted] [connector]

Tasks assigned in a workspace or project. Done completes the task (`completed: true`).

### 9. Trello connector
[help wanted] [connector]

Cards with members, on chosen boards. Done moves the card to a "Done" list (configurable) or archives it.

### 10. ClickUp, Shortcut or GitLab Issues connector
[help wanted] [connector]

Pick one and say so in a comment, so two people don't build the same thing.

### 11. Jira Data Center / Server support
[help wanted] [connector]

Today's Jira connector is Cloud-only (REST API v3, email + API token). Data Center uses REST v2 and Personal Access
Tokens (Bearer). Likely a `JIRA_FLAVOR=datacenter` switch in `src/connectors/jira.ts` plus tests.

### 12. Jira scoped API tokens
[help wanted] [connector]

Atlassian's "API token with scopes" only works through `https://api.atlassian.com/ex/jira/<cloudId>/…`. Crew could
look up the cloud ID (`https://<site>/_edge/tenant_info`) and use that base URL when the token is scoped. Document
the minimum scopes.

---

## Features

### 13. AI objective titles, with any provider
[help wanted] [feature]

Turn "[BE] Checkout 504 on slow 3G" into a punchy objective like "FIX THE CHECKOUT BUG". The plan, a provider-agnostic
interface (Anthropic, OpenAI, Gemini, any OpenAI-compatible endpoint) with a plain fallback, is in
[ARCHITECTURE.md](docs/ARCHITECTURE.md#ai-objective-titles-planned), and the `AI_*` settings are already in
`.env.example`. Must work with no AI configured.

### 14. Due-soon nudges
[help wanted] [feature]

A gentle DM the day before a ticket's due date, in Crew's voice ("Priya will appreciate this *today*"). Opt-out
per person.

### 15. Weekly recap
[help wanted] [feature]

A Friday DM: jobs done, rep earned, streak, and who appreciated you most. Opt-in.

### 16. Opt-in team leaderboard on the Home tab
[help wanted] [feature] [discussion]

Rep and streaks for people who opt in. Needs care so it stays fun, not surveillance: opt-in only, no "lowest" list.

### 17. Tested one-click deploys
[help wanted] [deploy]

Templates for Railway, Render and/or Fly.io (a worker with a volume at `/data`, no port), each tested end to end,
with a "Deploy" button in the README. See [DEPLOY.md](docs/DEPLOY.md#option-4-a-hosting-platform).

### 18. Optional health check endpoint
[help wanted] [deploy]

Some platforms want an HTTP health check. Add an opt-in `HEALTH_PORT` that serves `/healthz` (Slack connected, last
sync per tool). Off by default; Crew needs no ports today.

### 19. Database storage for bigger teams
[help wanted] [discussion]

All state is one JSON file (`src/core/store.ts`). Fine for a team; a SQLite option would make backups and
concurrent writes safer for big workspaces. Start with a design comment before code.

### 20. Translations
[help wanted] [feature]

Card text, Slack messages and `/crew help` are English-only. Add a simple message catalogue and one more language.
Anton (the card font) needs a fallback for scripts it doesn't cover.
