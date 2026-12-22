# Run Crew for your team

`npm run dev` is fine for trying Crew. Your team needs a copy that stays on. The good news: Crew is an easy thing to host.

- **No ports, no public URL.** Slack connects over Socket Mode (an outbound WebSocket), and ticket tools are polled.
  It runs behind any firewall, on a home server, a $5 VPS or any platform that runs a background worker.
- **One small folder of state.** Everything Crew remembers lives in `DATA_DIR` (`crew-state.json` and a
  daily backup of it, plus `sandbox.json` if the sandbox is on). Keep it between restarts.
- **Modest needs.** One process on Node.js 22 or newer. It idles around 150 MB of memory; 512 MB leaves room for
  rendering cards.

> **Run one copy per Slack app.** Two copies with the same tokens would each deliver every new ticket, so people
> get cards twice. To move Crew, stop the old copy before starting the new one, and bring `DATA_DIR` along.

Before any of these, create the Slack app and fill in `.env` as in [Try it in 5 minutes](../README.md#-try-it-in-5-minutes).

## Option 1: Docker Compose (recommended)

```bash
git clone https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6.git crew
cd crew
cp .env.example .env        # add your tokens
docker compose up -d --build
docker compose logs -f crew # look for "Crew is running in <workspace>"
```

State lives in the `crew-data` Docker volume, so it survives rebuilds and restarts. The container restarts by
itself if it crashes or the machine reboots.

**Update:**

```bash
git pull
docker compose up -d --build
```

## Option 2: the released image

Every release is published to GitHub Container Registry for `linux/amd64` and `linux/arm64` (a Raspberry Pi 4 or
an ARM VPS works too):

```bash
docker run -d --name crew --restart unless-stopped \
  --env-file .env -e DATA_DIR=/data -v crew-data:/data \
  ghcr.io/7mehul/lucia-would-appreciate-this-slack-bot-gta-6:latest
```

Pin a version (`:1.0.0`) if you'd rather update on purpose. To update: `docker pull` the new tag, then remove and
re-run the container. The volume keeps the state.

## Option 3: a server with Node.js

```bash
git clone https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6.git /opt/crew
cd /opt/crew
cp .env.example .env && chmod 600 .env   # add your tokens
npm ci
npm run build
npm start                                # check it connects, then Ctrl+C
```

To keep it running, use a systemd service. Save this as `/etc/systemd/system/crew.service`, changing `User` to the
account that owns `/opt/crew`:

```ini
[Unit]
Description=Crew Slack bot
After=network-online.target
Wants=network-online.target

[Service]
User=crew
WorkingDirectory=/opt/crew
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now crew
journalctl -u crew -f
```

Crew reads `.env` from its working directory. **Update:** `git pull && npm ci && npm run build`, then
`sudo systemctl restart crew`.

## Option 4: a hosting platform

Any platform that can run a Docker image as an always-on **background worker** works (Railway, Render, Fly.io,
Northflank, a Kubernetes cluster…). The recipe is the same everywhere:

1. Deploy from this repo's `Dockerfile`, or from the released image above.
2. Make it a **worker**: no HTTP port and no health-check URL. Crew doesn't serve web traffic.
3. Attach a **persistent volume** at `/data`.
4. Add the variables from `.env.example` in the platform's settings. You don't need to upload the `.env` file.
5. Run **one instance**, and turn off scale-to-zero or sleeping. Socket Mode needs the process to stay connected.

Free plans that put idle services to sleep won't work: Slack can only reach Crew while it's awake.

## Keeping it healthy

- **Logs.** Crew logs each connection, sync and card it sends, at `LOG_LEVEL=info` by default. Use
  `LOG_LEVEL=debug` when chasing a problem.
- **Check from Slack.** `/crew status` shows which ticket tools are connected and when they last synced.
- **Back up `DATA_DIR`.** It holds rep, levels, streaks, `/crew link` matches and which cards were sent. If you
  lose it, Crew starts fresh: the next sync learns the open tickets again without sending cards for them, and
  everyone's rep goes back to zero. Crew keeps a daily copy next to it (`crew-state.backup.json`) and uses that if the
  main file gets damaged, but a copy in the same folder won't help if you lose the whole disk.
- **Rotate a token.** Put the new token in `.env` (or the platform's settings) and restart.
- **Stuck?** See [Troubleshooting](TROUBLESHOOTING.md).

## Removing Crew

1. Stop it: `docker compose down` (add `-v` to delete the state too), `docker rm -f crew`, or
   `sudo systemctl disable --now crew`.
2. In Slack: [api.slack.com/apps](https://api.slack.com/apps) → Crew → **Settings → Basic Information → Delete App**.
   This removes the bot and revokes its tokens.
3. Revoke the Jira API token or Linear API key you gave Crew.
