// Jira Cloud, via REST v3 with an API token.
// Docs: https://developer.atlassian.com/cloud/jira/platform/rest/v3/

import { z } from "zod";
import { ConnectorError, defineConnector, requestJson, type Person, type Priority, type Task, type TaskStatus } from "./kit.js";

interface JiraUser {
  accountId: string;
  displayName?: string;
  emailAddress?: string | null;
  accountType?: string;
  avatarUrls?: Record<string, string>;
}

interface JiraIssue {
  id: string;
  key: string;
  fields: {
    summary?: string;
    description?: unknown;
    status?: { id: string; name: string; statusCategory?: { key?: string } };
    resolution?: { name?: string } | null;
    assignee?: JiraUser | null;
    duedate?: string | null;
    priority?: { name?: string } | null;
    project?: { key?: string; name?: string };
    updated?: string;
  };
}

interface Transition {
  id: string;
  name: string;
  to: { id: string; name: string; statusCategory?: { key?: string } };
  /** The transition screen's fields (asked for with expand=transitions.fields). */
  fields?: Record<string, { required?: boolean; hasDefaultValue?: boolean; name?: string; allowedValues?: Array<{ id?: string; name?: string }> }>;
}

const FIELDS = ["summary", "description", "status", "resolution", "assignee", "duedate", "priority", "project", "updated"];
const CANCELED = /won['’]?t|cancel|duplicate|declin|reject|invalid|cannot reproduce|not planned|abandon|obsolete/i;
const DONE_NAMES = /^(done|complete|completed|closed|resolved|finished|shipped)$/i;

export default defineConnector({
  id: "jira",
  name: "Jira",
  env: z.object({
    JIRA_BASE_URL: z.url({ error: "should be your Jira site, like https://yourteam.atlassian.net" }),
    JIRA_EMAIL: z.email({ error: "should be the email of the Jira account Crew uses" }),
    JIRA_API_TOKEN: z.string({ error: "is missing (https://id.atlassian.com/manage-profile/security/api-tokens)" }).min(1),
    /** Optional extra JQL to narrow what Crew watches, e.g. `project in (ENG, PAY)`. */
    JIRA_JQL: z.string().optional(),
    /** Optional: the status "Done" moves tickets to. It counts as done, whatever its category. */
    JIRA_DONE_STATUS: z.string().optional(),
  }),

  create(env, ctx) {
    const base = siteUrl(env.JIRA_BASE_URL);
    const auth = `Basic ${Buffer.from(`${env.JIRA_EMAIL}:${env.JIRA_API_TOKEN}`).toString("base64")}`;
    const filter = withoutOrder(env.JIRA_JQL ?? "");
    const scope = filter ? ` AND (${filter})` : "";
    const wanted = env.JIRA_DONE_STATUS?.trim().toLowerCase();

    const api = <T>(path: string, label: string, init: RequestInit = {}) =>
      requestJson<T>(ctx, `${base}/rest/api/3${path}`, {
        ...init,
        label: `Jira: ${label}`,
        headers: { Authorization: auth, Accept: "application/json", "Content-Type": "application/json" },
      });

    const transitions = async (key: string) =>
      (await api<{ transitions: Transition[] }>(`/issue/${encodeURIComponent(key)}/transitions?expand=transitions.fields`, "list transitions"))
        .transitions;

    const transition = (key: string, t: Transition) =>
      api<void>(`/issue/${encodeURIComponent(key)}/transitions`, "change status", {
        method: "POST",
        body: JSON.stringify({ transition: { id: t.id }, ...screenFields(key, t) }),
      });

    /**
     * Fails if the token has expired. Jira doesn't say so when searching or reading an issue: it
     * treats Crew as a stranger, who finds no tickets (200) and can't see any issue (404).
     */
    const whoAmI = () => api<JiraUser>("/myself", "sign-in");

    return {
      id: "jira",
      name: "Jira",

      async check() {
        const me = await whoAmI();
        return me.displayName ?? me.emailAddress ?? me.accountId;
      },

      async fetchAssigned({ since }) {
        await whoAmI();
        // Relative minutes ("-15m") sidestep time zones: absolute JQL dates use the account's zone.
        const window = since
          ? `updated >= "-${Math.ceil((Date.now() - since.getTime()) / 60_000) + 1}m"`
          : "assignee is not EMPTY AND statusCategory != Done";
        const jql = `${window}${scope} ORDER BY updated DESC`;
        const tasks: Task[] = [];
        let nextPageToken: string | undefined;
        do {
          const page = await api<{ issues: JiraIssue[]; nextPageToken?: string | null; isLast?: boolean }>(
            "/search/jql",
            "search issues",
            { method: "POST", body: JSON.stringify({ jql, fields: FIELDS, maxResults: 100, nextPageToken }) },
          );
          tasks.push(...page.issues.map((issue) => toTask(base, issue, wanted)));
          nextPageToken = page.isLast ? undefined : (page.nextPageToken ?? undefined);
        } while (nextPageToken && tasks.length < 5000);
        return tasks;
      },

      async fetchTask(task) {
        try {
          return toTask(base, await api<JiraIssue>(`/issue/${encodeURIComponent(task.id)}?fields=${FIELDS.join(",")}`, "read the issue"), wanted);
        } catch (err) {
          if (!(err instanceof ConnectorError && err.status === 404)) throw err;
          await whoAmI();
          return undefined;
        }
      },

      async whoAssigned(task) {
        if (!task.assignee) return undefined;
        // The changelog is oldest first, so read its last page and walk back to the latest
        // change that gave the ticket to its current assignee.
        const path = `/issue/${encodeURIComponent(task.key)}/changelog`;
        type Page = { values: Array<{ author?: JiraUser; items: Array<{ field?: string; fieldId?: string; to?: string | null; toString?: string | null }> }>; total?: number };
        let page = await api<Page>(`${path}?maxResults=100`, "read the history");
        if ((page.total ?? 0) > 100) page = await api<Page>(`${path}?startAt=${page.total! - 100}&maxResults=100`, "read the history");
        for (const history of [...page.values].reverse()) {
          const gave = history.items.some(
            (i) =>
              (i.fieldId === "assignee" || i.field === "assignee") &&
              (i.to === task.assignee!.id || (!!i.toString && i.toString === task.assignee!.name)),
          );
          if (gave) return history.author ? toPerson(history.author) : undefined;
        }
        // Assigned when the ticket was created: whoever created it.
        const issue = await api<{ fields: { creator?: JiraUser } }>(`/issue/${encodeURIComponent(task.key)}?fields=creator`, "read the creator");
        return issue.fields.creator ? toPerson(issue.fields.creator) : undefined;
      },

      async markDone(task) {
        const current = await api<{ fields: { status: { id: string; name: string; statusCategory?: { key?: string } }; resolution?: { name?: string } | null } }>(
          `/issue/${encodeURIComponent(task.key)}?fields=status,resolution`,
          "read the status",
        );
        // Someone beat Crew to it, and most workflows don't allow Done → Done.
        const now = statusOf(current.fields, wanted);
        if (now === "done") return undefined;
        if (now === "canceled") {
          throw new ConnectorError(`${task.key} was already closed in Jira as "${current.fields.resolution?.name ?? current.fields.status.name}".`);
        }
        const options = await transitions(task.key);
        const pick =
          (wanted &&
            (options.find((t) => t.to.name.toLowerCase() === wanted) ?? options.find((t) => t.name.toLowerCase() === wanted))) ||
          pickDone(options);
        if (!pick) {
          throw new ConnectorError(
            wanted
              ? `There's no way to move ${task.key} to "${env.JIRA_DONE_STATUS}" from "${current.fields.status.name}". Check JIRA_DONE_STATUS and the workflow.`
              : `There's no "done" status ${task.key} can move to from "${current.fields.status.name}". Set JIRA_DONE_STATUS, or check the workflow.`,
          );
        }
        // The name of a button in Jira. Its status wouldn't be recognised as done on the next sync.
        if (wanted && pick.to.name.toLowerCase() !== wanted && pick.to.statusCategory?.key !== "done") {
          throw new ConnectorError(`JIRA_DONE_STATUS should be the status "${pick.to.name}", not "${env.JIRA_DONE_STATUS}", which is how tickets get there.`);
        }
        await transition(task.key, pick);
        return JSON.stringify({ id: current.fields.status.id, name: current.fields.status.name });
      },

      async undoDone(task, token) {
        const before = token ? (JSON.parse(token) as { id: string; name: string }) : undefined;
        const options = await transitions(task.key);
        const back =
          (before && options.find((t) => t.to.id === before.id)) ||
          (before && options.find((t) => t.to.name.toLowerCase() === before.name.toLowerCase())) ||
          options.find((t) => t.to.statusCategory?.key === "indeterminate") ||
          options.find((t) => t.to.statusCategory?.key === "new");
        if (!back) throw new ConnectorError(`Jira's workflow doesn't allow reopening ${task.key} from here. Reopen it in Jira.`);
        await transition(task.key, back);
      },

      async searchPeople(query) {
        const users = await api<JiraUser[]>(`/user/search?maxResults=10&query=${encodeURIComponent(query)}`, "search people");
        return users.filter((u) => u.accountType === "atlassian").map(toPerson);
      },
    };
  },
});

/** The site's address, even if someone pastes the link of a board or an issue. */
export function siteUrl(pasted: string): string {
  const url = new URL(pasted.trim());
  // api.atlassian.com/ex/jira/<site id> needs its path; a site's own address never does.
  return url.hostname === "api.atlassian.com" ? `${url.origin}${url.pathname}`.replace(/\/+$/, "") : url.origin;
}

/** Crew adds its own ORDER BY, so one copied along with a filter has to go (unless it's inside quotes). */
export function withoutOrder(jql: string): string {
  return jql.trim().replace(/^((?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^"'])*?)\s*\border\s+by\b[\s\S]*$/i, "$1").trim();
}

/**
 * "Done" and "Won't do" are both in Jira's done category; the names tell them apart. `wanted` is
 * JIRA_DONE_STATUS: teams that hand over at "Ready for QA" are done there, whatever Jira calls it.
 */
function statusOf(f: Pick<JiraIssue["fields"], "status" | "resolution">, wanted?: string): TaskStatus {
  const name = f.status?.name ?? "";
  const isWanted = !!wanted && name.toLowerCase() === wanted;
  if (f.status?.statusCategory?.key !== "done" && !isWanted) return "open";
  return CANCELED.test(`${f.resolution?.name ?? ""} ${isWanted ? "" : name}`) ? "canceled" : "done";
}

/**
 * Many workflows put a screen on their Done transition that requires a Resolution. Crew fills that in
 * (preferring "Done"/"Fixed", never "Won't Do"); any other required field it can't guess is explained.
 */
export function screenFields(key: string, t: Transition): { fields?: Record<string, unknown> } {
  const fields: Record<string, unknown> = {};
  const missing: string[] = [];
  for (const [id, meta] of Object.entries(t.fields ?? {})) {
    if (!meta.required || meta.hasDefaultValue) continue;
    const values = meta.allowedValues ?? [];
    if (id === "resolution" && values.length) {
      const ok = values.filter((v) => !CANCELED.test(v.name ?? ""));
      const v = ok.find((x) => DONE_NAMES.test(x.name ?? "") || /^fixed$/i.test(x.name ?? "")) ?? ok[0] ?? values[0]!;
      fields.resolution = v.id ? { id: v.id } : { name: v.name };
    } else {
      missing.push(meta.name ?? id);
    }
  }
  if (missing.length) {
    throw new ConnectorError(`Jira needs ${missing.join(", ")} to move ${key} to "${t.to.name}", so finish this one in Jira.`);
  }
  return Object.keys(fields).length ? { fields } : {};
}

/** Prefers a transition called Done (or similar) into the Done category, never "Won't do". */
export function pickDone(options: Transition[]): Transition | undefined {
  const done = options.filter((t) => t.to.statusCategory?.key === "done" && !CANCELED.test(`${t.name} ${t.to.name}`));
  return done.find((t) => DONE_NAMES.test(t.to.name)) ?? done.find((t) => DONE_NAMES.test(t.name)) ?? done[0];
}

function toPerson(u: JiraUser): Person {
  return {
    id: u.accountId,
    name: u.displayName ?? "Someone",
    email: u.emailAddress ?? undefined,
    avatarUrl: u.avatarUrls?.["48x48"],
    isBot: u.accountType === "app",
  };
}

const PRIORITY: Record<string, Priority> = {
  highest: "urgent",
  blocker: "urgent",
  critical: "urgent",
  high: "high",
  major: "high",
  medium: "medium",
  low: "low",
  lowest: "low",
  minor: "low",
  trivial: "low",
};

export function toTask(base: string, issue: JiraIssue, wanted?: string): Task {
  const f = issue.fields;
  return {
    id: issue.id,
    key: issue.key,
    title: f.summary ?? issue.key,
    url: `${base}/browse/${issue.key}`,
    description: adfToText(f.description) || undefined,
    status: statusOf(f, wanted),
    assignee: f.assignee ? toPerson(f.assignee) : undefined,
    dueAt: f.duedate ?? undefined,
    priority: f.priority?.name ? (PRIORITY[f.priority.name.toLowerCase()] ?? "medium") : undefined,
    project: f.project?.name,
    updatedAt: isoDate(f.updated),
  };
}

/** Jira sends "2026-12-10T10:00:00.000+0000"; make it a standard ISO date. */
function isoDate(value: string | undefined): string {
  if (!value) return new Date().toISOString();
  const t = Date.parse(value.replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));
  return Number.isNaN(t) ? new Date().toISOString() : new Date(t).toISOString();
}

/** Atlassian Document Format → plain text. */
export function adfToText(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const n = node as { type?: string; text?: string; content?: unknown[]; attrs?: { text?: string } };
  if (n.type === "text") return n.text ?? "";
  if (n.type === "hardBreak") return " ";
  if (n.type === "mention") return n.attrs?.text ?? "";
  if (n.type === "codeBlock" || n.type === "mediaSingle" || n.type === "media") return " ";
  const inner = (n.content ?? []).map(adfToText).join(n.type === "doc" || n.type?.endsWith("List") ? " " : "");
  return /^(paragraph|heading|listItem|blockquote)$/.test(n.type ?? "") ? `${inner} ` : inner.replace(/\s+/g, " ").trim();
}
