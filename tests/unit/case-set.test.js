import test from "node:test";
import assert from "node:assert/strict";
import { definition, saveDefinition } from "../../cloud/case-set.mjs";
import { scriptRecipe, scriptPlan } from "../../src/domain/script-recipe.js";
import { confirmPlan } from "../../cloud/review.mjs";
import { recoveryWork } from "../../cloud/recovery.mjs";
const initial = {
  id: "case",
  status: "review",
  sites: ["web", "admin"],
  dataPlan: scriptRecipe,
  report: {
    steps: scriptPlan().map((s) => s.label),
    inputs: scriptPlan(),
    pending: [{ name: "suggestion" }],
  },
};
test("confirmed selection excludes planning suggestions, including on replay", async () => {
  const root = confirmPlan(initial, scriptPlan("description"));
  assert.deepEqual(root.report.pending, []);
  const work = await recoveryWork(
    {
      ...root,
      status: "approved",
      planRef: "past",
      planInputs: root.report.inputs,
    },
    async () => ({ ...initial, id: "past" }),
  );
  assert.deepEqual(work.cloudPlan.pending, []);
  assert.equal(work.planInputs.length, 10);
});
test("editing a saved suite preserves evidence, validates versions and guards writes", () => {
  const root = {
    ...initial,
    status: "completed",
    confirmedAt: 1,
    planInputs: scriptPlan(),
  };
  const request = { version: "1", inputs: scriptPlan("description") };
  const next = saveDefinition(root, request, "new");
  assert.deepEqual(next.report, initial.report);
  assert.equal(next.planInputs.length, 8);
  assert.equal(definition(next).inputs.length, 10);
  assert.throws(() => saveDefinition(next, request, "other"));
  for (const inputs of [
    [],
    request.inputs.slice(0, -1),
    [...scriptPlan(), ...scriptPlan()],
  ])
    assert.throws(() => saveDefinition(root, { ...request, inputs }, "other"));
});
