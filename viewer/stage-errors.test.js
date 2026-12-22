"use strict";
/*
 * Contract C12 on screen (RP-10): a pipeline stage that failed is named in
 * analysis.json stage_errors and its output key is null. The project must
 * say the check could not run; it must never render that as a measured
 * negative (a zero, "Nothing stood out").
 *
 * Fixture sessions go through the pure builders the
 * Document page draws with (project-card.js, document-view.js waitingHtml). Each failure fixture has a
 * control that ran and measured the "negative" honestly, so the tests prove
 * the two states render differently (not merely that a string exists).
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const { pathState, hasAnalysisBlocks, mapLockHtml, mapEmptyText, waitingSentence, STAGE_NOT_RUN, NO_RUNS_MARKED, NO_STEPS_YET } =
  require("./checklist.js");
const { waitingHtml } = require("./views/document-view.js");
const { summaryHtml } = require("./views/project-card.js");

const CQ = { mode: "markers", case_count: 4, coverage: 0.9, tier2_unlocked: true };
const FACTS = {
  active_ms: 120000, session_span_ms: 180000, idle_ms: 5000, app_switches: 12, switches_per_hour: 30,
  longest_focus_ms: 40000, rekey_count: 2, repeated_sequence_count: 3,
  top_apps: [{ app: "Excel", share: 0.5 }], app_time_source: "focus",
};
const ZERO_FACTS = Object.assign({}, FACTS, {
  active_ms: 0, idle_ms: 0, app_switches: 0, switches_per_hour: 0, longest_focus_ms: 0,
  rekey_count: 0, repeated_sequence_count: 0,
});
const FINDING = { id: "f1", detector: "rekey_transfer", tier: 1, claim: "1 value was typed into more than one app.",
  evidence: { rekey_count: 1, values: [] } };
const STATS = {
  meta: { worker_id: "w1", normalization_run_at: "2026-05-17T10:00:00Z" },
  case_stats: [{ case_id: "c1", start_ts: "2026-05-17T09:00:00Z", end_ts: "2026-05-17T09:05:00Z" }],
};

const html = (analysis, anno) => {
  const sess = { analysis, annotations: anno || {}, stats: STATS };
  assert.equal(hasAnalysisBlocks(analysis), true, "a failed check is an analysis that ran");
  return summaryHtml(sess, pathState(sess));
};

test("the facts are not shown with the project, so a failed facts stage claims nothing there", () => {
  const out = html({ case_quality: CQ, facts: null, findings: [FINDING],
    stage_errors: [{ stage: "facts", error: "KeyError: 'duration_ms'" }] });
  assert.ok(!out.includes("the measured facts") && !out.includes("No idle time was measured"));
  const control = html({ case_quality: CQ, facts: ZERO_FACTS, findings: [FINDING] });
  assert.ok(!control.includes(STAGE_NOT_RUN), "control: nothing could-not-run when the checks ran");
  assert.ok(!control.includes("To say more"));
});

test("a failed run check is said on the project's card, not read as 'not analyzed'", () => {
  const out = html({ case_quality: null, facts: FACTS, findings: [FINDING],
    stage_errors: [{ stage: "case_quality", error: "TypeError: bad marker" }] });
  assert.ok(out.includes("The transaction check could not run on this recording, so the transactions are not compared"));
  assert.ok(out.includes("Technical detail: TypeError: bad marker"));
  assert.ok(!out.includes("not analyzed yet"));
  assert.ok(!out.includes("Help, Troubleshooting"), "no screen line points at Help");
  assert.ok(!out.includes("Analyze session"), "no global Analyze button to point at");
  const never = waitingHtml({ analysis: { meta: {} }, annotations: {} }, null);
  assert.ok(never.includes("This project is not analyzed yet."), "control: an analysis without the blocks is 'not analyzed yet'");
});

test("before an analysis the page says where it is: running, failed, cancelled or not run; and keeps the project line", () => {
  const sess = { analysis: null, annotations: {}, manifest: { engagement_id: "eng-1",
    config: { worker: { id: "w1" } } }, sessionFolder: "S" };
  const running = waitingHtml(sess, { folder: "S", status: "running" });
  assert.ok(running.includes("The steps and the map are being drafted from the recording."));
  assert.ok(running.includes('id="ov-summary"') && running.includes('id="btn-attach-video"') &&
    running.includes('id="btn-attach-transcript"'), "the project line and its acts are there before the analysis");
  assert.ok(!running.includes('id="ov-next"'), "no path before the runs are known");
  assert.ok(waitingHtml(sess, { folder: "S", status: "failed" }).includes("The analysis failed, so the steps and the map are not drafted. The log at the top says why"));
  assert.ok(waitingHtml(sess, { folder: "S", status: "cancelled" }).includes("The analysis was cancelled"));
  assert.ok(waitingHtml(sess, null).includes("This project is not analyzed yet."));
  assert.ok(!waitingHtml(sess, null).includes("Help, Troubleshooting"), "no screen line points at Help");
  assert.ok(waitingSentence(null, true).startsWith("This project was analyzed by an older version"));
});

/* ---- The Map level's lock message (item 2 fix) --------------------------- */

