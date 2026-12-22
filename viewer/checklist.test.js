"use strict";
/*
 * The checklist (checklist.js), and what the Document page draws from it
 * beside the page (views/document-view.js sideHtml): the next act with its
 * one button, the contents with what is still to do, and the project's card
 * (views/project-card.js). All of it from the session data alone. The words
 * are the owner's (AD-29): transaction for a run, project for what is opened.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathState, documentStatus, nextAct, DOC_FIELDS } = require("./checklist.js");
const { sideHtml } = require("./views/document-view.js");
const { summaryHtml } = require("./views/project-card.js");
const { smeHtml } = require("./views/document-beside.js");
const SmeGives = require("./sme-gives.js");

/* Lookups that call every step pictured and in a system (the unit tests have
   no project folder and no recording). */
const ALL_THERE = { shotCount: () => 1, systemOf: () => "SAP", isNarration: () => false };

/* The project's card. */
const cardOf = (sess) => summaryHtml(sess, sess.stats ? pathState(sess) : null);

/* A page's blocks, as the PDD's writer gives them: every section, the steps
   of the first transaction under 3.2. */
function blocksOf(sess) {
  const h = (level, text, step) => ({ t: "h", level, text, step }), f = (key) => ({ t: "field", key, text: "" });
  return [{ t: "title", text: "" }, h(1, "1. Document control"), h(1, "2. Purpose and scope"),
    h(2, "2.1 Purpose"), f("purpose"), h(2, "2.2 Scope"), f("scope"), h(2, "2.3 Trigger"), f("trigger"), h(2, "2.4 Result"), f("result"),
    h(2, "2.5 Key contacts"), f("contacts"), h(1, "3. As-Is process"), h(2, "3.1 As-Is process map"), h(2, "3.2 Process steps"),
    ...sess.annotations.steps.map((s) => h(3, "Step: " + s.name, s.step_id)),
    h(1, "4. Variations, rules and exceptions"), h(2, "4.1 Differences between transactions"), h(2, "4.2 Business rules"), f("business_rules"),
    h(2, "4.3 Exceptions"), f("exceptions"), h(1, "6. Volume and effort"), f("effort"), h(1, "7. Improvement and automation scope"), f("improvement")];
}
const sideOf = (sess, lookups) => sideHtml(sess, blocksOf(sess), lookups || ALL_THERE);

/* The contents as read: [text, its mark or "", the items under it]. */
function contentsOf(html) {
  const out = [];
  for (const m of html.matchAll(/<li class="doc-(c\d|todo)">(.*?)<\/li>/g)) {
    const words = m[2].replace(/<[^>]*>/g, "|").split("|").map((x) => x.trim()).filter(Boolean);
    if (m[1] === "todo") out[out.length - 1][2].push(words[0]); else out.push([words[0], words[1] || "", []]);
  }
  return out;
}
const marked = (html) => contentsOf(html).filter((c) => c[1] || c[2].length);
const nextOf = (html) => ({ next: (/id="ov-next" data-next="(\w+)"/.exec(html) || [])[1],
  say: (/<p class="ov-next-say">([^<]*)<\/p>/.exec(html) || [])[1], button: (/id="btn-ov-next"[^>]*>([^<]*)<\/button>/.exec(html) || [])[1] });

const t = (min) => new Date(Date.UTC(2026, 4, 17, 9, min)).toISOString();

function step(id, caseId, min, state) {
  return {
    step_id: id, case_id: caseId, state: state || "auto_suggested", name: "Step " + id,
    draft_key: "app|screen|Button:" + id,
    time_range: { start: t(min), end: t(min + 1) },
  };
}

/* Three runs of drafted steps: run 1 (2 steps), run 2 (2), run 3 (1). */
function session(over) {
  const s = {
    sessionFolder: null,
    analysis: { case_quality: { mode: "markers", case_count: 3, coverage: 1, tier2_unlocked: true },
      facts: { idle_ms: 1000 }, findings: [] },
    stats: {
      meta: { worker_id: "w1", normalization_run_at: "2026-05-17T10:00:00Z" },
      case_stats: [
        { case_id: "c1", start_ts: t(0), end_ts: t(10) },
        { case_id: "c2", start_ts: t(20), end_ts: t(30) },
        { case_id: "c3", start_ts: t(40), end_ts: t(50) },
      ],
    },
    annotations: {
      steps: [step("a", "c1", 1), step("b", "c1", 3), step("c", "c2", 21), step("d", "c2", 23), step("e", "c3", 41)],
    },
    manifest: { engagement_id: "eng-1", engagement_name: "Order intake" },
    events: [{ type: "activity", timestamp: t(0) }, { type: "activity", timestamp: t(50) }],
  };
  return Object.assign(s, over || {});
}

/* C28: every step checked, whichever transaction did it. */
function checkAll(sess) {
  for (const s of sess.annotations.steps) s.state = "confirmed";
}

/* AD-28: the other runs are reviewed by opening them in Process. */
function openRuns(sess, ...caseIds) {
  sess.annotations.opened_runs = (sess.annotations.opened_runs || []).concat(caseIds);
}

const FULL_DOC = { title: "Order intake", purpose: "Why", scope: "What", trigger: "An order e-mail",
  result: "A sales order", contacts: "Who", business_rules: "Rules", exceptions: "Exceptions",
  effort: "About 40 a day, 3 minutes each", improvement: "Automate the lookup", notes: "" };

/* ---- pathState: each stage's completion condition -------------------------- */

test("no runs marked: the next act is marking runs", () => {
  const sess = session({ stats: { meta: {}, case_stats: [] } });
  for (const s of sess.annotations.steps) s.case_id = null;
  const st = pathState(sess);
  assert.equal(st.done.runs, false);
  assert.equal(st.next, "runs");
});

test("runs marked, pattern run not confirmed: the next act is the pattern run (run 1 by default)", () => {
  const st = pathState(session());
  assert.equal(st.done.runs, true);
  assert.equal(st.done.pattern, false);
  assert.equal(st.next, "pattern");
  assert.equal(st.pattern.caseId, "c1");
});

