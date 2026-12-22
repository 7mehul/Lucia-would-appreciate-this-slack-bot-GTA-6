import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Store } from "../src/core/store.js";
import { tempDir } from "./helpers.js";

const damaged = (dir: string) => readdirSync(dir).filter((f) => f.includes(".damaged-"));

test("what's saved is there after a restart", () => {
  const dir = tempDir();
  const a = new Store(dir);
  a.player("U1").rep = 500;
  a.setLink("jira", "p1", "U1");
  a.flush();
  const b = new Store(dir);
  assert.equal(b.player("U1").rep, 500);
  assert.equal(b.link("jira", "p1"), "U1");
});

for (const [what, text] of [
  ["cut off half-way", '{"version":1,"players":{"U1":{"rep":5000,"jobsD'],
  ["empty", ""],
  ["not Crew's", "[1, 2]"],
  ["missing its insides", '{"version":1,"players":null}'],
] as const) {
  test(`a state file that's ${what} is set aside, and the backup is used`, () => {
    const dir = tempDir();
    const a = new Store(dir);
    a.player("U1").rep = 500;
    a.flush();
    writeFileSync(join(dir, "crew-state.json"), text);

    const said: string[] = [];
    const b = new Store(dir, (m) => said.push(m));
    assert.equal(b.player("U1").rep, 500);
    assert.equal(damaged(dir).length, 1);
    assert.equal(readFileSync(join(dir, damaged(dir)[0]!), "utf8"), text);
    assert.match(said.join(), /damaged.*backup/);
  });
}

test("a damaged file without a backup: starts fresh, keeps the file, and says so", () => {
  const dir = tempDir();
  writeFileSync(join(dir, "crew-state.json"), '{"players":{"U1":{"rep":5000');
  const said: string[] = [];
  const s = new Store(dir, (m) => said.push(m));
  s.player("U2").rep = 1;
  s.flush();
  assert.match(readFileSync(join(dir, damaged(dir)[0]!), "utf8"), /5000/);
  assert.match(said.join(), /no backup/);
});

test("the backup is written once a day, not on every save", () => {
  const dir = tempDir();
  const s = new Store(dir);
  s.player("U1").rep = 1;
  s.flush();
  const backup = join(dir, "crew-state.backup.json");
  assert.ok(existsSync(backup));
  s.player("U1").rep = 2;
  s.flush();
  assert.equal(JSON.parse(readFileSync(backup, "utf8")).players.U1.rep, 1);
});
