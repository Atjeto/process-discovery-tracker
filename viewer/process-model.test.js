/* process-model.test.js: one process, its steps written once (contract C28).
   The golden is the pipeline's too (normalization/test/test_process_model.py). */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const PM = require("./process-model.js");
const golden = require(path.join(__dirname, "..", "shared", "process-steps-golden.json"));

const copy = (v) => JSON.parse(JSON.stringify(v));
const settle = (a) => { let n = 0; return PM.settle(a, { newId: () => "new-" + (++n), now: () => "NOW" }); };

for (const c of golden.cases) {
  test("golden: " + c.name, () => {
    const a = copy(c.before);
    assert.deepEqual(settle(a), c.result);
    assert.deepEqual(copy(a), c.after);
    settle(a);
    assert.deepEqual(copy(a), c.after, "settled once is settled");
  });
}

test("the times of a step, at any depth; without process steps the step alone", () => {
  const sub = { step_id: "s", process_step: "A" };
  const steps = [{ step_id: "a", process_step: "A" }, { step_id: "g", process_step: "G", sub_steps: [sub] }];
  assert.deepEqual(PM.timesOf(steps, steps[0]).map((s) => s.step_id), ["a", "s"]);
  assert.deepEqual(PM.timesOf(steps, { step_id: "x" }).map((s) => s.step_id), ["x"]);
  assert.deepEqual(PM.timesOf(steps, null), []);
});

test("This is a different step: one time under another name, its old step let go, stays apart; the others are untouched", () => {
  const RM = require("./runs-model.js");
  const a = { process_steps: [{ id: "A", name: "Save order", description: "Saves it.", system: "SAP" }],
    steps: ["c1", "c2", "c3"].map((c) => ({ step_id: "s" + c, case_id: c, process_step: "A", name: "Save order", process_label: "Save order",
      description: "Saves it.", system: "SAP", state: "auto_suggested", draft_key: "sap|va01|Button:save" })) };
  const one = RM.dropDraftIdentity(a.steps[1]);
  one.name = "Save the quote"; one.state = "edited";
  settle(a); settle(a);
  assert.deepEqual(a.steps.map((s) => s.name), ["Save order", "Save the quote", "Save order"]);
  assert.deepEqual(a.process_steps.map((e) => [e.name, e.system]), [["Save order", "SAP"], ["Save the quote", "SAP"]]);
  assert.equal(a.steps[0].process_step, "A");
  assert.notEqual(a.steps[1].process_step, "A");
});