test("Check the steps is done when every step the PDD prints was checked, in whichever transaction", () => {
  const sess = session({});
  for (const s of sess.annotations.steps) if (s.case_id === "c1") s.state = "confirmed";
  let st = pathState(sess);
  assert.equal(st.done.pattern, false, "transactions 2 and 3 did other steps, not checked yet");
  assert.deepEqual(st.unchecked.map((s) => s.step_id), ["c", "d", "e"]);
  // One step, two times: checking either is checking the step (C28).
  const by = Object.fromEntries(sess.annotations.steps.map((s) => [s.step_id, s]));
  by.a.process_step = by.c.process_step = "P1";
  by.b.process_step = "P2"; by.d.process_step = "P3"; by.e.process_step = "P4";
  assert.deepEqual(pathState(sess).unchecked.map((s) => s.step_id), ["d", "e"]);
  by.d.state = "edited"; by.e.state = "manually_authored";
  st = pathState(sess);
  assert.equal(st.done.pattern, true);
  assert.equal(st.next, "review");
  assert.equal(st.nextOther.caseId, "c2", "the first other run not opened yet");
});

test("AD-28: the other runs are reviewed once each has been opened; checking their steps is not enough", () => {
  const sess = session({});
  checkAll(sess);
  assert.equal(pathState(sess).nextOther.caseId, "c2", "a run that was never opened is not reviewed");
  openRuns(sess, "c2");
  assert.equal(pathState(sess).nextOther.caseId, "c3");
  assert.equal(pathState(sess).done.review, false);
  openRuns(sess, "c3");
  const st = pathState(sess);
  assert.equal(st.done.review, true);
  assert.equal(st.nextOther, null);
  assert.equal(st.next, "document");
});

test("the line says how many other runs differ from the first", () => {
  const sess = session({});
  checkAll(sess);
  const st = pathState(sess);
  assert.equal(st.differing, 2, "runs 2 and 3 have other steps than run 1");
  assert.deepEqual(nextOf(sideOf(sess)), { next: "review", say: "2 transactions differ from transaction 1.", button: "Review transaction 2 in Process" });
});

test("lane FX1: Review points at a transaction that differs, and the sentence is about the one it opens", () => {
  const sess = session({});
  // Transaction 2 does what the reference transaction does; transaction 3 differs.
  const keyOf = { c: "a", d: "b" };
  for (const s of sess.annotations.steps) if (keyOf[s.step_id]) s.draft_key = "app|screen|Button:" + keyOf[s.step_id];
  checkAll(sess);
  let st = pathState(sess);
  assert.equal(st.differing, 1);
  assert.equal(st.nextOther.caseId, "c3", "the transaction that differs, before the one that does not");
  assert.equal(st.nextDiffers, true);
  assert.deepEqual(nextOf(sideOf(sess)), { next: "review", say: "1 transaction differs from transaction 1.", button: "Review transaction 3 in Process" });
  openRuns(sess, "c3");
  st = pathState(sess);
  // Transaction 2 does not differ: nothing is owed for it, so the review is
  // done although it was never opened.
  assert.equal(st.nextOther.caseId, "c2");
  assert.equal(st.nextDiffers, false);
  assert.equal(st.done.review, true, "a transaction that does not differ need not be opened");
  assert.equal(st.next, "document");
  const html = sideOf(sess);
  assert.equal(nextOf(html).button, "Write the title");
  assert.ok(!html.includes("to review"));
});

test("the review is owed only for a transaction that differs: one that differs and is not opened keeps it open", () => {
  const sess = session({});
  checkAll(sess);
  // c2 and c3 differ (other draft keys than c1's): opening c2 alone is not enough.
  openRuns(sess, "c2");
  let st = pathState(sess);
  assert.equal(st.done.review, false);
  assert.equal(st.next, "review");
  assert.equal(st.nextOther.caseId, "c3");
  // c3 made to do what the reference transaction does: nothing left to review.
  sess.annotations.steps = sess.annotations.steps.filter((s) => s.case_id !== "c3")
    .concat([step("e1", "c3", 41), step("e2", "c3", 43)]);
  sess.annotations.steps.find((s) => s.step_id === "e1").draft_key = "app|screen|Button:a";
  sess.annotations.steps.find((s) => s.step_id === "e2").draft_key = "app|screen|Button:b";
  st = pathState(sess);
  assert.equal(st.differing, 1, "only c2 differs now");
  assert.equal(st.done.review, true);
});

test("lane FX1: a step that happens only under a condition and was not done is no difference for the Checklist", () => {
  const sess = session({});
  const keyOf = { c: "a" };
  for (const s of sess.annotations.steps) if (keyOf[s.step_id]) s.draft_key = "app|screen|Button:" + keyOf[s.step_id];
  sess.annotations.steps = sess.annotations.steps.filter((s) => s.step_id !== "d" && s.case_id !== "c3");
  sess.stats.case_stats = sess.stats.case_stats.slice(0, 2);
  sess.annotations.steps.find((s) => s.step_id === "b").only_when = "the customer asks";
  checkAll(sess);
  const st = pathState(sess);
  assert.equal(st.differing, 0, "transaction 2 did not do b, which happens only when the customer asks");
  assert.equal(st.done.review, true, "no transaction differs: nothing to review");
  assert.ok(!cardOf(sess).includes("Review transaction 2"));
});

test("a stored first run (pattern_run) still gives the order: run 1 is then one of the other runs", () => {
  const sess = session({});
  checkAll(sess);
  sess.annotations.pattern_run = { case_id: "c2", confirmed_at: null };
  openRuns(sess, "c2");
  const st = pathState(sess);
  assert.equal(st.done.pattern, true);
  assert.equal(st.nextOther.caseId, "c1", "opening the first run itself counts for nothing");
});

