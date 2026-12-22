"use strict";

/*
 * checklist.js: what a project still needs before it is handed off. The acts
 * of the analyst path, fitted to the project, each done or not from the
 * session data alone (pathState), the next one in words (nextActText,
 * nextAct), the document's fields (DOC_FIELDS) and what a page says while
 * there is nothing to show yet. The top bar names the next act on every
 * level; the Document page shows it with its button and marks what is
 * missing in its list of contents (views/document-view.js).
 *
 * Pure: no DOM, no State.
 */

const { escapeHtml } = require("./dom.js");
const RunsModel = require("./runs-model.js");
const RunDiff = require("./run-differences.js");
const VideoChain = require("./video-chain.js");
const AsIsFresh = require("./asis-freshness.js");
const AC = require("./analyst-content.js");
const Handoff = require("./handoff.js");
const Readiness = require("./readiness.js");
const SPM = require("./sub-process-maps.js");

function _plural(n, one, many) { return n + " " + (n === 1 ? one : many); }

/* ---- Stage failures (contract C12, RP-10) -------------------------------- */

/* A pipeline stage that failed is named in analysis.stage_errors
   ([{ stage, error }]) and its output key is null. A page says the
   check could not run; it never renders that as a measured negative. */
const STAGE_NOT_RUN = "This check could not run on this recording";
function stageError(analysis, stage) {
  const list = (analysis && Array.isArray(analysis.stage_errors)) ? analysis.stage_errors : [];
  return list.find((e) => e && e.stage === stage) || null;
}
function technicalDetail(err) {
  return err && err.error
    ? '<div class="ov-stage-detail">Technical detail: ' + escapeHtml(err.error) + "</div>"
    : "";
}

/* AD-14: with no run markers there are no runs (transactions, AD-29). One
   plain instruction and one button that opens the Timeline with the Markers
   panel showing. The Process page's message (mapLockHtml below) uses the same sentence and the same verb, so the surfaces
   cannot drift apart. */
const NO_RUNS_MARKED = "This recording has no transactions marked.";
const MARK_RUNS_INSTRUCTION = "On the Timeline, right-click where each transaction starts and " +
  "choose Start a transaction here.";
const MARK_RUNS_BUTTON = "Mark the transactions on the Timeline";

/* What a page that waits for an analysis says, given the run state of the
   recording on screen (State.getAnalysisRun(): { folder, status } or null)
   and whether its analysis is only older (`stale`). Pure. */
function waitingSentence(run, stale) {
  const status = run && run.status;
  if (status === "running") return "The steps and the map are being drafted from the recording.";
  if (status === "failed") return "The analysis failed, so the steps and the map are not drafted. The log at the top says why.";
  if (status === "cancelled") return "The analysis was cancelled, so the steps and the map are not drafted.";
  return stale ? "This project was analyzed by an older version, so the steps and the map are not up to date."
    : "This project is not analyzed yet.";
}

/* The HTML the Process page shows instead of the process map, or null when the
   map can be drawn. The map draws how the runs flow, so it needs the run
   check to have run and at least one run to be marked. AD-18: one run is
   enough, and so is any coverage. Each state says what actually happened:
   not analyzed yet (or being analyzed, or the analysis failed), analyzed by
   an older version, the run check failed, or no runs marked. `run` is the
   recording's analysis run state (waitingSentence). */
function mapLockHtml(analysis, run) {
  if (!analysis) return escapeHtml(waitingSentence(run, false));
  const cq = analysis.case_quality;
  if (!cq) {
    const err = stageError(analysis, "case_quality");
    if (err) {
      return escapeHtml("The transaction check could not run on this recording, so the " +
        "transactions are not known.") + technicalDetail(err);
    }
    return escapeHtml(waitingSentence(run, true));
  }
  if (cq.mode !== "unsegmented" && (cq.case_count || 0) >= 1) return null;
  return escapeHtml(NO_RUNS_MARKED + " " + MARK_RUNS_INSTRUCTION) +
    ' <button type="button" class="link-btn" data-map-cta="mark-runs">' +
    escapeHtml(MARK_RUNS_BUTTON) + "</button>";
}

/* What Process says (plain text) when the transactions are known but no
   step can be drawn. A project with no steps yet (a blank one, C16, has its
   one transaction from the start) is told to add them, never that its
   transactions are not marked; one whose steps are all hidden, or all
   outside the transactions, is told none is visible. `steps`:
   annotations.steps. */
const NO_STEPS_YET = "No steps yet. Add step adds one, and Paste notes... one for each line of your notes.";
const NO_VISIBLE_STEPS = "The transactions have no visible steps to draw. Add a step, or show the hidden ones.";
function mapEmptyText(steps) {
  return Array.isArray(steps) && steps.length ? NO_VISIBLE_STEPS : NO_STEPS_YET;
}

