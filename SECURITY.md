# Security

Crew handles Slack, Jira and Linear tokens, so security reports matter a lot to us.

## Reporting a vulnerability

**Please don't open a public issue.** Instead, report it privately:

1. Go to the repo's **Security** tab → **Report a vulnerability**
   ([direct link](https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/security/advisories/new)).
2. Describe the problem, how to reproduce it, and what an attacker could do with it.

You'll get a reply as soon as possible. Once it's fixed, we're happy to credit you in the release notes.

## Keeping your install safe

- Keep tokens and keys in environment variables (`.env` locally, or your host's secret manager). Never commit them.
- Crew needs no public URL. Don't expose it to the internet.
- Give the Jira or Linear account Crew uses access to only the projects or teams it needs.
- If a token leaks, replace it right away: in Slack's app settings (**OAuth & Permissions** and **Basic Information**),
  [Atlassian's API tokens](https://id.atlassian.com/manage-profile/security/api-tokens), or Linear → **Settings → Security & access**.
