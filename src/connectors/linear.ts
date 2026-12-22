// Linear, via its GraphQL API with a personal API key.
// Docs: https://linear.app/developers/graphql

import { z } from "zod";
import { ConnectorError, defineConnector, requestJson, type Person, type Priority, type Task, type TaskStatus } from "./kit.js";

const API = "https://api.linear.app/graphql";

interface LinearUser {
  id: string;
  name: string;
  email?: string | null;
  avatarUrl?: string | null;
}

interface LinearIssue {
  id: string;
  identifier: string;
  title: string;
  description?: string | null;
  url: string;
  dueDate?: string | null;
  priority?: number | null;
  updatedAt: string;
  state: { id: string; name: string; type: string };
  assignee?: LinearUser | null;
  team?: { key: string; name: string } | null;
}

const ISSUE_FIELDS = `id identifier title description url dueDate priority updatedAt
  state { id name type } assignee { id name email avatarUrl } team { key name }`;

export default defineConnector({
  id: "linear",
  name: "Linear",
  env: z.object({
    LINEAR_API_KEY: z.string({ error: "is missing (Linear → Settings → Security & access → Personal API keys)" }).min(1),
    /** Optional: only these teams, by key, e.g. "ENG,DES". */
    LINEAR_TEAMS: z.string().optional(),
  }),

  create(env, ctx) {
    // Linear's team keys are always capitals, and its filter is picky about that.
    const teams = (env.LINEAR_TEAMS ?? "").split(",").map((t) => t.trim().toUpperCase()).filter(Boolean);

    async function gql<T>(label: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
      const res = await requestJson<{ data?: T; errors?: Array<{ message: string }> }>(ctx, API, {
        method: "POST",
        label: `Linear: ${label}`,
        // Personal API keys go in the header as they are, without "Bearer".
        headers: { Authorization: env.LINEAR_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ query, variables }),
      });
      if (res.errors?.length || !res.data) {
        throw new ConnectorError(`Linear: ${label} failed: ${res.errors?.map((e) => e.message).join("; ") ?? "no data"}`);
      }
      return res.data;
    }

    return {
      id: "linear",
      name: "Linear",

      async check() {
        const { viewer } = await gql<{ viewer: LinearUser }>("sign-in", "query { viewer { id name email } }");
        return viewer.name;
      },

      async fetchAssigned({ since }) {
        const filter: Record<string, unknown> = {
          ...(teams.length ? { team: { key: { in: teams } } } : {}),
          ...(since
            ? { updatedAt: { gte: since.toISOString() } }
            : { assignee: { null: false }, state: { type: { nin: ["completed", "canceled", "duplicate"] } } }),
        };
        const tasks: Task[] = [];
        let after: string | undefined;
        do {
          const { issues } = await gql<{ issues: { nodes: LinearIssue[]; pageInfo: { hasNextPage: boolean; endCursor?: string | null } } }>(
            "list issues",
            `query Issues($filter: IssueFilter, $after: String) {
              issues(filter: $filter, first: 100, after: $after) {
                nodes { ${ISSUE_FIELDS} }
                pageInfo { hasNextPage endCursor }
              }
            }`,
            { filter, after },
          );
          tasks.push(...issues.nodes.map(toTask));
          after = issues.pageInfo.hasNextPage ? (issues.pageInfo.endCursor ?? undefined) : undefined;
        } while (after && tasks.length < 5000);
        return tasks;
      },

      async fetchTask(task) {
        // Deleted issues sit in Linear's trash, which lists leave out unless asked.
        const { issues } = await gql<{ issues: { nodes: LinearIssue[] } }>(
          "read the issue",
          `query Issue($id: ID!) { issues(filter: { id: { eq: $id } }, first: 1) { nodes { ${ISSUE_FIELDS} } } }`,
          { id: task.id },
        );
        return issues.nodes[0] && toTask(issues.nodes[0]);
      },

      async whoAssigned(task) {
        if (!task.assignee) return undefined;
        // History is newest first: the first entry that gave it to the current assignee wins.
        const { issue } = await gql<{
          issue: {
            creator?: LinearUser | null;
            history: { nodes: Array<{ toAssigneeId?: string | null; actor?: LinearUser | null; botActor?: { name?: string | null } | null }> };
          };
        }>(
          "read the history",
          `query Who($id: String!) {
            issue(id: $id) {
              creator { id name email avatarUrl }
              history(first: 50) { nodes { toAssigneeId actor { id name email avatarUrl } botActor { name } } }
            }
          }`,
          { id: task.id },
        );
        const entry = issue.history.nodes.find((h) => h.toAssigneeId === task.assignee!.id);
        if (entry?.actor) return toPerson(entry.actor);
        if (entry?.botActor) return { id: `bot:${entry.botActor.name ?? "integration"}`, name: entry.botActor.name ?? "An integration", isBot: true };
        // Assigned when it was created: whoever created it.
        return issue.creator ? toPerson(issue.creator) : undefined;
      },

      async markDone(task) {
        const { issue } = await gql<{ issue: { state: { id: string; name: string; type: string }; team: { states: { nodes: Array<{ id: string; name: string; type: string; position: number }> } } } }>(
          "read the workflow",
          `query States($id: String!) {
            issue(id: $id) { state { id name type } team { states { nodes { id name type position } } } }
          }`,
          { id: task.id },
        );
        if (issue.state.type === "completed") return undefined; // someone beat Crew to it
        if (issue.state.type === "canceled" || issue.state.type === "duplicate") {
          throw new ConnectorError(`${task.key} was already closed in Linear as "${issue.state.name}".`);
        }
        const completed = issue.team.states.nodes.filter((s) => s.type === "completed").sort((a, b) => a.position - b.position);
        const done = completed.find((s) => s.name.toLowerCase() === "done") ?? completed[0];
        if (!done) throw new ConnectorError(`${task.key}'s team has no completed status in Linear.`);
        await setState(task.id, done.id);
        return issue.state.id;
      },

      async undoDone(task, previousStateId) {
        if (!previousStateId) throw new ConnectorError(`Crew doesn't know ${task.key}'s previous status. Reopen it in Linear.`);
        await setState(task.id, previousStateId);
      },

      async searchPeople(query) {
        const q = query.trim();
        const filter = q.includes("@") ? { email: { eq: q.toLowerCase() } } : { name: { containsIgnoreCase: q } };
        const { users } = await gql<{ users: { nodes: LinearUser[] } }>(
          "search people",
          `query People($filter: UserFilter) { users(filter: $filter, first: 10) { nodes { id name email avatarUrl } } }`,
          { filter },
        );
        return users.nodes.map(toPerson);
      },
    };

    async function setState(id: string, stateId: string): Promise<void> {
      const { issueUpdate } = await gql<{ issueUpdate: { success: boolean } }>(
        "change status",
        `mutation Move($id: String!, $stateId: String!) { issueUpdate(id: $id, input: { stateId: $stateId }) { success } }`,
        { id, stateId },
      );
      if (!issueUpdate.success) throw new ConnectorError("Linear didn't accept the status change.");
    }
  },
});

function toPerson(u: LinearUser): Person {
  return { id: u.id, name: u.name, email: u.email ?? undefined, avatarUrl: u.avatarUrl ?? undefined };
}

// Linear: 0 none, 1 urgent, 2 high, 3 medium, 4 low.
const PRIORITY: Priority[] = ["none", "urgent", "high", "medium", "low"];

export function toTask(issue: LinearIssue): Task {
  const type = issue.state.type;
  const status: TaskStatus = type === "completed" ? "done" : type === "canceled" || type === "duplicate" ? "canceled" : "open";
  return {
    id: issue.id,
    key: issue.identifier,
    title: issue.title,
    url: issue.url,
    description: issue.description ?? undefined,
    status,
    assignee: issue.assignee ? toPerson(issue.assignee) : undefined,
    dueAt: issue.dueDate ?? undefined,
    priority: PRIORITY[Math.round(issue.priority ?? 0)] ?? "none",
    project: issue.team?.name,
    updatedAt: issue.updatedAt,
  };
}
