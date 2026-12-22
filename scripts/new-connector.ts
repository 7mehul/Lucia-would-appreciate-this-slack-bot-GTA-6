// Starts a new connector: the connector file, a test with a fixture, and an entry in the
// registry. Usage: npm run new-connector -- trello

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const id = (process.argv[2] ?? "").toLowerCase();
if (!/^[a-z][a-z0-9-]{1,30}$/.test(id)) {
  console.error("Usage: npm run new-connector -- <name>   (lowercase, like trello or github-issues)");
  process.exit(1);
}
const Name = id.split("-").map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" ");
const ENV = id.toUpperCase().replace(/-/g, "_");
const camel = id.replace(/-(\w)/g, (_m, c: string) => c.toUpperCase());
const root = new URL("../", import.meta.url);
const file = (path: string) => new URL(path, root);

const files: Record<string, string> = {
  [`src/connectors/${id}.ts`]: `// ${Name}. Docs: TODO link to the API docs.
// See docs/CONNECTORS.md for a walkthrough. Try it with: npm run connector:try -- ${id}

import { z } from "zod";
import { defineConnector, requestJson, type Person, type Task } from "./kit.js";

export default defineConnector({
  id: "${id}",
  name: "${Name}",
  env: z.object({
    ${ENV}_API_TOKEN: z.string({ error: "is missing (TODO: where people create one)" }).min(1),
  }),

  create(env, ctx) {
    // TODO: the API's base URL and auth header.
    const api = <T>(path: string, label: string, init: RequestInit = {}) =>
      requestJson<T>(ctx, \`https://api.example.com\${path}\`, {
        ...init,
        label: \`${Name}: \${label}\`,
        headers: { Authorization: \`Bearer \${env.${ENV}_API_TOKEN}\`, "Content-Type": "application/json" },
      });

    return {
      id: "${id}",
      name: "${Name}",

      async check() {
        // TODO: any cheap call that proves the token works, returning a name.
        const me = await api<{ name: string }>("/me", "check the connection");
        return me.name;
      },

      async fetchAssigned({ since }) {
        // TODO: without \`since\`, every open task that has an assignee.
        // With \`since\`, every task updated since then, in any status, assigned or not.
        const items = await api<unknown[]>(\`/tasks?updated_since=\${since?.toISOString() ?? ""}\`, "list tasks");
        return items.map(toTask);
      },

      // Optional: add \`async fetchTask(task)\` so Crew can tell when a task has been deleted. It returns
      // that one task as it is now, or undefined if it's gone.

      // Optional, but it's what makes the joke land: who gave it to them?
      async whoAssigned(_task) {
        return undefined;
      },

      async markDone(task) {
        // TODO: mark it done. Return whatever undoDone needs (like the previous status).
        await api(\`/tasks/\${task.id}\`, "mark it done", { method: "PATCH", body: JSON.stringify({ done: true }) });
        return undefined;
      },

      async undoDone(task) {
        await api(\`/tasks/\${task.id}\`, "reopen it", { method: "PATCH", body: JSON.stringify({ done: false }) });
      },

      async searchPeople(_query) {
        return [] as Person[];
      },
    };
  },
});

// TODO: map the API's task to Crew's Task.
export function toTask(raw: unknown): Task {
  const t = raw as { id: string; key: string; title: string; url: string; done: boolean; assignee?: { id: string; name: string; email?: string }; updated_at: string };
  return {
    id: t.id,
    key: t.key,
    title: t.title,
    url: t.url,
    status: t.done ? "done" : "open",
    assignee: t.assignee ? { id: t.assignee.id, name: t.assignee.name, email: t.assignee.email } : undefined,
    updatedAt: t.updated_at,
  };
}
`,
  [`test/connectors/${id}.test.ts`]: `import { readFileSync } from "node:fs";
import { createConnector } from "../../src/connectors/index.js";
import type { Connector } from "../../src/connectors/kit.js";
import ${camel} from "../../src/connectors/${id}.js";
import { ctxWith, fakeFetch } from "../helpers.js";
import { connectorContract } from "./contract.js";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(\`../fixtures/${id}/\${name}.json\`, import.meta.url), "utf8"));

function make(): Connector {
  // TODO: answer each API call with a saved (anonymised) response from test/fixtures/${id}/.
  const f = fakeFetch([
    { match: (u) => u.endsWith("/me"), json: { name: "Crew Bot" } },
    { match: (u) => u.includes("/tasks"), json: fixture("tasks") },
  ]);
  const { connector } = createConnector(${camel}, { ${ENV}_API_TOKEN: "test" }, ctxWith(f.fetch));
  return connector!;
}

connectorContract("${id}", make);
`,
  [`test/fixtures/${id}/tasks.json`]: `[
  {
    "id": "1",
    "key": "${ENV.slice(0, 3)}-1",
    "title": "Replace me with a real (anonymised) API response",
    "url": "https://example.com/tasks/1",
    "done": false,
    "assignee": { "id": "u1", "name": "Sam Rivera", "email": "sam@example.com" },
    "updated_at": "2026-12-10T09:00:00.000Z"
  }
]
`,
};

for (const [path, content] of Object.entries(files)) {
  if (existsSync(file(path))) {
    console.error(`${path} already exists. Pick another name, or delete it first.`);
    process.exit(1);
  }
}
for (const [path, content] of Object.entries(files)) {
  mkdirSync(file(path.slice(0, path.lastIndexOf("/") + 1)), { recursive: true });
  writeFileSync(file(path), content);
  console.log(`created ${path}`);
}

const registry = file("src/connectors/index.ts");
let src = readFileSync(registry, "utf8");
src = src
  .replace(/(import linear from "\.\/linear\.js";\n)/, `$1import ${camel} from "./${id}.js";\n`)
  .replace("  // new connectors go above this line", `  ${camel},\n  // new connectors go above this line`);
writeFileSync(registry, src);
console.log("added it to src/connectors/index.ts");
console.log(`
Next:
  1. Fill in the TODOs in src/connectors/${id}.ts (docs/CONNECTORS.md walks through it).
  2. Put ${ENV}_API_TOKEN=... in .env and run: npm run connector:try -- ${id}
  3. Save a real response (anonymised) in test/fixtures/${id}/ and run: npm test
`);