test("the document stage is done when every field that fills a PDD placeholder is written, trigger, result, effort and improvement included", () => {
  const sess = session({});
  checkAll(sess);
  openRuns(sess, "c2", "c3");
  sess.annotations.document = Object.assign({}, FULL_DOC, { exceptions: "   " });
  assert.equal(pathState(sess).next, "document", "a blank field is not written");
  for (const key of ["trigger", "result", "effort", "improvement"]) {
    sess.annotations.document = Object.assign({}, FULL_DOC, { [key]: "" });
    assert.equal(pathState(sess).next, "document", key + " is counted");
  }
  sess.annotations.document = Object.assign({}, FULL_DOC);
  const st = pathState(sess);
  assert.equal(st.done.document, true, "notes are optional");
  assert.equal(st.next, "handoff", "AD-28: the As-Is map is not a stage");
  assert.equal(st.ready, true);
  assert.equal(st.done.handoff, false, "no version handed off yet");
});

test("AD-28: the acts are the transactions, the steps, the other transactions, the document and the hand-off; an edited As-Is copy changes no act", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pdt-ov-path-"));
  try {
    const sess = session({ sessionFolder: dir });
    checkAll(sess);
    openRuns(sess, "c2", "c3");
    sess.annotations.document = Object.assign({}, FULL_DOC);
    const before = pathState(sess);
    fs.mkdirSync(path.join(dir, "derived_maps"));
    fs.writeFileSync(path.join(dir, "derived_maps", "rm_1.bpmn"), "<definitions/>");
    sess.annotations.reference_maps = [{ map_id: "rm_1", file: "derived_maps/rm_1.bpmn", pdd_role: "as_is" }];
    const after = pathState(sess);
    // Lane FX2: the As-Is item is listed only while the copy is older than
    // the steps; a copy made from the steps as they are is nothing to do.
    assert.deepEqual(Object.keys(after.done), ["runs", "pattern", "review", "document", "asis", "handoff"]);
    assert.equal(after.done.asis, true);
    assert.deepEqual([before.next, after.next], ["handoff", "handoff"]);
    const html = cardOf(session({ sessionFolder: null, annotations: { steps: [] } }));
    assert.ok(!html.includes('data-stage="map"') && !html.includes("As-Is map"), "no As-Is stage on the line");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("each stage is shown done on its own, whatever the order it was done in", () => {
  const sess = session({ stats: { meta: {}, case_stats: [] } });
  for (const s of sess.annotations.steps) s.case_id = null;
  sess.annotations.document = Object.assign({}, FULL_DOC);
  const st = pathState(sess);
  assert.equal(st.done.document, true);
  assert.equal(st.next, "runs");
});

test("documentStatus counts the ten fields that fill a placeholder and names the empty ones; notes are optional", () => {
  const ALL = ["Title", "Purpose", "Scope", "Trigger", "Result", "Key contacts", "Business rules", "Exceptions",
    "Volume and effort", "Improvement and automation scope"];
  assert.deepEqual(documentStatus(null), { filled: 0, total: 10, missing: ALL, firstEmpty: "title" });
  assert.deepEqual(documentStatus({ title: "T", purpose: "  " }), { filled: 1, total: 10, missing: ALL.slice(1), firstEmpty: "purpose" });
  assert.equal(documentStatus(FULL_DOC).filled, 10);
  assert.deepEqual(documentStatus(FULL_DOC).missing, [], "notes are never missing");
  assert.deepEqual(DOC_FIELDS.map((f) => f.key),
    ["title", "request", "purpose", "scope", "trigger", "result", "contacts", "business_rules", "exceptions", "effort",
      "improvement", "notes"],
    "contract C6 fields, with the request (optional, 2.0.1), trigger, result, the volume and effort, and improvement");
  assert.deepEqual(DOC_FIELDS.filter((f) => f.optional).map((f) => f.key), ["request", "notes"], "never owed");
});

/* ---- Beside the page: the next act, the contents, the project ---------------- */

test("the next act leads, with its one button; the contents mark what is empty and what is to do", () => {
  const html = sideOf(session());
  assert.ok(html.startsWith('<section class="doc-card" id="ov-next" data-next="pattern">'), html.slice(0, 90));
  assert.deepEqual(nextOf(html), { next: "pattern", say: "5 steps the recorder wrote have not been checked.", button: "Check the steps in Process" });
  assert.equal((html.match(/id="btn-ov-next"/g) || []).length, 1, "one button for the next act");
  assert.deepEqual(marked(html), [["Title", "empty", []], ["2.1 Purpose", "empty", []], ["2.2 Scope", "empty", []], ["2.3 Trigger", "empty", []],
    ["2.4 Result", "empty", []], ["2.5 Key contacts", "empty", []], ["3.2 Process steps", "", ["5 steps to check", "5 steps to describe"]],
    ["4.1 Differences between transactions", "", ["2 transactions to review"]], ["4.2 Business rules", "empty", []], ["4.3 Exceptions", "empty", []],
    ["6 Volume and effort", "empty", []], ["7 Improvement and automation scope", "empty", []]]);
  assert.equal(contentsOf(html).length, 17, "every section is listed, marked or not");
});

test("before the page is written there is the next act and no contents", () => {
  const html = sideHtml(session(), null, ALL_THERE);
  assert.equal(nextOf(html).next, "pattern");
  assert.ok(!html.includes("doc-contents"));
});

test("once everything before the hand-off is done, one line says so with Hand off..., and nothing is marked", () => {
  const sess = session({});
  checkAll(sess);
  openRuns(sess, "c2", "c3");
  sess.annotations.document = Object.assign({}, FULL_DOC);
  for (const s of sess.annotations.steps) s.description = "What is done.";
  const html = sideOf(sess);
  assert.ok(html.includes('class="doc-card ov-next-ready" id="ov-next"'), html.slice(0, 90));
  assert.deepEqual(nextOf(html), { next: "handoff", say: "Everything before the hand-off is done.", button: "Hand off..." });
  assert.deepEqual(marked(html), []);
});

test("Write the document names the first empty place and leads to it", () => {
  const sess = session({});
  checkAll(sess);
  openRuns(sess, "c2", "c3");
  sess.annotations.document = { title: "Order intake", purpose: "Why", trigger: "An order e-mail" };
  assert.deepEqual(nextOf(sideOf(sess)), { next: "document", say: "3 of 10 places in the document are written.", button: "Write the scope" });
  for (const f of DOC_FIELDS) {
    const doc = Object.assign({}, FULL_DOC, { [f.key]: "" });
    if (!f.optional) assert.equal(nextAct(pathState(Object.assign({}, sess, { annotations: Object.assign({}, sess.annotations, { document: doc }) }))).button, "Write " + f.the);
  }
});

test("lane FX2: an As-Is map made before the steps changed is a Checklist item, and the PDD is not ready meanwhile", () => {
  const fs2 = require("node:fs");
  const RM = require("./reference-maps.js");
  const AsIsFresh = require("./asis-freshness.js");
  const sess = session({ sessionFolder: fs.mkdtempSync(path.join(os.tmpdir(), "pdt-ov-asis-")) });
  checkAll(sess);
  openRuns(sess, "c2", "c3");
  sess.annotations.document = Object.assign({}, FULL_DOC);
  const e = RM.buildEntry({ map_id: "rm_1", file: "derived_maps/rm_1.bpmn", name: "As-Is map", source: { level: "step" },
    forked_from_steps: AsIsFresh.stepsMapSignature(sess.annotations, sess.stats) });
  RM.upsert(sess.annotations, e);
  RM.setRole(sess.annotations, "rm_1", "as_is");
  RM.writeBpmn(sess.sessionFolder, e, "<definitions/>");
  assert.ok(fs2.existsSync(path.join(sess.sessionFolder, e.file)));
  let st = pathState(sess);
  assert.equal(st.ready, true, "made from the steps as they are: nothing to check");
  assert.ok(!sideOf(sess).includes('data-todo="asis"'));
  sess.annotations.steps[0].name = "Look up the customer";
  st = pathState(sess);
  assert.equal(st.asIsStale, true);
  assert.equal(st.done.asis, false);
  assert.equal(st.next, "asis");
  assert.equal(st.ready, false, "the Checklist no longer says the PDD is ready");
  assert.deepEqual(nextOf(sideOf(sess)), { next: "asis", button: "Choose the map in Process",
    say: "The PDD prints an edited map made before the steps changed, not the process map." });
  // Still marked in the contents while an earlier act is the next one.
  sess.annotations.document.purpose = "";
  assert.deepEqual(contentsOf(sideOf(sess)).find((c) => c[0] === "3.1 As-Is process map"), ["3.1 As-Is process map", "", ["An older map is printed"]]);
});

test("with no transactions, the next act is the instruction and the button that mark them", () => {
  const sess = session({ stats: { meta: { worker_id: "w1" }, case_stats: [] } });
  for (const s of sess.annotations.steps) s.case_id = null;
  const next = nextOf(sideOf(sess));
  assert.equal(next.next, "runs");
  assert.ok(next.say.startsWith("This recording has no transactions marked.") && next.say.endsWith("choose Start a transaction here."), next.say);
  assert.equal(next.button, "Mark the transactions on the Timeline");
});

test("the project line: name, who recorded it, the transactions and the steps of the process, each once", () => {
  const sess = session({});
  checkAll(sess);
  sess.annotations.steps.find((s) => s.step_id === "b").state = "hidden";
  const html = cardOf(sess);
  assert.ok(html.includes('<strong class="ov-summary-name">Order intake</strong>'));
  assert.ok(html.includes("recorded by w1"));
  assert.ok(html.includes('<span data-summary="runs">3 transactions</span>'));
  assert.ok(html.includes('<span data-summary="steps">4 steps</span>'), "hidden steps are left out");
  assert.ok(!/steps confirmed|of \d+ steps/.test(html), "no count summed over every transaction");
  assert.ok(!html.includes("0s ·") && !/ · \d+m\d+s · /.test(html), "no recording length");
  sess.annotations.pattern_run = { case_id: "c2", confirmed_at: null };
  assert.ok(cardOf(sess).includes('<span data-summary="steps">4 steps</span>'), "whichever transaction gives the order");
});

test("lane FX1: the capture app's default request never names the project: the folder's name does", () => {
  const sess = session({ sessionFolder: "D:/SME/20260925-085516",
    manifest: { engagement_id: "default", engagement_name: "Default engagement" } });
  let html = cardOf(sess);
  assert.ok(html.includes('<strong class="ov-summary-name">20260925-085516</strong>'), html.slice(0, 900));
  assert.ok(!html.includes("Default engagement") && !/>default</.test(html));
  delete sess.stats;                                 // before the analysis: the same name
  html = cardOf(sess);
  assert.ok(html.includes('<strong class="ov-summary-name">20260925-085516</strong>'));
  const win = session({ sessionFolder: ["C:", "Users", "sme", "20260925-085517"].join(String.fromCharCode(92)),
    manifest: { engagement_id: "default" } });
  assert.ok(cardOf(win).includes('<strong class="ov-summary-name">20260925-085517</strong>'), "a Windows path");
  const coded = session({ manifest: { engagement_id: "REQ-2026-042", config: { engagement_name: "Default engagement" } } });
  assert.ok(cardOf(coded).includes('<strong class="ov-summary-name">REQ-2026-042</strong>'));
});

test("lane FX3: the capture's request shows on the project line, its code next to its name, never only in the tooltip", () => {
  // The request names the project: its code beside its name.
  let html = cardOf(session({}));
  assert.ok(html.includes('<strong class="ov-summary-name">Order intake</strong> <span class="ov-summary-code" data-summary="request">(eng-1)</span>'), html.slice(0, 900));
  // The document title (or the recording's name) names the project: the request is a part of its own.
  const titled = session({});
  titled.annotations.document = { title: "Supplier invoices" };
  html = cardOf(titled);
  assert.ok(html.includes('<strong class="ov-summary-name">Supplier invoices</strong> · <span data-summary="request">Request: Order intake (eng-1)</span>'), html.slice(0, 900));
  const named = cardOf(session({ manifest: { engagement_id: "REQ-2026-042", engagement_name: "Invoice intake review", label: "Invoices with Sam" } }));
  assert.ok(named.includes('<strong class="ov-summary-name">Invoices with Sam</strong> · <span data-summary="request">Request: Invoice intake review (REQ-2026-042)</span>'));
  // A code alone names the project and is not repeated; the defaults show nothing.
  const coded = cardOf(session({ manifest: { engagement_id: "REQ-2026-042" } }));
  assert.ok(coded.includes('<strong class="ov-summary-name">REQ-2026-042</strong>') && !coded.includes('data-summary="request"'));
  const defaults = cardOf(session({ manifest: { engagement_id: "default", engagement_name: "Default engagement" } }));
  assert.ok(!defaults.includes('data-summary="request"'));
});

test("the project line names the SME when the capture app's Profile recorded a name, else the Windows login", () => {
  const sess = session({ manifest: { engagement_id: "eng-1", engagement_name: "Order intake",
    config: { worker: { id: "w1", name: "Ana Novak" } } } });
  assert.ok(cardOf(sess).includes("recorded by Ana Novak"));
  sess.manifest.config.worker.name = "W1";
  assert.ok(cardOf(sess).includes("recorded by w1"), "a name that only repeats the login is the login");
});

test("the project line's tooltip names the capture's request (AD-30), never as the project, and not the capture app's default", () => {
  const titleOf = (html) => { const m = /<div class="ov-summary-line"(?: title="([^"]*)")?>/.exec(html); return m ? m[1] || "" : null; };
  const set = titleOf(cardOf(session({})));
  assert.ok(set.startsWith("Request: Order intake (eng-1) · Analyzed "), set);
  assert.ok(!/project/i.test(set), set);
  const defaults = titleOf(cardOf(session({ manifest: { engagement_id: "default", engagement_name: "Default engagement" } })));
  assert.ok(defaults.startsWith("Analyzed ") && !/request|default|project/i.test(defaults), defaults);
  const bare = session({ manifest: { engagement_id: "default" } });
  bare.stats.meta = {};
  assert.equal(titleOf(cardOf(bare)), "", "nothing to say: no tooltip");
});

test("the marker warnings name the transaction in the new words; a label that only numbers it is left out (AD-29)", () => {
  const at = (sec) => new Date(Date.UTC(2026, 4, 17, 9, 0, sec)).toISOString();
  const marker = (sec, type, label) => ({ type: "marker", timestamp: at(sec), data: { marker_type: type, label: label || null } });
  const sess = session({ events: [{ type: "activity", timestamp: at(0) }, marker(30, "end"),
    marker(60, "start", "Run 2"), marker(62, "end"), marker(300, "start", "Order entry")] });
  const html = cardOf(sess);
  const warn = html.slice(html.indexOf('class="ov-summary-warn"'));
  assert.ok(warn.includes("⚠ The end at 0:30 has no open transaction to end."), warn);
  assert.ok(warn.includes("⚠ The transaction at 1:00 is only 2s long (accidental?)"), warn);
  assert.ok(warn.includes('⚠ The transaction "Order entry" at 5:00 has no end.'), warn);
  assert.ok(warn.includes('data-fix="close-start">End it where the recording ends</button>'), "the fix stays");
  assert.ok(!/\bRun\b|unlabeled|matching End|open Start/.test(warn), warn);
  const numbered = cardOf(session({ events: [{ type: "activity", timestamp: at(0) }, marker(60, "start", "Transaction 2")] }));
  assert.ok(numbered.includes("⚠ The transaction at 1:00 has no end."), "the capture app's own number is not repeated");
});

/* Plan D5: the project's sources, one row each: [header, what it holds, the
   acts' labels] per row of #ov-sources. */
function sourceRows(html) {
  const table = html.slice(html.indexOf('<table class="ov-sources"'), html.indexOf("</table>") + 8);
  return [...table.matchAll(/<tr data-source="(\w+)"><th scope="row">([^<]*)<\/th><td><span data-summary="\w+"[^>]*>([^<]*)<\/span><\/td>(?:<td class="ov-source-acts">(.*?)<\/td>)?<\/tr>/g)]
    .map((m) => ({ key: m[1], head: m[2], what: m[3], acts: [...(m[4] || "").matchAll(/id="([\w-]+)"[^>]*>([^<]*)<\/button>/g)].map((b) => b[1] + ":" + b[2]) }));
}

test("plan D5: the video and the transcript are rows of their own under the project line, each with its acts named with its object", () => {
  const none = cardOf(session({}));
  const line = none.slice(none.indexOf('class="ov-summary-line"'), none.indexOf('<table class="ov-sources"'));
  assert.ok(line.length > 0 && !/btn-attach|No video|No transcript/.test(line), "the project line says only what it says about the project");
  assert.deepEqual(sourceRows(none), [
    { key: "video", head: "Video", what: "No video", acts: ["btn-attach-video:Attach a video..."] },
    { key: "transcript", head: "Transcript", what: "No transcript", acts: ["btn-attach-transcript:Attach a transcript..."] },
  ]);
  assert.ok(none.includes('<caption class="sr-only">'), "the table says what it holds to a screen reader");
  // A recording's own video and a transcript made from a Teams file.
  const both = cardOf(session({ recordingAvailable: true, recordingPath: "C:\\rec\\Order call.mp4",
    transcript: { version: 1, segments: [], source_file: "transcript/Order call.vtt" } }));
  assert.deepEqual(sourceRows(both), [
    { key: "video", head: "Video", what: "Order call.mp4", acts: ["btn-attach-video:Replace the video..."] },
    { key: "transcript", head: "Transcript", what: "Order call.vtt",
      acts: ["btn-attach-transcript:Replace the transcript...", "btn-remove-transcript:Remove the transcript"] },
  ]);
  // One video the analyst attached: its name, Replace, Remove and Add.
  const one = cardOf(session({ annotations: Object.assign(session().annotations,
    { external_videos: [{ id: "v1", path: "video/first call.webm", offset_ms: 0 }] }),
    videos: [{ id: "v1", path: "D:\\p\\video\\first call.webm" }], transcript: { version: 1, segments: [] } }));
  const rows = sourceRows(one);
  assert.deepEqual(rows[0], { key: "video", head: "Video", what: "first call.webm",
    acts: ["btn-attach-video:Replace the video...", "btn-remove-video:Remove the video", "btn-add-video:Add a video..."] });
  assert.equal(rows[1].what, "Transcript", "a transcript that does not say its file reads Transcript");
  for (const r of [...sourceRows(none), ...sourceRows(both), ...rows]) {
    const labels = r.acts.map((a) => a.split(":")[1]);
    assert.equal(new Set(labels).size, labels.length, "no act twice in a row: " + r.key);
    assert.ok(labels.filter((l) => /^Replace/.test(l)).length <= 1, "never two Replace in one row");
  }
  const unreadable = cardOf(session({ transcriptError: "it is not valid JSON" }));
  assert.deepEqual(sourceRows(unreadable)[1], { key: "transcript", head: "Transcript", what: "The transcript cannot be read",
    acts: ["btn-attach-transcript:Replace the transcript...", "btn-remove-transcript:Remove the transcript"] });
  // Read only (a hand-off, or open in another window): the rows, no acts.
  const ro = sourceRows(cardOf(session({ readOnly: true, recordingAvailable: true })));
  assert.deepEqual(ro.map((r) => [r.what, r.acts.length]), [["Video", 0], ["No transcript", 0]]);
});

test("lane FX2: a project without start markers is one transaction on the project line; its checklist asks for no transactions to be marked", () => {
  const sess = session({ stats: { meta: {}, case_stats: [{ case_id: "imp", start_ts: t(0), end_ts: null, implicit: true }] },
    manifest: { source: "blank", label: "Order intake" }, events: [] });
  for (const s of sess.annotations.steps) s.case_id = "imp";
  const st = pathState(sess);
  assert.equal(st.implicit, true);
  assert.equal(st.recording, false);
  assert.ok(!("runs" in st.done), "no act for the transactions without a recording");
  const html = cardOf(sess);
  assert.ok(html.includes('<span data-summary="runs">One transaction (not marked)</span>'));
  assert.ok(!/1 transaction</.test(html));
  // A recording with its markers keeps its count.
  const withMarkers = cardOf(session());
  assert.ok(withMarkers.includes('<span data-summary="runs">3 transactions</span>'));
});

/* ---- A project without a recording: its steps are added by hand ---------- */

/* A project made from a video (or, `video: false`, from nothing): no events,
   one implicit transaction, its steps added by hand. */
function handSession(opts) {
  const o = opts || {};
  const anno = { steps: o.steps || [] };
  if (o.video !== false) anno.external_videos = [{ id: "v1", path: "video/call.mp4", offset_ms: 0, in_ms: 0, out_ms: null, length_ms: 600000 }];
  return session({
    stats: { meta: {}, case_stats: o.cases || [{ case_id: "imp", start_ts: t(0), end_ts: null, implicit: true }] },
    manifest: { source: o.video === false ? "blank" : "video", label: "Order intake" }, events: [],
    annotations: anno,
  });
}

function handStep(id, min, name, description, caseId) {
  return { step_id: id, case_id: caseId || "imp", state: "manually_authored", name, description: description || "",
    time_range: { start: t(min), end: t(min + 1) } };
}

test("a project from a video: the acts are Add the steps, Write the steps, Write the document and Hand off, the next one marked on the Timeline", () => {
  const sess = handSession();
  const st = pathState(sess);
  assert.equal(st.recording, false);
  assert.deepEqual(st.stages, ["steps", "written", "document", "asis", "handoff"], "one transaction: no review (asis is drawn only while due)");
  assert.equal(st.next, "steps");
  assert.deepEqual(nextOf(sideOf(sess)), { next: "steps", button: "Mark the steps on the Timeline",
    say: "Play the video and press S, or click Add step, where each step starts." });
});

test("an empty project (no video): the steps are added in Process", () => {
  assert.deepEqual(nextOf(sideOf(handSession({ video: false }))), { next: "steps", button: "Add the steps in Process",
    say: "Click Add step for each step of the process, or Paste notes... to add them all at once." });
  // A video the recording itself holds counts as one.
  const withRec = handSession({ video: false });
  withRec.recordingAvailable = true;
  assert.equal(nextOf(sideOf(withRec)).button, "Mark the steps on the Timeline");
});

test("Add the steps is ticked once there is a visible step; a hidden one does not count", () => {
  const sess = handSession({ steps: [Object.assign(handStep("h1", 1, "Check the customer", "Look up"), { state: "hidden" })] });
  assert.equal(pathState(sess).done.steps, false);
  sess.annotations.steps.push(handStep("s1", 2, "Step 1"));
  const st = pathState(sess);
  assert.equal(st.done.steps, true);
  assert.equal(st.next, "written");
});

test("Write the steps: every visible step of the reference transaction needs a name of its own and a description", () => {
  const sess = handSession({ steps: [handStep("s1", 1, "Step 1"), handStep("s2", 3, "Step 2")] });
  let st = pathState(sess);
  assert.equal(st.done.written, false);
  assert.deepEqual(st.unwritten.map((s) => s.step_id), ["s1", "s2"]);
  assert.deepEqual(nextOf(sideOf(sess)), { next: "written", say: "2 of 2 steps have no name of their own or no description.", button: "Write the steps in Process" });
  // A name of its own, but no description yet.
  sess.annotations.steps[0].name = "Check the customer";
  assert.equal(pathState(sess).unwritten.length, 2, "a name alone is not enough");
  sess.annotations.steps[0].description = "Look the customer up in the CRM.";
  st = pathState(sess);
  assert.deepEqual(st.unwritten.map((s) => s.step_id), ["s2"], "the first step that lacks one is the one Steps opens on");
  assert.equal(nextOf(sideOf(sess)).say, "1 of 2 steps has no name of its own or no description.");
  // The name + Step gives is no name of its own, at any number; an empty
  // name and a blank description are nothing.
  for (const [name, desc] of [["Step 12", "Enter the order."], ["", "Enter the order."], ["   ", "Enter the order."],
    ["Enter the order", "   "], ["Enter the order", ""]]) {
    sess.annotations.steps[1].name = name;
    sess.annotations.steps[1].description = desc;
    assert.equal(pathState(sess).done.written, false, JSON.stringify([name, desc]));
  }
  sess.annotations.steps[1].name = "Step 12 again";
  sess.annotations.steps[1].description = "Enter the order.";
  assert.equal(pathState(sess).done.written, true, "a name that only starts like + Step's is a name of its own");
  // A hidden step owes nothing.
  sess.annotations.steps.push(Object.assign(handStep("s3", 5, "Step 3"), { state: "hidden" }));
  st = pathState(sess);
  assert.equal(st.done.written, true);
  assert.equal(st.next, "document");
});

test("a project from a video goes from its first act to the hand-off with no Confirm click", () => {
  const sess = handSession({ steps: [handStep("s1", 1, "Check the customer", "Look the customer up."),
    handStep("s2", 3, "Enter the order", "Type the order in.")] });
  sess.annotations.document = Object.assign({}, FULL_DOC);
  const st = pathState(sess);
  assert.equal(st.ready, true);
  assert.equal(st.next, "handoff");
  assert.deepEqual(nextOf(sideOf(sess)), { next: "handoff", say: "Everything before the hand-off is done.", button: "Hand off..." });
  assert.ok(!sess.annotations.pattern_run, "nothing was confirmed");
});

test("without a recording, Review the other transactions is listed only with two or more transactions", () => {
  const cases = [{ case_id: "r1", start_ts: t(0), end_ts: t(10) }, { case_id: "r2", start_ts: t(20), end_ts: t(30) }];
  const sess = handSession({ cases, steps: [handStep("s1", 1, "Check the customer", "Look up.", "r1"),
    handStep("s2", 21, "Enter the order", "Type it.", "r2")] });
  const st = pathState(sess);
  assert.deepEqual(st.stages, ["steps", "written", "review", "document", "asis", "handoff"]);
  assert.equal(st.next, "review", "transaction 2 differs and is not opened");
  assert.equal(nextOf(sideOf(sess)).button, "Review transaction 2 in Process");
  sess.annotations.opened_runs = ["r2"];
  assert.equal(pathState(sess).next, "document");
});

test("Hand off is ticked once a version exists, and the short line then names the version and its date", () => {
  const sess = handSession({ steps: [handStep("s1", 1, "Check the customer", "Look the customer up.")] });
  sess.annotations.handoffs = [{ version: 1, handed_off_at: "2026-11-02T09:00:00.000Z", by: "rasha", note: "First hand-off" },
    { version: 2, handed_off_at: "2026-11-09T15:30:00.000Z", by: "rasha", note: "The credit check" }];
  let st = pathState(sess);
  assert.equal(st.done.handoff, true);
  assert.equal(st.next, "document", "a version does not tick the acts before it");
  sess.annotations.document = Object.assign({}, FULL_DOC);
  st = pathState(sess);
  assert.equal(st.ready, true);
  assert.deepEqual(nextOf(sideOf(sess)), { next: "handoff", say: "Version 2 was handed off on 2026-11-09. Hand off again after a change.", button: "Hand off..." });
});

/* ---- A recording: nothing to confirm is nothing owed ---------------------- */

test("Check the steps is done without a click when no step at any level is the recorder's alone", () => {
  const sess = session({});
  for (const s of sess.annotations.steps) s.state = "edited";
  let st = pathState(sess);
  assert.equal(sess.annotations.pattern_run, undefined);
  assert.equal(st.done.pattern, true, "edited steps: nothing to check");
  assert.equal(st.next, "review");
  // One drafted sub-step under a step: there is something to check again.
  sess.annotations.steps[0].sub_steps = [{ step_id: "a.1", state: "auto_suggested", name: "Click OK", time_range: null }];
  assert.equal(pathState(sess).done.pattern, false);
  // ...unless that sub-step is hidden.
  sess.annotations.steps[0].sub_steps[0].state = "hidden";
  assert.equal(pathState(sess).done.pattern, true);
  // One main-level draft left: owed.
  sess.annotations.steps[1].state = "auto_suggested";
  assert.equal(pathState(sess).done.pattern, false);
  // Hidden, it is not: and the first transaction with a step gives the order.
  for (const s of sess.annotations.steps) if (s.case_id === "c1") s.state = "hidden";
  st = pathState(sess);
  assert.equal(st.pattern.caseId, "c2");
  assert.equal(st.done.pattern, true);
});

test("checked steps stay done, and a recording lists its own acts", () => {
  const sess = session({});
  checkAll(sess);
  assert.equal(pathState(sess).done.pattern, true);
  assert.deepEqual(pathState(sess).stages, ["runs", "pattern", "review", "document", "asis", "handoff"]);
});

/* ---- Lane B-V2: what a reader of the next version will miss --------------- */

/* A project from a video, written and its document written: the Checklist is ready. */
function readyHandSession() {
  const sess = handSession({ steps: [handStep("s1", 1, "Check the customer", "Look the customer up."),
    handStep("s2", 3, "Enter the order", "")] });
  sess.annotations.document = Object.assign({}, FULL_DOC);
  return sess;
}

const stepItems = (html) => (contentsOf(html).find((c) => c[0] === "3.2 Process steps") || [])[2];
const NOTHING_SEEN = { shotCount: () => 0, systemOf: () => "", isNarration: () => false };

test("pictures and systems are asked for once the rest is done, or a version went out", () => {
  const sess = handSession({ steps: [handStep("s1", 1, "Step 1", "")] });
  assert.deepEqual(stepItems(sideOf(sess, NOTHING_SEEN)), ["1 step to name", "1 step to describe"]);
  const ready = readyHandSession();
  ready.annotations.steps[1].description = "Type the order in.";
  assert.equal(pathState(ready).ready, true);
  const html = sideOf(ready, { shotCount: (s) => (s.step_id === "s1" ? 1 : 0), systemOf: () => "", isNarration: () => false });
  assert.deepEqual(stepItems(html), ["1 step without a picture", "2 steps without a system"]);
  assert.ok(html.includes('data-todo="pictures" data-step="s2"'), "the item opens the step it is about");
  assert.deepEqual(marked(sideOf(ready)), [], "with nothing missing, nothing is marked");
  sess.annotations.handoffs = [{ version: 1, handed_off_at: "2026-11-02T09:00:00.000Z", by: "rasha", note: "First hand-off" }];
  assert.equal(pathState(sess).ready, false);
  assert.deepEqual(stepItems(sideOf(sess, NOTHING_SEEN)), ["1 step to name", "1 step to describe", "1 step without a picture", "1 step without a system"]);
});

test("a step's items stand under the chapter that describes it", () => {
  const sess = readyHandSession();
  const blocks = blocksOf(sess).filter((b) => b.step !== "s2");
  const at = blocks.findIndex((b) => /^4\./.test(b.text || ""));
  blocks.splice(at, 0, { t: "h", level: 2, text: "3.3 Sub-process 1: Check" }, { t: "h", level: 3, text: "Step 1.1: Enter the order", step: "s2" });
  assert.deepEqual(marked(sideHtml(sess, blocks, ALL_THERE)), [["3.3 Sub-process 1: Check", "", ["1 step to describe"]]]);
});

test("a hand-off opened read only lists the contents, with no act and nothing to do", () => {
  const sess = handSession({ steps: [handStep("s1", 1, "Check the customer", "")] });
  sess.readOnly = true;
  const html = sideOf(sess);
  assert.ok(!html.includes("ov-next") && !html.includes("data-todo"));
  assert.equal(contentsOf(html)[1][0], "1 Document control");
});

test("the recorder's narration is no description; the library activity's is, because the PDD prints it", () => {
  const sess = session({});
  checkAll(sess);
  for (const s of sess.annotations.steps) s.description = "Clicked " + s.step_id + ".";
  const narrated = Object.assign({}, ALL_THERE, { isNarration: () => true });
  assert.deepEqual(stepItems(sideOf(sess, narrated)), ["5 steps to describe"], "every step checked: no check is asked for");
  sess.library = { library: { applications: [{ name: "SAP", activities: [{ id: "x1", name: "Post", description: "Post the invoice." }] }] } };
  sess.annotations.steps[0].library_activity = "x1";
  assert.deepEqual(stepItems(sideOf(sess, narrated)), ["4 steps to describe"]);
});

/* ---- C24 (lane C): what the SME gives at the end ------------------------------ */

const SME = { trigger: "An order <b>mail</b> in the shared mailbox", result: "A sales order in SAP",
  effort: "About 30 a day", exceptions: "A new customer: I create them first" };

const waitingOf = (sess) => SmeGives.waitingAnswers(sess.manifest, sess.annotations);

test("C24: beside a place, what the SME answered to it, with Use and Dismiss, and the other places with an answer", () => {
  const sess = session({ manifest: { engagement_id: "eng-1", sme_answers: SME } });
  const html = smeHtml(waitingOf(sess), { key: "trigger" }, false);
  assert.ok(html.includes("An order &lt;b&gt;mail&lt;/b&gt; in the shared mailbox"), "the answer is text, never HTML");
  assert.ok(html.includes(">Use as the trigger</button>") && html.includes('data-sme-act="dismiss"'));
  assert.ok(html.includes('title="Writes the SME&#39;s answer into this field."'));
  assert.deepEqual([...html.matchAll(/data-sme-go="(\w+)">([^<]+)</g)].map((m) => m.slice(1, 3)),
    [["result", "Result"], ["exceptions", "Exceptions"], ["effort", "Volume and effort"]]);
  assert.ok(html.includes("The SME also answered: "));
  // Beside a place without one: where the answers are.
  const other = smeHtml(waitingOf(sess), { key: "scope" }, false);
  assert.ok(!other.includes("data-sme-act") && other.includes("The SME answered: ") && other.includes('data-sme-go="trigger"'));
  // The contents say where they wait.
  assert.deepEqual(marked(sideOf(sess)).filter((c) => c[1] === "SME answered").map((c) => c[0]),
    ["2.3 Trigger", "2.4 Result", "4.3 Exceptions", "6 Volume and effort"]);
});

test("C24: an answer used or dismissed waits no more (positive control above)", () => {
  const sess = session({ manifest: { sme_answers: SME } });
  sess.annotations.document = { trigger: SME.trigger };
  sess.annotations.sme_answers_dismissed = ["exceptions"];
  assert.deepEqual(waitingOf(sess).map((w) => w.key), ["result", "effort"]);
  sess.annotations.document = { trigger: SME.trigger + " or a call" };
  sess.annotations.sme_answers_dismissed = ["trigger"];
  assert.deepEqual(waitingOf(sess).map((w) => w.key), ["result", "exceptions", "effort"], "used, then edited");
  assert.equal(smeHtml([], { key: "trigger" }, false), "");
});

test("C24: a project opened read only shows the answer as text, with no Use and no Dismiss", () => {
  const sess = session({ manifest: { sme_answers: SME }, readOnly: true });
  const html = smeHtml(waitingOf(sess), { key: "result" }, true);
  assert.ok(html.includes("A sales order in SAP") && !html.includes("data-sme-act"));
});

test("C24: a file the SME added that is not in the folder is said once on the project line's warnings", () => {
  const sess = session({ smeFilesMissing: ["Order 10900.msg"] });
  const html = cardOf(sess);
  assert.equal(html.split("The SME&#39;s file Order 10900.msg is not in the project folder.").length - 1, 1, html);
  assert.ok(!cardOf(session({})).includes("is not in the project folder"));
});
