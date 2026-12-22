"use strict";

/*
 * readiness.js: what a reader of the next version will miss (lane B-V2). The
 * hand-off zip is the deliverable; before it is made, the Document's
 * contents and the Hand off... dialog say in plain words what the PDD of this version leaves out, each
 * line leading to the place where it is fixed. It never blocks a hand-off.
 *
 * Pure: no DOM, no State. What it cannot read from the steps themselves (the
 * screenshots a step shows, the system it is done in, whether its
 * description is only the recorder's narration, the document's status,
 * whether the As-Is map is stale) is passed in.
 *
 * The steps looked at: every step the PDD prints, once each: the reference
 * transaction's and those done only in another transaction, each followed by
 * the steps of its sub-process's chapter. A hidden step is left out with
 * everything under it. A step is not checked while no time of it was changed
 * or marked as checked (contract C28).
 */

const RunsModel = require("./runs-model.js");
const SPM = require("./sub-process-maps.js");
const StepFlow = require("./step-flow.js");

/* The name + Step and + Add step give a new step ("Step 12", steps-view.js
   nextStepName): no name of its own. The checklist's Write the steps reads
   the same pattern (checklist.js). */
const NUMBERED_STEP = /^Step (\d+)$/;

/* The order of the entries, as a person reads them. */
const KEYS = ["drafts", "names", "descriptions", "pictures", "systems", "conditions", "document", "asis"];

function _text(v) { return typeof v === "string" ? v.trim() : ""; }

function _plural(n, one, many) { return n + " " + (n === 1 ? one : many); }

/* A step's name as the list shows it. */
function _nameOf(step) { return _text(step && step.name) || "Unnamed step"; }

/* The first three names, then "and N more". */
function _names(steps) {
  const shown = steps.slice(0, 3).map(_nameOf).join(", ");
  return steps.length > 3 ? shown + " and " + (steps.length - 3) + " more" : shown;
}

/* Whether a step has no name of its own: empty, or the one + Step gives. */
function hasNoOwnName(step) {
  const name = _text(step && step.name);
  return !name || NUMBERED_STEP.test(name);
}

/* The steps the PDD prints, in its reading order (sub-process-maps.js
   printedSteps), each with whether the reference transaction did it. */
function _printed(runs, reference) {
  const t = runs.indexOf(reference);
  const steps = (r) => (Array.isArray(r.visible) ? r.visible : r.members) || [];
  // A reference that is none of `runs` is read alone.
  const list = t >= 0 ? runs.map(steps) : [steps(reference)];
  const ref = Math.max(t, 0);
  return SPM.printedSteps(list, ref).map((e) => ({ step: e.step, own: e.transaction === ref }));
}

/* The steps the PDD prints that nobody has checked (contract C28), in its
   order, each once. `reference`: the transaction read first. */
function uncheckedSteps(annotations, runs, reference) {
  if (!reference) return [];
  const checked = RunsModel.checkedTest((annotations && annotations.steps) || []);
  return _printed(runs || [], reference).map((e) => e.step).filter((s) => !checked(s));
}

/**
 * What a reader of the next version will miss, in the order a person reads
 * it; each entry only when its count is above zero.
 *
 * @param {object} project
 *   annotations: annotations.json (its steps and pattern_run);
 *   runs: the transactions as RunsModel.buildRuns gives them;
 *   reference: the reference transaction (one of `runs`); when absent it is
 *     read from the annotations (RunsModel.patternRun).
 * @param {object} lookups
 *   shotCount(step): how many screenshots the step shows (the step card's
 *     count, analyst-ui.js shotsOf);
 *   systemOf(step): the system the step is done in, "" when none is known
 *     (system-names.js whereOfStep);
 *   isNarration(step): true when the step's description is only the
 *     recorder's narration (step-facts.js isDraftedDescription);
 *   libraryDescription(step): the description of the library activity the
 *     step is, which the PDD prints where the analyst wrote none (contract
 *     C21), "" when there is none;
 *   document: the document's status ({ missing: [labels], firstEmpty: key },
 *     checklist.js documentStatus);
 *   asIsStale: true while the As-Is map the PDD prints was made before the
 *     steps changed (asis-freshness.js chosenAsIsStale).
 * @returns {Array<{key, count, text, stepIds, lead}>} `stepIds`: the steps
 *   of an entry about steps; `lead` is where the entry
 *   leads: { kind: "step", stepId } (the entry's first step),
 *   { kind: "document", field } (the first empty field) or { kind: "map" }.
 *   A step is counted under every lack it has (a draft without a
 *   description is under `drafts` and `descriptions`). A sub-process that
 *   only groups steps (`group: true`) is not asked for a picture or a system:
 *   the PDD prints neither for it.
 */
