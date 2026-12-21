<div align="center">

<img src="docs/assets/hero.png" alt="A Crew job card on a city map: INSTALL CREW. Plus a heart: your team will appreciate this." width="760">

# Crew

**Your tickets, delivered like a job from the crew.**

A free, open-source Slack bot that turns tickets into game-style objective cards,<br>
then pays you in **+♥** when you finish them.

[![CI](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/actions/workflows/ci.yml/badge.svg)](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-ef9f27)](LICENSE)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-d4537e)](CONTRIBUTING.md)
[![Self-hosted](https://img.shields.io/badge/hosting-self--hosted-0f6e56)](#-try-it-in-5-minutes)
[![Node 22+](https://img.shields.io/badge/node-22%2B-534ab7)](https://nodejs.org)
[![Release](https://img.shields.io/github/v/release/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6?color=d4537e)](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/releases)

[**Try it**](#-try-it-in-5-minutes) · [**Run it for your team**](#-run-it-for-your-team) · [**How it works**](#-how-it-works) · [**Roadmap**](#%EF%B8%8F-roadmap) · [**Contribute**](#-contributing)

</div>

---

## 🎮 What it does

When a ticket lands on you, Crew DMs you an objective card from whoever assigned it.
Hit **Done** and the card turns into a +♥ reward, right there in the same message.

<table>
  <tr>
    <th>1. A job lands in your DMs</th>
    <th>2. Hit Done, collect the +♥</th>
  </tr>
  <tr>
    <td><img src="docs/assets/slack-job.png" alt="The job card in Slack, with Done, Snooze and Open ticket buttons" width="420"></td>
    <td><img src="docs/assets/done-loop.gif" alt="The card animating: hearts float up, a DONE badge pops in, and +150 rep counts up" width="420"></td>
  </tr>
</table>

### Who's asking?

The card is always "from" a real person, with their real Slack profile photo.

| Situation | The card says |
|---|---|
| A teammate assigned it | **+♥ Priya will appreciate this** |
| You assigned it to yourself | **+♥ Future you will appreciate this** (and later: *"Thanks, past you."*) |
| Nobody, or an automation | **+♥ The crew will appreciate this** |
| It's overdue | **+♥ Priya will *really* appreciate this** |

<table>
  <tr>
    <td><img src="docs/assets/card-self.png" alt="SHIP THE PRICING PAGE. Future you will appreciate this." width="270"></td>
    <td><img src="docs/assets/card-crew.png" alt="ROTATE THE API KEYS. The crew will appreciate this." width="270"></td>
    <td><img src="docs/assets/card-long.png" alt="MIGRATE BILLING WEBHOOKS TO V2. Marcus will appreciate this." width="270"></td>
  </tr>
</table>

## ✨ Features

- 🗺️ **Every ticket gets its own neighbourhood.** Each card sits on an original city map, drawn in code and seeded by the ticket key.
- 🧑‍🤝‍🧑 **Real faces.** Senders show up with their Slack profile photo. Demo people get hand-made illustrations.
- 💖 **The +♥ moment.** Done swaps the card for an animation (floating hearts, a DONE badge, rep counting up) in the *same* message. **Undo** puts it all back.
- ⏰ **Snooze** sends the card back to you later.
- 🎫 **Jira and Linear built in.** Tickets assigned to you arrive as cards. **Done** in Slack closes the ticket, and finishing it in the tool celebrates the card. Reassigned or won't-do tickets tidy themselves away.
- 🧩 **New tools in an afternoon.** A connector is one small file; Crew works out what changed. `npm run new-connector` starts one, and `npm run connector:try` shows real cards before you touch Slack. [Connector guide →](docs/CONNECTORS.md)
- 🔒 **Nothing to host publicly.** Slack connects over Socket Mode, images are uploaded to Slack privately, and ticket tools are polled. No public URL, no webhooks, no accounts.
- 🆓 **Free forever.** MIT licensed, no hosted service. Your team runs its own copy with its own keys.
- 🤖 **AI objective titles** *(coming)* from any provider you like: Anthropic, OpenAI, Gemini, or any OpenAI-compatible endpoint. Or none.

## 🚀 Try it in 5 minutes

You need **Node.js 22+** and a Slack workspace where you can install apps. A free workspace works fine.

**1. Create the Slack app**

1. Go to [api.slack.com/apps](https://api.slack.com/apps) → **Create New App** → **From a manifest**.
2. Pick your workspace and paste [`slack-manifest.yml`](slack-manifest.yml) (YAML tab).
3. **Basic Information → App-Level Tokens → Generate Token and Scopes**: add `connections:write` and copy the `xapp-…` token.
4. **Install App → Install to Workspace**, then copy the **Bot User OAuth Token** (`xoxb-…`).

**2. Configure and run**

```bash
git clone https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6.git crew
cd crew
cp .env.example .env      # paste your two tokens in here
npm install
npm run dev
```

**3. Play**

In Slack, open **Crew** from the sidebar and press a button on its **Home** tab, or type `/crew demo` anywhere
(`/crew demo self`, `crew`, `overdue` and `long` show the other cards). Then hit **Done**. 💖

**4. Connect your tickets**

Add Jira or Linear to `.env` and restart. New tickets assigned to anyone whose email matches their Slack account
arrive as cards from then on:

```bash
# Jira
JIRA_BASE_URL=https://yourteam.atlassian.net
JIRA_EMAIL=crew-bot@yourteam.com
JIRA_API_TOKEN=...

# Linear
LINEAR_API_KEY=lin_api_...

# No tracker handy? A pretend one you drive with /crew sandbox
CREW_SANDBOX=on
```

The [connector guide](docs/CONNECTORS.md) has the details for each. Type `/crew help` in Slack for everything else.

> 🐛 **Found a bug?** Crew is young and the Jira and Linear connectors are new, so you may hit rough edges. If you
> do, feel free to [open a pull request](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/pulls) and help out! Not sure how to fix it?
> [Open an issue](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/new/choose) instead. Every report and fix makes Crew better for everyone. 💖

> **No Slack handy?** `npm run preview` renders every card and the +♥ animation into `preview/`.

## 🏠 Run it for your team

`npm run dev` is for trying it out. For a copy that stays on, use Docker (no ports to open, nothing public):

```bash
cp .env.example .env        # your tokens, plus Jira / Linear
docker compose up -d --build
docker compose logs -f crew
```

Prefer a released image, a plain server with systemd, or a hosting platform like Railway, Render or Fly.io? The
[deploy guide](docs/DEPLOY.md) covers each, plus updates, backups and removing Crew. Something not working? See
[Troubleshooting](docs/TROUBLESHOOTING.md).

## 🧠 How it works

```mermaid
flowchart LR
    T["🎫 Jira · Linear · …"] -- "polled every minute" --> C["🤖 Crew<br/>on your machine"]
    C -- "render card<br/>Satori + resvg" --> C
    C -- "DM over Socket Mode" --> S["💬 Slack"]
    S -- "you hit Done" --> C
    C -- "+♥ animation<br/>same message" --> S
    C -- "marks it done" --> T
```

- **Cards are drawn locally.** [Satori](https://github.com/vercel/satori) lays out the card, [resvg](https://github.com/yisibl/resvg-js) turns it into pixels, and [gifenc](https://github.com/mattdesl/gifenc) makes the +♥ GIF. Only changed pixels are stored per frame, so the animation stays around 100 KB.
- **Slack never has to reach you.** Socket Mode is an outbound WebSocket, and images are uploaded privately and attached to the message.
- **Connectors are tiny.** Each one only lists assigned tasks and marks them done. Crew compares each sync with the last to spot what changed, so every tool behaves the same.
- **The details** (why the GIF is attached rather than put in an image block, sender rules, how syncing works) are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## 🗺️ Roadmap

- [x] Card renderer with map backdrops, real photos and illustrated avatars
- [x] Slack: demo jobs, Done / Undo / Snooze, +♥ animation in the same message
- [x] **Connector kit**, plus **Jira**, **Linear** and a **sandbox**: polling, sender rules, Done and Undo move the ticket
- [x] Rep, levels and streaks
- [ ] **AI objective titles** with any provider, plus a plain fallback ([#21](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/21))
- [x] Docker image, Compose file and a [deploy guide](docs/DEPLOY.md)
- [ ] One-click deploy buttons ([#25](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/25))
- [ ] More connectors: [GitHub Issues](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/15), [Asana](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/16), [Trello](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/17), [ClickUp…](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/18)
- [ ] [Due-soon nudges](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/22), a [weekly recap](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/23), an [opt-in leaderboard](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/24)
- [ ] Verified on Slack's mobile apps ([#9](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/9))

## 🤝 Contributing

**Your team will appreciate this.** Contributions of every size are welcome: code, art, docs, or just trying it
in your workspace and telling us what broke. **If you face a bug, feel free to open a PR and help out!** Small fixes
don't need an issue first.

| Open job | Good first? |
|---|---|
| [Check the cards and animation on Slack for iOS and Android](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/9) | ✅ |
| [Add a new map palette (night city, snow, desert…)](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/10) | ✅ |
| [Draw another illustrated demo avatar](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/11) | ✅ |
| [Try the Jira or Linear connector on your team and report what's odd](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/12) | ✅ |
| Add a [GitHub Issues](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/15), [Asana](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/16) or [Trello](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/17) connector ([guide](docs/CONNECTORS.md#write-your-own)) | |
| [AI objective titles with any provider](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues/21) | |

See [all open jobs](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/issues), or just the [good first issues](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/labels/good%20first%20issue).

Start with [**CONTRIBUTING.md**](CONTRIBUTING.md). It covers setup, a tour of the code, and how to add a connector.
Please also read the [Code of Conduct](CODE_OF_CONDUCT.md), and report security issues privately ([SECURITY.md](SECURITY.md)).

## 🙋 FAQ

**Does it cost anything?** No. You create your own Slack app and run Crew yourself. AI titles are optional and use your own key.

**Where should I run it?** Anywhere that stays on: a small VPS, a home server, a Raspberry Pi, or a hosting
platform's background worker. It needs no public URL. See the [deploy guide](docs/DEPLOY.md).

**Where does my data go?** Nowhere new. Crew runs wherever you run it and talks only to Slack and the ticket tools you connect. It keeps a small state file (`data/crew-state.json`) with ticket keys, titles and who's linked to whom.

**Is this an official game thing?** No. It's an unofficial, fan-made project inspired by the viral
"<em>Lucia will appreciate this</em>" objective-card meme. It isn't affiliated with or endorsed by Rockstar Games or
Take-Two Interactive. All artwork, maps, avatars and fonts here are original or open-license; no game assets are used.

## 📄 License

[MIT](LICENSE). Fonts: [Anton](https://fonts.google.com/specimen/Anton) and [Inter](https://rsms.me/inter/), both under the SIL Open Font License.

<div align="center">
<br>
<sub>Made with +♥ by the crew. Star the repo and <em>the crew will appreciate this.</em> ⭐</sub>
</div>
