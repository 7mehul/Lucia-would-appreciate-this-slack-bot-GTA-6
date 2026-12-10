# Contributing to Crew

**+♥ The crew will appreciate this.** Thanks for wanting to help! Every kind of contribution counts:

- 🐛 **Try it** in your workspace and [open an issue](../../issues/new/choose) when something breaks or feels off.
- 🎨 **Art:** new map palettes, illustrated avatars, animation ideas.
- 🧩 **Connectors:** Jira first, then Linear, Asana, GitHub Issues, Trello…
- 📝 **Docs:** clearer setup steps, screenshots, translations.

Not sure where to start? Look for issues labelled [`good first issue`](../../labels/good%20first%20issue), or open one
and say what you'd like to work on. For anything bigger than a small fix, please open an issue first so we can agree on
the approach before you put in the time.

## Get set up

You need **Node.js 20+**.

```bash
git clone https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6.git crew
cd crew
npm install
npm run preview     # renders every card and the +♥ GIF into preview/, no Slack needed
```

`npm run preview` is the fastest loop for anything visual. To run the real bot, create your own Slack app (a free
workspace is perfect for testing) by following [Try it in 5 minutes](README.md#-try-it-in-5-minutes), then:

```bash
npm run dev         # restarts on every save
```

| Script | What it does |
|---|---|
| `npm run dev` | Runs the bot and reloads on changes |
| `npm run preview` | Renders sample cards and the animation into `preview/` |
| `npm run assets` | Re-renders the README images in `docs/assets/` |
| `npm run typecheck` | Type-checks everything (CI runs this) |
| `npm run build` | Compiles to `dist/` |

## Find your way around

[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) has a tour of the code and the design. In short:

- `src/render/`: everything visual. Start with `card.ts` (the card) and `map.ts` (the backdrop).
- `src/slack/`: Block Kit messages, uploads, and profile photos.
- `src/index.ts`: the Slack handlers that tie it together.

## Make a change

1. Fork the repo and create a branch: `git checkout -b my-change`.
2. Make your change. Keep it focused: one idea per pull request.
3. Run `npm run typecheck`, and `npm run preview` if you touched anything visual.
4. Open a pull request and fill in the template. **For visual changes, include before and after images.** The preview output is perfect for this.

### Code style

- TypeScript in strict mode, ES modules (imports end in `.js`).
- Small functions with clear names. Comments explain *why*, not *what*.
- Keep user-facing text short, friendly and plain.

### Adding a connector

Connectors plug in behind the `Connector` interface described in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md#connectors-planned).
The interface isn't in the code yet, so if you want to build one, open an issue with the
[connector template](../../issues/new?template=connector_request.yml) first and we'll shape it together.

## The art rules

Crew is a fan-made, unofficial project inspired by a meme, so the visuals must be **our own**:

- ✅ Original drawings, maps, colours and animations, made in code or by you.
- ✅ Fonts under an open licence (like the SIL Open Font License), shipped through npm.
- ❌ No game assets, screenshots, logos, characters, character art or game fonts. No copying any game's HUD design.

Pull requests that add third-party art without a clear open licence can't be merged.

## Security and secrets

- **Never commit tokens or keys.** `.env` is ignored by git. Use `.env.example` for placeholders.
- Found a vulnerability? Please report it privately; see [SECURITY.md](SECURITY.md).

## Code of Conduct

Everyone here follows the [Code of Conduct](CODE_OF_CONDUCT.md). Be kind. The whole point of this bot is to make people feel appreciated.

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
