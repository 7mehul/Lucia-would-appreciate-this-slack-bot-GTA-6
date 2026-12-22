// Checks every connector should pass. New connectors get this for free:
//   connectorContract("trello", () => makeYourConnectorWithAFakeFetch());

import assert from "node:assert/strict";
import { test } from "node:test";
import { taskProblem, type Connector } from "../../src/connectors/kit.js";

export function connectorContract(id: string, make: () => Connector): void {
  test(`${id}: follows the connector contract`, async () => {
    const c = make();
    assert.equal(c.id, id, "id should match the definition");
    assert.ok(c.name, "needs a name");
    assert.ok(await c.check(), "check() should say who it's connected as");

    const tasks = await c.fetchAssigned({});
    assert.ok(tasks.length > 0, "the fixture should have at least one task");
    for (const t of tasks) {
      assert.equal(taskProblem(t), undefined, `${t.key} isn't a valid task`);
      assert.ok(t.assignee, `${t.key}: fetchAssigned should only return assigned tasks`);
    }
    const ids = new Set(tasks.map((t) => t.id));
    assert.equal(ids.size, tasks.length, "task ids should be unique");
    if (c.fetchTask) {
      const again = await c.fetchTask(tasks[0]!);
      assert.equal(again?.id, tasks[0]!.id, "fetchTask should return the same task");
      assert.equal(taskProblem(again), undefined);
    }
    if (c.undoDone) assert.ok(c.markDone, "undoDone needs markDone");
  });
}
