"use strict";

/*
 * map-links.js: what the drawing of the process map is made of, read from its
 * elements: the box of a step (elementAction: its name, and the level it is
 * on), the labels over and under the boxes, a step's notes, and the project's
 * own level for the names read on the map (projectPath). Contract C19: a map
 * with sub-processes has a plane per sub-process (map-planes.js), whose ids
 * carry a prefix ("Sub2_"), so a label is known by its id without it.
 * Pure: no DOM and no bpmn-js. An element is a bpmn-js diagram element (or a
 * business object), and its type is matched with is(), as bpmn-js matches it,
 * so a plain task, a manual task and a user task are all tasks.
 */

const { mapNodeLabel } = require("./process-map-levels.js");
const SPM = require("./sub-process-maps.js");
const Planes = require("./map-planes.js");

/* A system label the pipeline writes (2.0.1): above a task, or the one label
   of a map done in one system; and (C25) a Done by label: under a task, or
   the one label of a map done by one role or person. */
const SYSTEM_ID = /^TextAnnotation_(?:system|doneby)(?:_\d+)?$/;
/* The id the pipeline gives the text annotation of a step's notes (C18,
   mining.py: TextAnnotation_1, TextAnnotation_2, ...; in a sub-process's
   plane with its prefix). One the analyst draws in the map editor
   gets bpmn-js's own id. */
const NOTE_ID = /^TextAnnotation_\d+$/;

/* bpmn-js's is(): the element's business object is an instance of `type`. */
function is(element, type) {
  const bo = (element && element.businessObject) || element;
  return !!(bo && typeof bo.$instanceOf === "function" && bo.$instanceOf(type));
}

function _bo(element) {
  return (element && element.businessObject) || element || {};
}

/* A text as one line, its whitespace collapsed ("" for a non string). */
function _line(v) {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
}

/* A system label (2.0.1) or a Done by label (C25): part of the picture,
   never a link. The analyst changes it by typing in the map editor. */
function isSystemLabel(element) {
  return is(element, "bpmn:TextAnnotation") && SYSTEM_ID.test(Planes.baseId(_bo(element).id));
}

/* A step's notes on the map (C18): the text annotation the pipeline wrote
   for them, never one the analyst drew in the editor. Lane
   FX2: the PDD's pictures of the maps leave these out, with the lines that
   join them to their tasks (refmap-ui.js), since notes stay in the app. */
function isStepNote(element) {
  return is(element, "bpmn:TextAnnotation") && NOTE_ID.test(Planes.baseId(_bo(element).id));
}

/* The root of a plane: bpmn-js draws a sub-process's map on a root whose
   business object is the sub-process ("<id>_plane"). A click there is a
   click on the canvas. */
function _isPlaneRoot(element) {
  const bo = _bo(element);
  if (!element || element === bo) return false;
  const di = element.di;
  if (di && typeof di.$instanceOf === "function" && di.$instanceOf("bpmndi:BPMNPlane")) return true;
  return typeof element.id === "string" && typeof bo.id === "string" && element.id === bo.id + "_plane";
}

/* The step's box `element` is: { kind: "task", name, path }, `path` the names
   of the sub-processes around it ([] on the main map); a collapsed
   sub-process is one too, at the level it is drawn on. null for everything
   else (a label, a flow, an event, a gateway, the canvas). */
function elementAction(element) {
  if (!element || _isPlaneRoot(element)) return null;
  const bo = _bo(element);
  if (!is(element, "bpmn:Task") && !is(element, "bpmn:SubProcess")) return null;
  return { kind: "task", name: _line(bo.name), path: Planes.levelOf(bo) };
}

/* The project's level for a path of names read on the map (the names
   of the sub-processes around a task, or the path of a plane): at each
   level, the node of a visible step there that is a sub-process and whose
   node is the name, whitespace collapsed on both sides; null when a name is
   no sub-process of the project at its level (one added or renamed in the
   editor, or dissolved since the copy was made). `transactions`: each
   transaction's main-level steps (sub-process-maps.js). */
function projectPath(names, transactions) {
  const out = [];
  for (const name of Array.isArray(names) ? names : []) {
    const want = _line(name);
    let hit = null;
    for (const v of SPM.levelVisits(transactions, out)) {
      const st = v.visible.find((s) => SPM.isSubProcess(s) && _line(mapNodeLabel(s)) === want);
      if (st) { hit = mapNodeLabel(st); break; }
    }
    if (hit == null) return null;
    out.push(hit);
  }
  return out;
}

module.exports = { is, isSystemLabel, isStepNote, elementAction, projectPath };
