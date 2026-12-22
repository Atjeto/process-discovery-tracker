"use strict";

/*
 * process-map-levels.js: the process map as a directly-follows graph
 * (DFG) of the runs' steps: which step follows which, how often, and the
 * conditions and links the analyst set. The Process page's map is drawn by
 * the pipeline from the same rule (flow-links-golden.json pins the two).
 *
 * A node is a step (mapNodeLabel: the value-free name every run shares), and
 * an edge joins two consecutive steps of one run. One trace per RUN gives the
 * edges their frequency: four runs of the same work read "this path 4 of 4
 * times" rather than one line per run. Consecutive steps with the same node
 * collapse into one visit.
 *
 * Contract C17 (step flow): the process starts at the START node and ends at
 * the END node, and the analyst's conditions (step.only_when) and links
 * (step.links) add edges and labels, by the rule shared/flow-links-golden.json
 * pins for this map and for the pipeline's step BPMN.
 *
 * Pure (no DOM), so it is unit-testable. The output: { edges, start_activities, end_activities,
 * start_edges, end_edges }.
 */

// C22: a run's steps go in its process order (time order, a step the analyst
// placed elsewhere after the step it comes after).
const StepOrder = require("./step-order.js");

// A separator that cannot appear in a step name. Built from a char code so no
// literal control byte sits in the source.
const SEP = String.fromCharCode(1);

// The map's two event nodes (C17): their ids start with SEP, so no step name
// can take them.
const START = SEP + "start";
const END = SEP + "end";
// The label of the path around a conditional step (C17 rule 2).
const OTHERWISE = "otherwise";

// Value-free step label so repeated work across cases collapses to ONE node
// instead of one-per-instance (every case's order #, customer id, SKU, qty
// makes the raw name unique). The rewrite RULES are the SINGLE SOURCE in
// shared/process-label-patterns.json, loaded here AND by Python
// (step_suggest.process_label) so the live map and the stats collapse
// identically, with no two hand-synced regexes to drift. The JSON ships to
// resources/shared/ (build-package.js); `__dirname/../shared` resolves in dev
// and in the package, same as recognition.js.
const _labelPath = require("node:path").join(__dirname, "..", "shared", "process-label-patterns.json");
const _LABEL_RULES = require(_labelPath).rules.map(
  (r) => ({ re: new RegExp(r.pattern), replacement: r.replacement }));
// G-4 pre_rules: artifact scrubbers ('(split N)' stacks), applied first,
// always, globally -- mirrors step_suggest.process_label (Python).
const _LABEL_PRE_RULES = (require(_labelPath).pre_rules || []).map(
  (r) => ({ re: new RegExp(r.pattern, "g"), replacement: r.replacement }));
function processLabel(name) {
  let s = (name || "").trim();
  if (!s) return s;
  for (const rule of _LABEL_PRE_RULES) s = s.replace(rule.re, rule.replacement).trim();
  if (!s) return (name || "").trim();
  // First rule that CHANGES the name wins (enter-in rewrite, else value-tail strip).
  for (const rule of _LABEL_RULES) {
    const out = s.replace(rule.re, rule.replacement);
    if (out !== s) return out.trim();
  }
  return s;
}

function _stepStart(st) {
  const t = (st && st.time_range && st.time_range.start) || null;
  const n = t ? new Date(t).getTime() : 0;
  return Number.isFinite(n) ? n : 0;
}
function _stepEnd(st) {
  const t = (st && st.time_range && st.time_range.end) || null;
  const n = t ? new Date(t).getTime() : 0;
  return Number.isFinite(n) ? n : 0;
}

