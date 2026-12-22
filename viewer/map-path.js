/*
 * map-path.js: the way one transaction went through the process map (the
 * Process page's *Transaction 2*, ADR-0031): the boxes of its steps, in
 * order, and the lines and gateways between them, so the rest of the map can
 * step back. Read from the drawing alone, a graph of nodes and flows.
 *
 * Pure: `nodes` is [{ id, name, kind }] (kind "start", "end", "task" or
 * "gateway"), `flows` is [{ id, from, to }], `trace` the names of the steps
 * the transaction did, in order.
 */

"use strict";

const _line = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim();

/* The ids on the way: a Set of node and flow ids. Between two steps the way
   is the shortest one through gateways only; where the map has none (a step
   done outside the drawing), nothing is lit between them. */
function pathIds(nodes, flows, trace) {
  const kinds = new Map(nodes.map((n) => [n.id, n.kind]));
  const out = new Map();
  for (const f of flows) {
    if (!out.has(f.from)) out.set(f.from, []);
    out.get(f.from).push(f);
  }
  const taskOf = new Map(nodes.filter((n) => n.kind === "task").map((n) => [_line(n.name), n.id]));
  const lit = new Set();
  // From `from` to the first node `done` accepts, through gateways only.
  const walk = (from, done) => {
    const came = new Map([[from, null]]);
    const queue = [from];
    while (queue.length) {
      const id = queue.shift();
      for (const f of out.get(id) || []) {
        if (done(f.to)) {
          lit.add(f.id);
          lit.add(f.to);
          for (let at = id; at != null && came.get(at); at = came.get(at).from) { lit.add(came.get(at).id); lit.add(at); }
          return true;
        }
        if (came.has(f.to) || kinds.get(f.to) !== "gateway") continue;
        came.set(f.to, f);
        queue.push(f.to);
      }
    }
    return false;
  };
  const ids = (trace || []).map((n) => taskOf.get(_line(n))).filter(Boolean);
  if (!ids.length) return lit;
  const start = nodes.find((n) => n.kind === "start");
  if (start && walk(start.id, (id) => id === ids[0])) lit.add(start.id);
  ids.forEach((id, i) => {
    lit.add(id);
    if (i < ids.length - 1) walk(id, (to) => to === ids[i + 1]);
  });
  walk(ids[ids.length - 1], (id) => kinds.get(id) === "end");
  return lit;
}

module.exports = { pathIds };