/* The document fields (contract C6, with trigger, result and improvement as
   the pipeline lane defines them) in the order the PDD reads them, each with
   the short question an empty field asks (its placeholder) and how a sentence
   names it (`the`). `optional`: an empty field leaves no gap in
   the PDD (its section is simply left out), so it does not count as left to
   do. */
const DOC_FIELDS = [
  { key: "title", label: "Title", the: "the title", ask: "What is the process called?", line: true },
  { key: "request", label: "Request", the: "the request", ask: "Which request is this for? Its name and code", line: true, optional: true },
  { key: "purpose", label: "Purpose", the: "the purpose", ask: "Why is the process done, and for whom?" },
  { key: "scope", label: "Scope", the: "the scope", ask: "Where does it start and end, and what is left out?" },
  { key: "trigger", label: "Trigger", the: "the trigger", ask: "What starts the process?" },
  { key: "result", label: "Result", the: "the result", ask: "What does the process end with?" },
  { key: "contacts", label: "Key contacts", the: "the key contacts", ask: "Who owns the process, and who can answer questions?" },
  { key: "business_rules", label: "Business rules", the: "the business rules", ask: "Which rules decide what happens?" },
  { key: "exceptions", label: "Exceptions", the: "the exceptions", ask: "What goes differently, and how is it handled?" },
  { key: "effort", label: "Volume and effort", the: "the volume and effort", ask: "How often is the process done, and how long does one take?" },
  { key: "improvement", label: "Improvement and automation scope", the: "the improvement scope", ask: "What could be improved or automated?" },
  { key: "notes", label: "Notes", the: "the notes", ask: "Anything else the PDD should say?", optional: true },
];

function docValue(doc, key) {
  const v = doc && typeof doc === "object" ? doc[key] : "";
  return typeof v === "string" ? v : "";
}

/* How many of the document fields that fill a PDD placeholder are written,
   and which are still empty (`missing`: their labels, in the PDD's order). */
function documentStatus(doc) {
  const counted = DOC_FIELDS.filter((f) => !f.optional);
  const filled = counted.filter((f) => docValue(doc, f.key).trim()).length;
  const missing = counted.filter((f) => !docValue(doc, f.key).trim()).map((f) => f.label);
  // The cursor goes to the first empty field that counts: an optional one
  // (the request, the notes) is never owed.
  const firstEmpty = counted.find((f) => !docValue(doc, f.key).trim()) || null;
  return { filled, total: counted.length, missing, firstEmpty: firstEmpty ? firstEmpty.key : null };
}

/* The checklist's acts, in the analyst path's order, as the top bar names
   them. The acts fit the project: `recording` true lists an act only for a recording (its
   steps are drafted), false only for a project made from a video or from
   nothing (its steps are added by hand), absent for both. */
const PATH_STAGES = [
  { key: "runs", label: "Mark the transactions", recording: true },
  { key: "steps", label: "Add the steps", recording: false },
  { key: "written", label: "Write the steps", recording: false },
  { key: "pattern", label: "Check the steps", recording: true },
  // Without a recording, listed only when the project has two or more
  // transactions: one has no other to review.
  { key: "review", label: "Review the other transactions" },
  { key: "document", label: "Write the document" },
  // Lane FX2: listed only while the As-Is map the PDD prints was made
  // before the steps changed (asis-freshness.js); not an act otherwise
  // (AD-28: the As-Is map is not a stage).
  { key: "asis", label: "Choose the map the PDD prints", onlyWhenDue: true },
  { key: "handoff", label: "Hand off" },
];

/* Lane FX2: the line while the As-Is map is older than the steps. */
const ASIS_STALE = "The PDD prints an edited map made before the steps changed, not the process map.";

/* The name + Step and + Add step give a new step ("Step 12", steps-view.js
   nextStepName): no name of its own. One pattern, readiness.js's. */
const NUMBERED_STEP = Readiness.NUMBERED_STEP;

/* Whether a step has a name of its own and a description, the two things the
   PDD prints for it. */
function _stepWritten(s) {
  const name = typeof (s && s.name) === "string" ? s.name.trim() : "";
  const desc = typeof (s && s.description) === "string" ? s.description.trim() : "";
  return !!name && !NUMBERED_STEP.test(name) && !!desc;
}