function missing(project, lookups) {
  const p = project || {};
  const look = lookups || {};
  const anno = p.annotations || {};
  const runs = Array.isArray(p.runs) ? p.runs : [];
  const reference = p.reference !== undefined ? p.reference : RunsModel.patternRun(anno, runs).run;
  const printed = reference ? _printed(runs, reference) : [];
  const steps = printed.map((e) => e.step);
  const shotCount = typeof look.shotCount === "function" ? look.shotCount : () => 0;
  const systemOf = typeof look.systemOf === "function" ? look.systemOf : () => "";
  const isNarration = typeof look.isNarration === "function" ? look.isNarration : () => false;
  const libraryDescription = typeof look.libraryDescription === "function" ? look.libraryDescription : () => "";
  const asked = (s) => s.group !== true;

  const drafts = uncheckedSteps(anno, runs, reference);
  const names = steps.filter(hasNoOwnName);
  const descriptions = steps.filter((s) => (!_text(s.description) || !!isNarration(s)) && !_text(libraryDescription(s)));
  const pictures = steps.filter((s) => asked(s) && !(Number(shotCount(s)) > 0));
  const systems = steps.filter((s) => asked(s) && !_text(systemOf(s)));
  const conditions = steps.filter((s) => StepFlow.links(s).some((l) => l.always !== true && !_text(l.when)));
  const doc = look.document || {};
  const docMissing = Array.isArray(doc.missing) ? doc.missing : [];

  const out = [];
  const stepEntry = (key, list, text) => {
    if (list.length) out.push({ key, count: list.length, text, stepIds: list.map((s) => s.step_id), lead: { kind: "step", stepId: list[0].step_id } });
  };
  const n = (list, one, many) => _plural(list.length, one, many);
  stepEntry("drafts", drafts, drafts.length === 1 ? "1 step has not been checked."
    : drafts.length + " steps have not been checked.");
  stepEntry("names", names, n(names, "step has no name of its own", "steps have no name of their own") + ": " + _names(names) + ".");
  stepEntry("descriptions", descriptions, n(descriptions, "step has", "steps have") + " no description: " + _names(descriptions) + ".");
  stepEntry("pictures", pictures, n(pictures, "step has", "steps have") + " no picture: " + _names(pictures) + ".");
  stepEntry("systems", systems, n(systems, "step has", "steps have") + " no system: " + _names(systems) + ".");
  stepEntry("conditions", conditions, (conditions.length === 1 ? "1 decision does not say when: "
    : conditions.length + " decisions do not say when: ") + _names(conditions) + ".");
  if (docMissing.length) {
    out.push({ key: "document", count: docMissing.length,
      text: _plural(docMissing.length, "document field is empty", "document fields are empty") + ": " + docMissing.join(", ") + ".",
      lead: { kind: "document", field: doc.firstEmpty || null } });
  }
  if (look.asIsStale) {
    out.push({ key: "asis", count: 1, text: "The PDD prints an edited map made before the steps changed.", lead: { kind: "map" } });
  }
  return out;
}

/* "A reader of version 2 will miss:" (the Hand off... dialog's line). */
function dialogLead(version) {
  return "A reader of version " + version + " will miss:";
}

module.exports = { missing, uncheckedSteps, hasNoOwnName, dialogLead, NUMBERED_STEP, KEYS };
