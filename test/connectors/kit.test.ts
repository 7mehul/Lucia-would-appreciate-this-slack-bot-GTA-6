import assert from "node:assert/strict";
import { test } from "node:test";
import { requestJson } from "../../src/connectors/kit.js";
import { ctxWith } from "../helpers.js";

const ask = (answer: () => Promise<Response>) =>
  requestJson(ctxWith(answer as unknown as typeof fetch), "https://yourteem.example/rest/me", { label: "Jira: sign-in" });
const page = "<!DOCTYPE html><html><head><title>Oops</title></head></html>";

test("when a tool can't be reached, the error says which address and why", async () => {
  const dns = Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
  await assert.rejects(ask(() => Promise.reject(dns)), {
    message: "Jira: sign-in failed: couldn't reach yourteem.example (ENOTFOUND). Check the address and the network.",
  });
  await assert.rejects(ask(() => Promise.reject(new TypeError("fetch failed"))), /couldn't reach yourteem\.example\. Check/);
  await assert.rejects(ask(() => Promise.reject(new DOMException("aborted", "TimeoutError"))), /yourteem\.example took too long to answer/);
});

test("a web page instead of data is explained, not quoted", async () => {
  await assert.rejects(ask(async () => new Response(page)), /yourteem\.example didn't answer like an API\. Check the address/);
  await assert.rejects(ask(async () => new Response(page, { status: 404 })), { message: "Jira: sign-in failed: HTTP 404." });
  await assert.rejects(ask(async () => new Response('{"error":"nope"}', { status: 400 })), /HTTP 400\. \{"error":"nope"\}/);
});

test("answers with data, or with nothing at all, are passed on", async () => {
  assert.deepEqual(await ask(async () => Response.json({ ok: 1 })), { ok: 1 });
  assert.equal(await ask(async () => new Response(null, { status: 204 })), undefined);
});
