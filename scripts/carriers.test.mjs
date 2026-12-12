// Run with Node 22.6+ and --experimental-strip-types.
import { test } from "node:test";
import assert from "node:assert/strict";
import { carrierTasks, pingSummary } from "../src/komari/carriers.ts";

test("matches public tasks by carrier and node without merging different routes", () => {
  const tasks = [
    { id: 1, name: "上海電信", clients: ["a"] },
    { id: 2, name: "CT Guangzhou" },
    { id: 3, name: "Beijing-CUCC" },
    { id: 4, name: "China Mobile" },
  ];
  assert.deepEqual(carrierTasks(tasks, "a").map(t => t.id), [1, 3, 4]);
  assert.deepEqual(carrierTasks(tasks, "b").map(t => t.id), [2, 3, 4]);
  assert.ok(carrierTasks([{ id: 5, name: "Cloudflare" }], "a").every(t => !t));
});

test("15 minute averages ignore other tasks, malformed values and old samples", () => {
  const now = Date.now();
  const sample = (value, secondsAgo = 0, task_id = 1) =>
    ({ value, time: new Date(now - secondsAgo * 1000).toISOString(), task_id });
  const records = [sample(10, 900), sample(30), sample(-1), sample(-1), sample(1, 901), sample(200, 0, 2), sample(null)];
  assert.deepEqual(pingSummary(records, 1, now), { ms: 20, loss: 50 });
  assert.equal(pingSummary(records, 3, now), null);
  assert.deepEqual(pingSummary([sample(-1)], 1, now), { ms: null, loss: 100 });
  assert.deepEqual(pingSummary([sample(0)], 1, now), { ms: 0, loss: 0 });
});
