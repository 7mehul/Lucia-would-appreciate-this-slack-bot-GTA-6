// Every connector Crew knows. A connector turns on when any of its environment variables
// is set in .env.

import type { z } from "zod";
import jira from "./jira.js";
import type { Connector, ConnectorContext, ConnectorDefinition } from "./kit.js";
import linear from "./linear.js";
import sandbox from "./sandbox.js";

export const connectorDefinitions: Array<ConnectorDefinition<z.ZodObject>> = [
  jira,
  linear,
  // new connectors go above this line (npm run new-connector adds them here)
  sandbox,
];

export function findDefinition(id: string): ConnectorDefinition<z.ZodObject> | undefined {
  return connectorDefinitions.find((d) => d.id === id);
}

/** Variables the connector reads (for docs and error messages). */
export function envKeys(def: ConnectorDefinition<z.ZodObject>): string[] {
  return Object.keys(def.env.shape);
}

export function isConfigured(def: ConnectorDefinition<z.ZodObject>, env: NodeJS.ProcessEnv): boolean {
  return envKeys(def).some((k) => !!env[k]?.trim());
}

/** Creates one connector, or explains what's missing from .env. */
export function createConnector(
  def: ConnectorDefinition<z.ZodObject>,
  env: NodeJS.ProcessEnv,
  ctx: ConnectorContext,
): { connector?: Connector; problems: string[] } {
  // Blank lines in .env ("JIRA_JQL=") mean "not set".
  const values = Object.fromEntries(envKeys(def).map((k) => [k, env[k]?.trim() || undefined]));
  const parsed = def.env.safeParse(values);
  if (!parsed.success) {
    return { problems: parsed.error.issues.map((i) => `${def.name}: ${i.path.join(".")} ${i.message}`) };
  }
  return { connector: def.create(parsed.data, ctx), problems: [] };
}

/** Every connector that's turned on in .env. */
export function loadConnectors(env: NodeJS.ProcessEnv, ctx: ConnectorContext): { connectors: Connector[]; problems: string[] } {
  const connectors: Connector[] = [];
  const problems: string[] = [];
  for (const def of connectorDefinitions) {
    if (!isConfigured(def, env)) continue;
    const r = createConnector(def, env, ctx);
    if (r.connector) connectors.push(r.connector);
    problems.push(...r.problems);
  }
  return { connectors, problems };
}
