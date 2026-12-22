"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createMapDraw, projectText } = require("./map-draw.js");

const project = (name) => ({ sessionFolder: "p", annotations: { steps: [{ name }], ignored: 1 }, stats: { case_stats: [1], meta: { app_names: { a: "A" } } } });

test("the drawing is made from the steps, the transactions and the names, and nothing else", () => {
  const d = JSON.parse(projectText(project("One")));
  assert.deepEqual(d.annotations, { steps: [{ name: "One" }] });
  assert.deepEqual([d.case_stats, d.app_names, d.manifest], [[1], { a: "A" }, {}]);
});

test("one drawing at a time, only the newest request waits, and the same steps are drawn once", async () => {
  const calls = [];
  const gates = [];
  const m = createMapDraw((p) => new Promise((go) => { calls.push(JSON.parse(p.project).annotations.steps[0].name); gates.push(go); }));
  const a = m.request(project("A")), b = m.request(project("B")), c = m.request(project("C"));
  assert.equal((await b).current, false, "a request a newer one replaced is not drawn");
  gates[0]({ ok: true, xml: "a" });
  assert.equal((await a).current, false, "a newer one waits");
  await new Promise((r) => setImmediate(r));
  gates[1]({ ok: true, xml: "c" });
  assert.deepEqual(await c, { current: true, ok: true, xml: "c", error: "" });
  assert.equal((await m.request(project("C"))).xml, "c");
  assert.deepEqual(calls, ["A", "C"]);
});

test("a drawing that failed says why and is tried again", async () => {
  let n = 0;
  const m = createMapDraw(async () => { n++; if (n === 1) throw new Error("no Python"); return { ok: true, xml: "x" }; });
  assert.deepEqual(await m.request(project("A")), { current: true, ok: false, xml: "", error: "no Python" });
  assert.equal((await m.request(project("A"))).xml, "x");
});