/* The analyst path's state, derived from the session data alone (pure: the
   runs as the Process page builds them, the reference run record, the runs
   opened, the document fields, the hand-offs). Each stage is done or not on
   its own; the next act is the first stage that is not done, else the
   hand-off (it can always be made again).
     runs:     at least one run is marked (a recording).
     steps:    the project has a visible step (no recording).
     written:  every main-level step the PDD prints (the reference run's and
               those done only in another) has a name of its own and a
               description (no recording).
     pattern:  every step the PDD prints, at every level, has been checked
               (contract C28: changed, added or marked as checked in some
               transaction) (a recording).
     review:   every other run that differs from the reference run has been
               opened in Process, where its differences show
               (annotations.opened_runs; AD-28). Without a recording it is listed only with two or
               more runs.
     document: every document field that fills a PDD placeholder is written.
     handoff:  annotations.handoffs holds a version.
   `stages` the keys listed for this project, `ready`: every stage before
   the hand-off is done (the line shrinks). `nextOther` is the other run to
   review next: the first not opened yet that differs from the reference
   run, else the first not opened yet (lane FX1); `nextDiffers` whether it
   differs, `differing` how many of the other runs differ from the reference
   run. `unwritten` the main-level steps the PDD prints without a name of their
   own or a description, `handedOff` the latest hand-off entry or null. */
function pathState(sess) {
  const anno = (sess && sess.annotations) || {};
  const recording = AC.hasRecording(sess);
  const runs = RunsModel.buildRuns(sess && sess.stats, anno.steps || []).runs;
  const pattern = RunsModel.patternRun(anno, runs);
  const patternId = pattern.run ? pattern.run.caseId : null;
  const opened = new Set(Array.isArray(anno.opened_runs) ? anno.opened_runs : []);
  const others = runs.filter((r) => r.caseId !== patternId);
  // Compared as Steps compares them: a reference step inside a stretch left
  // out of the analysis is not a difference, nor is the left-out line, nor a
  // step that happens only under a condition and was not done.
  const excluded = require("./left-out.js").analysisRanges(sess);
  const differs = new Set(pattern.run ? others.filter((r) => RunDiff.differenceCount(RunDiff.differences(
    pattern.run.visible, r.visible,
    { leftOut: RunDiff.leftOutStretches(excluded, { startMs: r.startMs, endMs: r.endMs }) })) > 0)
    .map((r) => r.caseId) : []);
  const unopened = others.filter((r) => !opened.has(r.caseId));
  const nextOther = unopened.find((r) => differs.has(r.caseId)) || unopened[0] || null;
  const differing = differs.size;
  const unreviewed = unopened.filter((r) => differs.has(r.caseId)).length;
  const doc = documentStatus(anno.document);
  const printed = pattern.run
    ? SPM.processSteps(runs.map((r, t) => ({ t, steps: r.visible })), runs.indexOf(pattern.run)).map((e) => e.step) : [];
  const unwritten = printed.filter((s) => !_stepWritten(s));
  const unchecked = Readiness.uncheckedSteps(anno, runs, pattern.run);
  const handedOff = Handoff.latest(anno);
  const all = {
    runs: runs.length > 0,
    steps: (Array.isArray(anno.steps) ? anno.steps : []).some((s) => s && typeof s === "object" && s.state !== "hidden"),
    written: printed.length > 0 && !unwritten.length,
    // Nothing to check is nothing owed: steps the analyst wrote or changed
    // are checked without a click.
    pattern: !!pattern.run && !unchecked.length,
    review: runs.length > 0 && !unreviewed,
    document: doc.filled === doc.total,
    // Lane FX2: the As-Is map the PDD prints was made before the steps changed.
    asis: !AsIsFresh.chosenAsIsStale(sess),
    handoff: !!handedOff,
  };
  const stages = PATH_STAGES.filter((st) => (st.recording === undefined || st.recording === recording) &&
    (st.key !== "review" || recording || runs.length >= 2)).map((st) => st.key);
  const done = {};
  for (const k of stages) done[k] = all[k];
  const next = stages.find((k) => !done[k]) || "handoff";
  // Lane FX2: a project without start markers has one implicit transaction.
  const implicit = !!AC.implicitRunId(sess && sess.stats);
  return { recording, stages, done, next, ready: next === "handoff", runs, pattern: pattern.run, nextOther,
    nextDiffers: !!(nextOther && differs.has(nextOther.caseId)), differing, unreviewed, doc, asIsStale: !all.asis, implicit,
    unwritten, unchecked, refStepCount: printed.length, handedOff, video: _hasVideo(sess) };
}

/* Whether the project has a video to mark its steps on. */
function _hasVideo(sess) {
  return !!(sess && (sess.recordingAvailable || VideoChain.clipsOf(sess.annotations).length > 0));
}