test("the map lock says what actually happened: being analyzed, not analyzed, older analysis, or a failed run check", () => {
  const none = mapLockHtml(null);
  assert.ok(none.startsWith("This project is not analyzed yet"), none);
  assert.ok(!none.includes("because it draws"), "no lead explains how the map is drawn");
  assert.ok(mapLockHtml(null, { status: "running" }).includes("being drafted from the recording"));
  assert.ok(mapLockHtml(null, { status: "failed" }).includes("The analysis failed"));
  const failed = mapLockHtml({ case_quality: null, stage_errors: [{ stage: "case_quality", error: "TypeError: x" }] });
  assert.ok(failed.includes("The transaction check could not run on this recording, so the transactions are not known"), failed);
  assert.ok(!failed.includes("not analyzed yet"), "a failed check is not 'not analyzed yet'");
  assert.ok(failed.includes("Technical detail: TypeError: x"));
  const older = mapLockHtml({ meta: {} });
  assert.ok(older.includes("analyzed by an older version") && !older.includes("not analyzed yet"), older);
  for (const out of [none, failed, older]) assert.ok(!out.includes("Analyze session"), "no global Analyze button to point at");
});

test("the map lock names the missing runs and offers the mark-runs verb; unlocked means no lock", () => {
  const noRuns = mapLockHtml({ case_quality: { mode: "unsegmented", case_count: 0, coverage: 0, tier2_unlocked: false } });
  assert.ok(noRuns.includes(NO_RUNS_MARKED));
  assert.ok(noRuns.includes('data-map-cta="mark-runs"'), "the lock carries the mark-runs button");
  assert.equal(mapLockHtml({ case_quality: CQ }), null);
});

test("AD-18: one marked run is enough for the map, and so is any coverage", () => {
  assert.equal(mapLockHtml({ case_quality: { mode: "markers", case_count: 1, coverage: 1, tier2_unlocked: false } }), null,
    "a one-run recording gets its map");
  assert.equal(mapLockHtml({ case_quality: { mode: "markers", case_count: 3, coverage: 0.5, tier2_unlocked: false } }), null,
    "runs that cover half the recording still draw");
  assert.ok(mapLockHtml({ case_quality: { mode: "markers", case_count: 0, coverage: 0, tier2_unlocked: false } })
    .includes(NO_RUNS_MARKED), "no run counted is still no runs marked");
});

test("a project with no steps yet: Process says to add steps, never that the transactions are not marked", () => {
  // A blank project (C16) has its one implicit transaction, so the lock is
  // off and its message is what shows.
  assert.equal(mapLockHtml({ case_quality: { mode: "implicit", case_count: 1, coverage: null, tier2_unlocked: false } }), null);
  assert.equal(NO_STEPS_YET, "No steps yet. Add step adds one, and Paste notes... one for each line of your notes.");
  assert.equal(mapEmptyText([]), NO_STEPS_YET);
  assert.equal(mapEmptyText(undefined), NO_STEPS_YET);
  assert.ok(!/marked/i.test(mapEmptyText([])));
  // Steps that exist but cannot be drawn (all hidden) are named as such.
  const hidden = mapEmptyText([{ step_id: "a", state: "hidden" }]);
  assert.ok(hidden.includes("The transactions have no visible steps") && hidden !== NO_STEPS_YET, hidden);
});