/* Value-free SCREEN type (ADR-0024 + ADR-0013 invariant). A window title
 * routinely embeds the case value ("Salesforce - Order #10900", "Outlook -
 * Order #10852 confirmation"); grouping on the raw title makes the SAME
 * logical screen a DISTINCT screen per case. Strip the embedded record values
 * (conservatively, in the same spirit as processLabel) so the one
 * "Salesforce - Order" screen is one screen across every case while
 * genuinely-different screens ("Account lookup" vs "Credit check") stay apart.
 * Short codes like "va01" survive (the digit-run threshold is 3+). */
// The value-free screen/window strip rules are the SINGLE SOURCE in
// shared/screen-label-patterns.json, loaded here AND by Python (step_suggest's
// window-title-derived step prefix) so the viewer's screen label and the step-
// name prefix strip identically, with no two hand-synced regexes to drift (same
// pattern as process-label-patterns.json). Applied IN ORDER, each a global replace.
const _screenPath = require("node:path").join(__dirname, "..", "shared", "screen-label-patterns.json");
const _SCREEN_RULES = require(_screenPath).rules.map(
  (r) => ({ re: new RegExp(r.pattern, "g"), replacement: r.replacement }));
function screenType(name) {
  let s = (name == null ? "" : String(name)).trim();
  if (!s) return s;
  for (const rule of _SCREEN_RULES) s = s.replace(rule.re, rule.replacement);
  // Trim separators left dangling at either end ("Order #" -> "Order").
  s = s.replace(/[\s#:\-–—|]+$/, "").replace(/^[\s#:\-–—|]+/, "").trim();
  return s || String(name).trim();   // never blank a screen that was all-value
}

/* The same rules without the fallback (step_suggest._value_free): "" when
   nothing but values remains, so a caller moves on to its next choice. */
function valueFree(text) {
  let s = (text == null ? "" : String(text)).trim();
  for (const rule of _SCREEN_RULES) s = s.replace(rule.re, rule.replacement);
  return s.replace(/[\s#:\-\u2013\u2014|]+$/, "").replace(/^[\s#:\-\u2013\u2014|]+/, "").trim();
}

// Most frequent non-empty string, ties broken by first appearance -- the JS
// twin of step_suggest._most_common (keep them in sync).
function _mostCommon(values) {
  const counts = new Map();
  const order = [];
  for (let v of values) {
    v = (v == null ? "" : String(v)).trim();
    if (!v) continue;
    if (!counts.has(v)) { counts.set(v, 0); order.push(v); }
    counts.set(v, counts.get(v) + 1);
  }
  if (!counts.size) return "";
  let best = order[0];
  for (const v of order) if (counts.get(v) > counts.get(best)) best = v;
  return best;
}

/* The view-time FALLBACK twin of step_suggest.step_grain_keys (Python). Used
 * only when a step lacks persisted `grain_keys` (a session analyzed before the
 * field existed, or a hand-authored step): resolve element/screen/app from the
 * step's interaction events. `interactionsById` maps event_id -> interaction.
 * Mirrors the Python rules so the viewer agrees with the stamped keys. */
function resolveStepGrainKeys(step, interactionsById) {
  const ids = ((step && step.evidence && step.evidence.interaction_event_ids) || []);
  const datas = ids
    .map((id) => interactionsById && interactionsById[id])
    .filter(Boolean)
    .map((ev) => ev.data || {});
  const eid = (d) => (d.automation_id || d.name || "");
  const typed = datas.filter((d) => d.kind === "value_changed" || d.kind === "text_changed").map(eid);
  const element = _mostCommon(typed) || _mostCommon(datas.map(eid)) || "(element)";
  const screen = _mostCommon(datas.map((d) => d.screen_id || ""))
    || _mostCommon(datas.map((d) => d.window_title || "")) || "(screen)";
  const procs = [];
  for (const d of datas) {
    let p = (d.process_name || "").trim();
    if (p.toLowerCase().endsWith(".exe")) p = p.slice(0, -4);
    if (p) procs.push(p);
  }
  const app = _mostCommon(procs) || "(app)";
  return { element, screen, app };
}

/* The map node of a step. A drafted step (it carries a draft_key) is its own
 * name, whatever its state: a drafted name is free of case values by
 * construction (contract C1), and a rename is the name the analyst chose for
 * every step with that key (C4). This is the pipeline's process_label rule
 * since 43d307b (step_suggest._step_process_label), so the map, the stats and
 * the PDD group the same steps. Any other step (added by hand, merged, split,
 * or from an older analysis) groups by its process_label: the one the
 * pipeline stamped, else the shared value rules applied to its name.
 * Contract C19: a drafted sub-step (it carries an action_key) counts like a
 * drafted step: its name is drafted free of values too, so it is its node. */
function mapNodeLabel(step) {
  const name = (step && typeof step.name === "string") ? step.name.trim() : "";
  if (step && (step.draft_key || step.action_key) && name) return name;
  return (step && step.process_label) || processLabel(name) || "(unnamed step)";
}

/* An analyst's text as one line, whitespace collapsed ("" for a non-string):
   the pipeline's step_flow._line. */
function _line(v) { return typeof v === "string" ? v.replace(/\s+/g, " ").trim() : ""; }

/* A step's links (C17): [{ to, when, always }] with `to` a step_id or "end";
   an entry without a target is left out. */
function stepLinks(step) {
  return (Array.isArray(step && step.links) ? step.links : [])
    .filter((l) => l && typeof l.to === "string" && l.to.trim());
}

/* Where the process always goes after the step in place of the next one (C31,
   the pipeline's step_flow.always_to): a step_id or "end"; "" when it goes on
   to the next step. */
function alwaysTo(step) {
  const l = stepLinks(step).find((x) => x.always === true && x.to.trim() !== step.step_id);
  return l ? l.to.trim() : "";
}

/* An ISO time in ms, NaN when it cannot be read. A time without a zone is
   read as UTC, as the pipeline's parser reads it (_dt.parse_ts; the rule of
   run-differences.js isoMs, which requires this module). */
function _isoMs(iso) {
  if (typeof iso !== "string" || !iso.trim()) return NaN;
  const s = iso.trim();
  const zoned = /T.*([zZ]|[+-]\d{2}:?\d{2})$/.test(s) || !s.includes("T");
  const t = Date.parse(zoned ? s : s + "Z");
  return Number.isFinite(t) ? t : NaN;
}

/* Where the stretches left out of the analysis fall among a run's steps (in
   the map's order): for each stretch ({ startMs }), how many steps start
   before it starts; a step without a time is after every stretch. Sorted,
   each position once. The placement rule of the differences
   (run-differences.js) and of the pipeline (step_flow.cut_positions).
   `at` (C22, step-order.js placeMoments): the moment each step counts at, a
   placed step at the step its place hangs from; without it, each step's own
   start. */
function cutPositions(steps, stretches, at) {
  const starts = (steps || []).map((st) => (at && at.has(st) ? at.get(st) : _isoMs(st && st.time_range && st.time_range.start)));
  const cut = new Set();
  for (const s of Array.isArray(stretches) ? stretches : []) {
    if (!s || !Number.isFinite(s.startMs)) continue;
    cut.add(starts.filter((t) => !Number.isNaN(t) && t < s.startMs).length);
  }
  return [...cut].sort((a, b) => a - b);
}

/**
 * The process map of a session: one trace per run, plus the step flow the
 * analyst set (contract C17).
 *
 * @param {Array<Array>} runs  one array of steps per run (a run's steps, in any
 *   order; hidden steps are left out here too). Steps outside every run are
 *   not passed: the map shows the runs.
 * @param {Object} [opts]  opts.leftOut: each run's stretches left out of the
 *   analysis ([{ startMs, endMs }], run-differences.js leftOutStretches), in
 *   the order of `runs`. A stretch cuts its run's trace (lane FX1, the rule
 *   shared/flow-links-golden.json pins with the pipeline's step_flow): no edge
 *   crosses it, not from the step before it to the step after it, not from
 *   START into the first step after a stretch that opens the run, not from
 *   the last step before a stretch that closes it into END; a step next to a
 *   cut has no previous step (or no step after it) on that side.
 * @returns {{edges: Array, start_activities: Object, end_activities: Object,
 *   start_edges: Array, end_edges: Array}}
 *   edges join two steps; start_edges leave the START node ({ target }) and
 *   end_edges enter the END node ({ source }; an edge from START to END is a
 *   start edge). Every edge carries `frequency` (how many times a run took
 *   the path), `total_ms` (the time that flowed along it, summed over those
 *   times), `observed` (the steps of a run follow it) and `label` (the
 *   analyst's condition text on it, "otherwise" on the path around a
 *   conditional step, several joined with " or " in step order; null when
 *   none).
 */
function buildAnnotationDfg(runs, opts) {
  const leftOut = (opts && Array.isArray(opts.leftOut)) ? opts.leftOut : [];
  // (from, to) -> the edge's record; `order` keeps the first-seen order.
  const byFrom = new Map();
  const order = [];
  const edge = (from, to) => {
    let m = byFrom.get(from);
    if (!m) { m = new Map(); byFrom.set(from, m); }
    let rec = m.get(to);
    if (!rec) {
      rec = { from, to, freq: 0, ms: 0, observed: false, labels: [] };
      m.set(to, rec);
      order.push(rec);
    }
    return rec;
  };
  const addLabel = (rec, text) => {
    const t = _line(text);
    if (t && !rec.labels.includes(t)) rec.labels.push(t);
  };
  const startAct = {};
  const endAct = {};

  // Each run's visible steps in order, cut where a stretch was left out, as
  // parts of visits: consecutive steps with the same node are one visit,
  // which keeps its ENTRY time so the edges can accumulate transition time
  // (§B2). A part opens at START only when no stretch comes before the run's
  // first step, and closes at END only when none comes after its last.
  const toVisits = (steps) => {
    const visits = [];
    for (const st of steps) {
      const node = mapNodeLabel(st);
      const last = visits[visits.length - 1];
      if (last && last.node === node) last.steps.push(st);
      else visits.push({ node, entry: _stepStart(st), steps: [st] });
    }
    return visits;
  };
  const runParts = [];
  (runs || []).forEach((run, r) => {
    // C22: in the run's process order (step-order.js), which is time order
    // until the analyst places a step after another.
    const steps = StepOrder.processOrder((Array.isArray(run) ? run : []).filter((st) => st && st.state !== "hidden"));
    if (!steps.length) return;
    const n = steps.length;
    const cuts = cutPositions(steps, leftOut[r], StepOrder.placeMoments(steps));
    const bounds = [0, ...cuts.filter((c) => c > 0 && c < n), n];
    const parts = [];
    for (let k = 0; k < bounds.length - 1; k++) {
      parts.push({ visits: toVisits(steps.slice(bounds[k], bounds[k + 1])),
        start: k === 0 && !cuts.includes(0), end: k === bounds.length - 2 && !cuts.includes(n) });
    }
    // The run's starts on the timeline: whether one visit follows another
    // there (a step placed elsewhere does not).
    parts.starts = steps.map(_stepStart).filter((t) => t > 0);
    runParts.push(parts);
  });

  // Every visible step's node, and where a visit goes in place of the next
  // one (alwaysTo), as a node; null when it goes on.
  const nodeOf = new Map();
  for (const parts of runParts) for (const part of parts) for (const v of part.visits) for (const st of v.steps) {
    if (typeof st.step_id === "string" && st.step_id && !nodeOf.has(st.step_id)) nodeOf.set(st.step_id, v.node);
  }
  const goesTo = (v) => {
    for (const st of v.steps) {
      const to = alwaysTo(st), target = to === "end" ? END : to ? nodeOf.get(to) : null;
      if (target && target !== v.node) return target;
    }
    return null;
  };
  // The edges to a next step that a link took the place of: [from, to, draw].
  const unused = [];

  // C17 rule 1, the observed edges: consecutive visits of each part, start
  // to the first and the last to end where the part holds them.
  for (const parts of runParts) {
    for (const part of parts) {
      const visits = part.visits;
      const first = visits[0].node, last = visits[visits.length - 1].node;
      if (part.start) {
        startAct[first] = (startAct[first] || 0) + 1;
        const s = edge(START, first);
        s.observed = true;
        s.freq += 1;
      }
      for (let i = 0; i < visits.length - 1; i++) {
        const elsewhere = goesTo(visits[i]);
        if (elsewhere && elsewhere !== visits[i + 1].node) {
          const from = visits[i].node, to = visits[i + 1].node;
          unused.push([from, to, () => { const e = edge(from, to); e.observed = true; e.freq += 1; }]);
          continue;
        }
        const cur = edge(visits[i].node, visits[i + 1].node);
        cur.observed = true;
        cur.freq += 1;
        // §B2 time-weighted edges: the time that flows along A->B is
        // entering A -> entering B (A's dwell, trailing gap included), so
        // a thick edge reads "this hand-off carried the time". Summed over
        // every traversal; a missing timestamp contributes 0, never a guess.
        // C22: when B does not follow A on the timeline (one of them was
        // placed elsewhere in the process), it is A's own time.
        const a = visits[i].entry;
        const b = visits[i + 1].entry;
        const tail = visits[i].steps[visits[i].steps.length - 1];
        const lastStart = _stepStart(tail);
        const follows = b >= lastStart && !parts.starts.some((t) => t > lastStart && t < b);
        if (a && b && follows) {
          if (b > a) cur.ms += (b - a);
        } else if (a && b) {
          const end = _stepEnd(tail);
          if (end > a) cur.ms += (end - a);
        }
      }
      if (part.end) {
        endAct[last] = (endAct[last] || 0) + 1;
        const draw = () => { const e = edge(last, END); e.observed = true; e.freq += 1; };
        const elsewhere = goesTo(visits[visits.length - 1]);
        if (elsewhere && elsewhere !== END) unused.push([last, END, draw]); else draw();
      }
    }
  }

  // C17 rule 2: a step's condition makes its node conditional in every run
  // where the node appears (the conditions in step order, each once). A
  // link's target is the node of a visible step of any run (the pipeline's
  // step_flow.flow_edges); a hidden or unknown step draws nothing.
  const conditions = new Map();
  for (const parts of runParts) {
    for (const part of parts) {
      for (const v of part.visits) {
        for (const st of v.steps) {
          const c = _line(st.only_when);
          if (!c) continue;
          const list = conditions.get(v.node) || [];
          if (!list.includes(c)) list.push(c);
          conditions.set(v.node, list);
        }
      }
    }
  }

  const conds = (node) => conditions.get(node) || [];
  const shares = (a, b) => conds(a).some((c) => conds(b).includes(c));
  const saysOtherwise = new Set();
  for (const parts of runParts) for (const part of parts) for (const v of part.visits) for (const st of v.steps) {
    for (const l of stepLinks(st)) {
      const id = l.to.trim();
      if (l.always !== true && _line(l.when).toLowerCase() === OTHERWISE && (id === "end" || (nodeOf.get(id) || v.node) !== v.node)) saysOtherwise.add(v.node);
    }
  }
  // Rule 2: the edge from `prev` into the place `j` of a part (its nodes,
  // START and END among them). A step with a condition carries it there, and a
  // path around it and the steps after it under the same condition reads
  // "otherwise", by the same rule where it comes to another condition.
  const enter = (nodes, prev, j, label) => {
    for (let at = j, text = label; ; text = OTHERWISE) {
      const node = nodes[at];
      if (text === OTHERWISE && saysOtherwise.has(prev)) return;
      if (!conds(node).length || shares(prev, node)) { addLabel(edge(prev, node), text); return; }
      for (const c of conds(node)) addLabel(edge(prev, node), c);
      for (at += 1; at < nodes.length && shares(node, nodes[at]);) at += 1;
      if (at === nodes.length || nodes[at] === prev) return;
    }
  };

  // The declarations, walked in step order so the labels of one edge join
  // in step order (rule 4).
  for (const parts of runParts) {
    for (const part of parts) {
      const nodes = (part.start ? [START] : []).concat(part.visits.map((v) => v.node), part.end ? [END] : []);
      const first = part.start ? 1 : 0;
      part.visits.forEach((v, i) => {
        // From the step before (next to a cut there is none), when the process
        // goes on from there.
        if (first + i > 0 && !(i > 0 && goesTo(part.visits[i - 1]))) enter(nodes, nodes[first + i - 1], first + i);
        // Rule 3: a link goes from the step to its target, or to the end; one
        // that always holds comes there by rule 2.
        for (const st of v.steps) {
          const always = alwaysTo(st);
          for (const l of stepLinks(st)) {
            const id = l.to.trim();
            if (id === st.step_id || id === always) continue;   // a link never points at its own step
            const to = id === "end" ? END : nodeOf.get(id);
            if (to) addLabel(edge(v.node, to), l.always === true ? "" : l.when);
          }
        }
        const target = goesTo(v);
        if (target) {
          const at = nodes.indexOf(target);
          if (at >= 0) enter(nodes, v.node, at); else edge(v.node, target);
        }
      });
    }
  }
  // Every step stays on the map: an edge left out comes back where nothing
  // else leads to its step.
  for (const [, to, draw] of unused) {
    const reached = new Set(runParts.flatMap((parts) => parts.map((p) => (p.start ? START : p.visits[0].node))));
    for (const at of reached) for (const rec of order) if (rec.from === at) reached.add(rec.to);
    if (!reached.has(to)) draw();
  }

  const edges = [], startEdges = [], endEdges = [];
  for (const r of order) {
    // `total_ms` is beside the traversal count: the time between the two steps.
    const out = { frequency: r.freq, total_ms: Math.round(r.ms), observed: r.observed,
      label: r.labels.length ? r.labels.join(" or ") : null };
    if (r.from === START) startEdges.push(Object.assign({ target: r.to }, out));
    else if (r.to === END) endEdges.push(Object.assign({ source: r.from }, out));
    else edges.push(Object.assign({ source: r.from, target: r.to }, out));
  }
  return { edges, start_activities: startAct, end_activities: endAct, start_edges: startEdges, end_edges: endEdges };
}

/* Every edge of a map as { from, to, label, observed, frequency, total_ms },
   the start edges first and the end edges last (from START, to END): the
   list the map draws and the flow-links golden pins. */
function flowEdges(dfg) {
  const d = dfg || {};
  const pick = (e) => ({ label: e.label == null ? null : e.label, observed: !!e.observed,
    frequency: e.frequency || 0, total_ms: e.total_ms || 0 });
  return [
    ...(d.start_edges || []).map((e) => Object.assign({ from: START, to: e.target }, pick(e))),
    ...(d.edges || []).map((e) => Object.assign({ from: e.source, to: e.target }, pick(e))),
    ...(d.end_edges || []).map((e) => Object.assign({ from: e.source, to: END }, pick(e))),
  ];
}

module.exports = {
  buildAnnotationDfg, flowEdges, stepLinks, alwaysTo, mapNodeLabel, processLabel, cutPositions,
  START, END, OTHERWISE,
  // Used by the Process page (steps-view.js): the value-free screen label and
  // the view-time fallback for a step's screen / app keys.
  screenType, resolveStepGrainKeys, valueFree,
};
