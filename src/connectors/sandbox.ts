// The sandbox: a pretend ticket tool that lives in a JSON file, driven from Slack with
// `/crew sandbox`. Try Crew end to end without Jira or Linear. It's also the smallest
// complete connector, so it's a good one to read first.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { ConnectorError, defineConnector, type Connector, type Person, type Task, type TaskStatus } from "./kit.js";

const DOCS = "https://github.com/7mehul/Lucia-would-appreciate-this-slack-bot-GTA-6/blob/main/docs/CONNECTORS.md#the-sandbox";

interface SandboxTask extends Task {
  assignedBy?: Person;
}

/** The sandbox's extra powers, used by `/crew sandbox`. */
export interface Sandbox extends Connector {
  add(input: { title: string; assignee: Person; assignedBy?: Person; description?: string; dueAt?: string }): Task;
  setStatus(key: string, status: TaskStatus): Task;
  list(): Task[];
}

export function isSandbox(c: Connector | undefined): c is Sandbox {
  return c?.id === "sandbox";
}

export default defineConnector({
  id: "sandbox",
  name: "Sandbox",
  env: z.object({
    CREW_SANDBOX: z.enum(["on", "true", "1"], { error: 'should be "on" to turn on the sandbox' }),
  }),

  create(_env, ctx): Sandbox {
    const file = join(ctx.dataDir, "sandbox.json");
    let tasks: SandboxTask[] = [];
    try {
      tasks = JSON.parse(readFileSync(file, "utf8")) as SandboxTask[];
    } catch {
      tasks = [];
    }
    const save = () => writeFileSync(file, JSON.stringify(tasks, null, 1));
    const find = (key: string) => {
      const t = tasks.find((x) => x.key.toLowerCase() === key.toLowerCase());
      if (!t) throw new ConnectorError(`There's no sandbox ticket ${key}. Try /crew sandbox list.`);
      return t;
    };
    const touch = (t: SandboxTask) => {
      t.updatedAt = new Date().toISOString();
      save();
      return t;
    };
    const plain = ({ assignedBy: _who, ...t }: SandboxTask): Task => t;

    return {
      id: "sandbox",
      name: "Sandbox",

      async check() {
        return "pretend tickets in data/sandbox.json";
      },

      async fetchAssigned({ since }) {
        return tasks
          .filter((t) => (since ? Date.parse(t.updatedAt) >= since.getTime() : t.assignee && t.status === "open"))
          .map(plain);
      },

      async fetchTask(task) {
        const t = tasks.find((x) => x.id === task.id);
        return t && plain(t);
      },

      async whoAssigned(task) {
        return tasks.find((t) => t.id === task.id)?.assignedBy;
      },

      async markDone(task) {
        const t = find(task.key);
        const before = t.status;
        t.status = "done";
        touch(t);
        return before;
      },

      async undoDone(task, before) {
        const t = find(task.key);
        t.status = (before as TaskStatus | undefined) ?? "open";
        touch(t);
      },

      async searchPeople() {
        return []; // Sandbox people are Slack users already.
      },

      add({ title, assignee, assignedBy, description, dueAt }) {
        const n = tasks.reduce((max, t) => Math.max(max, Number(t.key.split("-")[1]) || 0), 0) + 1;
        const t: SandboxTask = {
          id: `sbx-${n}`,
          key: `SBX-${n}`,
          title,
          url: DOCS,
          description,
          status: "open",
          assignee,
          assignedBy,
          dueAt,
          priority: "medium",
          project: "Sandbox",
          updatedAt: new Date().toISOString(),
        };
        tasks.push(t);
        save();
        return plain(t);
      },

      setStatus(key, status) {
        const t = find(key);
        t.status = status;
        return plain(touch(t));
      },

      list() {
        return tasks.map(plain);
      },
    };
  },
});