const HANDOFF_BUTTON = "Hand off...";
const HANDOFF_BUTTON_TITLE = "Make a numbered version of the project for the developers: one zip.";

function _fieldThe(key) { return (DOC_FIELDS.find((f) => f.key === key) || { the: "the document" }).the; }

/* The one button for the next act: its text and, where the text alone does
   not say enough, the sentence shown before it. A transaction's title reads
   lower case inside a sentence ("Review transaction 2 in Process"). */
function nextAct(state) {
  switch (state.next) {
    case "runs":
      return { button: MARK_RUNS_BUTTON, say: NO_RUNS_MARKED + " " + MARK_RUNS_INSTRUCTION };
    case "steps":
      return state.video
        ? { button: "Mark the steps on the Timeline", act: "steps-timeline",
          say: "Play the video and press S, or click Add step, where each step starts." }
        : { button: "Add the steps in Process", act: "steps-list", say: "Click Add step for each step of the process, or Paste notes... to add them all at once." };
    case "written": {
      const n = state.unwritten.length;
      return { button: "Write the steps in Process",
        say: n + " of " + _plural(state.refStepCount, "step", "steps") + " " +
          (n === 1 ? "has no name of its own" : "have no name of their own") + " or no description." };
    }
    case "pattern":
      return { button: state.pattern ? "Check the steps in Process" : "Open the transactions in Process",
        title: "Opens Process: merge, split and name the steps, or mark them as checked.",
        say: state.unchecked.length ? _plural(state.unchecked.length, "step the recorder wrote has", "steps the recorder wrote have") +
          " not been checked." : "" };
    case "review":
      // The review is owed only while a transaction that differs is not
      // opened yet, and the button opens one of those (lane FX1).
      return { button: "Review " + state.nextOther.title.toLowerCase() + " in Process",
        title: "Opens the transaction in Process, with what it did differently.",
        say: _plural(state.differing, "transaction differs", "transactions differ") + " from " +
          state.pattern.title.toLowerCase() + "." };
    case "document":
      return { button: "Write " + _fieldThe(state.doc.firstEmpty), title: "Puts the cursor in its place in the document.",
        say: state.doc.filled + " of " + state.doc.total + " places in the document are written." };
    case "asis":
      return { button: "Choose the map in Process", say: ASIS_STALE,
        title: "Opens Process: the line over the map prints the process map instead." };
    default:
      return { button: HANDOFF_BUTTON, title: HANDOFF_BUTTON_TITLE };
  }
}

/* Lane W0 (plan 11.1): the next act as the top bar names it on the other
   levels, from the same stages and counts as the Checklist: "Next: " and the
   stage's label with its first letter in lower case, with the count of
   Write the steps (the steps with a name of their
   own and a description) and of Write the document (its counted fields).
   Null once nothing is left: every act done and a version handed off. */
function nextActText(state) {
  if (!state || !state.next) return null;
  if (state.next === "handoff" && state.done && state.done.handoff) return null;
  const st = PATH_STAGES.find((x) => x.key === state.next);
  if (!st) return null;
  const act = st.key === "document" && state.doc ? "write " + _fieldThe(state.doc.firstEmpty)
    : st.label.charAt(0).toLowerCase() + st.label.slice(1);
  let text = "Next: " + act;
  if (st.key === "written") {
    const all = state.refStepCount || 0;
    text += " (" + (all - (state.unwritten || []).length) + " of " + all + ")";
  }
  if (st.key === "document" && state.doc) text += " (" + state.doc.filled + " of " + state.doc.total + ")";
  return text;
}

/* The short line once every act before the hand-off is done. */
function readyText(state) {
  const v = state.handedOff;
  if (!v) return "Everything before the hand-off is done.";
  const date = Handoff.entryDate(v);
  return "Version " + v.version + " was handed off" + (date ? " on " + date : "") + ". Hand off again after a change.";
}

/* Whether analysis.json carries what the pages need: the run check
   ran, or it is named as a failed stage (C12). */
function hasAnalysisBlocks(analysis) {
  return !!(analysis && (analysis.case_quality || stageError(analysis, "case_quality")));
}

module.exports = {
  STAGE_NOT_RUN, NO_RUNS_MARKED, MARK_RUNS_INSTRUCTION, MARK_RUNS_BUTTON, NO_STEPS_YET, ASIS_STALE,
  DOC_FIELDS, PATH_STAGES, HANDOFF_BUTTON, HANDOFF_BUTTON_TITLE,
  stageError, technicalDetail, waitingSentence, mapLockHtml, mapEmptyText, hasAnalysisBlocks,
  docValue, documentStatus, pathState, nextAct, nextActText, readyText,
};
