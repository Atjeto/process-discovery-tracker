"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { pathIds } = require("./map-path.js");

/* Start, Find, a choice (Create, or straight on), Enter, End. */
const nodes = [
  { id: "s", kind: "start" }, { id: "find", name: "Find the customer", kind: "task" }, { id: "g1", kind: "gateway" },
  { id: "create", name: "Create the customer", kind: "task" }, { id: "g2", kind: "gateway" },
  { id: "enter", name: "Enter the order", kind: "task" }, { id: "e", kind: "end" },
];
const flows = [["s", "find"], ["find", "g1"], ["g1", "create"], ["g1", "g2"], ["create", "g2"], ["g2", "enter"], ["enter", "e"]]
  .map(([from, to]) => ({ id: from + ">" + to, from, to }));
const lit = (trace) => [...pathIds(nodes, flows, trace)].sort();

test("a transaction that went straight on lights the straight line through both gateways", () => {
  assert.deepEqual(lit(["Find the customer", "Enter the order"]),
    ["e", "enter", "enter>e", "find", "find>g1", "g1", "g1>g2", "g2", "g2>enter", "s", "s>find"]);
});

test("one that took the other side lights that side and not the straight line", () => {
  const ids = pathIds(nodes, flows, ["Find  the customer", "Create the customer", "Enter the order"]);
  assert.ok(ids.has("create") && ids.has("g1>create") && ids.has("create>g2"));
  assert.ok(!ids.has("g1>g2"));
});

test("a step the map does not have is passed over, and no step lights nothing", () => {
  assert.ok(pathIds(nodes, flows, ["Find the customer", "Something else", "Enter the order"]).has("g1>g2"));
  assert.equal(pathIds(nodes, flows, ["Something else"]).size, 0);
});
