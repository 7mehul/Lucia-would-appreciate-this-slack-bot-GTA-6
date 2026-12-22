// Fakes for testing the engine and connectors without Slack or any ticket tool.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Connector, ConnectorContext, Person, Task } from "../src/connectors/kit.js";
import { Engine, type Delivery } from "../src/core/engine.js";
import type { Identity } from "../src/core/identity.js";
import { Store, type SentCard } from "../src/core/store.js";

export const tempDir = () => mkdtempSync(join(tmpdir(), "crew-test-"));

export const priya: Person = { id: "u-priya", name: "Priya Shah", email: "priya@example.com" };
export const mehul: Person = { id: "u-mehul", name: "Mehul A", email: "mehul@example.com" };
export const robot: Person = { id: "u-bot", name: "Automation", isBot: true };

/** Slack IDs for the people above, as if matched by email. */
export const slackIds: Record<string, string> = { "u-priya": "SLACK_PRIYA", "u-mehul": "SLACK_MEHUL" };

export function task(over: Partial<Task> = {}): Task {
  return {
    id: "t1",
    key: "ENG-1",
    title: "Fix the checkout bug",
    url: "https://example.com/ENG-1",
    status: "open",
    assignee: mehul,
    priority: "high",
    updatedAt: new Date().toISOString(),
    ...over,
  };
}

/** A ticket tool that lives in memory. Tests change `tasks` and call `engine.poll`. */
export class FakeConnector implements Connector {
  id = "fake";
  name = "Fake";
  tasks = new Map<string, Task>();
  assigners = new Map<string, Person>();
  calls: string[] = [];

  set(t: Task, assignedBy?: Person): void {
    this.tasks.set(t.id, { ...t, updatedAt: new Date().toISOString() });
    if (assignedBy) this.assigners.set(t.id, assignedBy);
  }
  async check() {
    return "tester";
  }
  async fetchAssigned({ since }: { since?: Date }) {
    return [...this.tasks.values()].filter((t) => since || (t.assignee && t.status === "open"));
  }
  async fetchTask(t: Task) {
    return this.tasks.get(t.id);
  }
  async whoAssigned(t: Task) {
    return this.assigners.get(t.id);
  }
  async markDone(t: Task) {
    this.calls.push(`markDone ${t.key}`);
    const cur = this.tasks.get(t.id)!;
    this.tasks.set(t.id, { ...cur, status: "done", updatedAt: new Date().toISOString() });
    return "was-open";
  }
  async undoDone(t: Task, token: string | undefined) {
    this.calls.push(`undoDone ${t.key} ${token}`);
    const cur = this.tasks.get(t.id)!;
    this.tasks.set(t.id, { ...cur, status: "open", updatedAt: new Date().toISOString() });
  }
}

export interface Sent {
  kind: "job" | "working" | "celebrate" | "restore" | "close" | "snooze" | "resend";
  to?: string;
  sender?: string;
  objective?: string;
  line?: string;
  note?: string;
  canUndo?: boolean;
  rep?: number;
}

export class FakeDelivery implements Delivery {
  sent: Sent[] = [];
  private n = 0;
  async sendJob(to: string, job: { objective: string; sender: { name: string }; line: string }) {
    this.sent.push({ kind: "job", to, sender: job.sender.name, objective: job.objective, line: job.line });
    this.n += 1;
    return { channel: `D-${to}`, ts: `ts-${this.n}`, cardFileId: `F-${this.n}` };
  }
  async showWorking() {
    this.sent.push({ kind: "working" });
  }
  async celebrate(_card: SentCard, _state: unknown, done: { sender: { name: string }; rep: number; objective: string }, opts: { canUndo: boolean }) {
    this.sent.push({ kind: "celebrate", sender: done.sender.name, canUndo: opts.canUndo, rep: done.rep, objective: done.objective });
  }
  async restore() {
    this.sent.push({ kind: "restore" });
  }
  async close(_card: SentCard, _state: unknown, note: string) {
    this.sent.push({ kind: "close", note });
  }
  async snooze() {
    this.sent.push({ kind: "snooze" });
  }
  async resend(card: SentCard) {
    this.sent.push({ kind: "resend" });
    this.n += 1;
    return { ...card, ts: `ts-${this.n}` };
  }
}

export const fakeIdentity: Identity = {
  async slackUserFor(_c, person) {
    return person ? (person.slackUserId ?? slackIds[person.id]) : undefined;
  },
  async slackUserByEmail() {
    return undefined;
  },
  async timeZone() {
    return undefined;
  },
};

export const quiet = { debug() {}, info() {}, warn() {}, error() {} };

export function setup() {
  const connector = new FakeConnector();
  const delivery = new FakeDelivery();
  const store = new Store(tempDir());
  const engine = new Engine({ connectors: [connector], store, identity: fakeIdentity, delivery, log: quiet, pollMs: 60_000 });
  return { connector, delivery, store, engine };
}

/** A fetch that answers from a list of routes and records every request. */
export function fakeFetch(routes: Array<{ match: (url: string, init: RequestInit) => boolean; json?: unknown; status?: number }>) {
  const calls: Array<{ url: string; method: string; body?: unknown }> = [];
  const fn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    calls.push({ url, method, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    const route = routes.find((r) => r.match(url, init));
    if (!route) return new Response(`no fake route for ${method} ${url}`, { status: 404 });
    const status = route.status ?? 200;
    return status === 204 ? new Response(null, { status }) : new Response(JSON.stringify(route.json ?? {}), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { fetch: fn, calls };
}

export function ctxWith(fetch: typeof globalThis.fetch): ConnectorContext {
  return { fetch, log: () => undefined, dataDir: tempDir() };
}
