/*
 * refmap-ui.js: the edited maps (the ADR-0019 reference maps): the To-Be map
 * and its gallery, the full-screen editor, and the PDD's picture bridge.
 *
 * Since ADR-0031 the process map is the steps (views/process-map.js), so the
 * one map edited apart from them is the To-Be map: a copy of the process map
 * with the analyst's changes drawn on it. An As-Is copy made before that stays
 * readable (it opens read only) and stays the PDD's map until the analyst
 * chooses the process map again (the line over the map, #map-view-bar).
 *
 * Store logic lives in reference-maps.js (pure, testable). This module is the
 * thin renderer glue: it wires DOM by id, persists through the annotations
 * undo layer (Session.saveAnnotationsWithUndo, so every verb is Ctrl+Z-able),
 * and reuses the singleton bpmn-viewer in `editable` mode for the editor.
 * The map files it writes (a new copy, a duplicate, the editor's saves) are
 * reported to the save state in the top bar (save-state.js, channel "map").
 *
 * Draw the To-Be map copies process_map_step.bpmn, the map laid out for a
 * page, after an analysis when the steps changed since it was written (so the
 * copy carries the current step names, F1). The copy is kept at its first
 * change (in the map, its name or its role): leaving the editor without one
 * keeps nothing, no row and no file (lane MV). A copy never follows the steps
 * afterwards; the PDD's caption says it is hand-edited
 * (pdd_export._write_tobe_map).
 */

"use strict";

const State = require("./state.js");
const Session = require("./session.js");
const RefStore = require("./reference-maps.js");
const PdtBpmn = require("./bpmn-viewer.js");
const MapLinks = require("./map-links.js");
const Planes = require("./map-planes.js");
const SaveState = require("./save-state.js");
const AsIsFresh = require("./asis-freshness.js");
const RO = require("./read-only.js");
const { toast, escapeHtml } = require("./dom.js");
const { confirmModal } = require("./modals.js");
const { TextWrapModule } = require("./bpmn-text-wrap.js");

let _deps = {};
let _editingId = null;
let _forking = false;
const $ = (id) => document.getElementById(id);

const esc = escapeHtml;   // shared escaper (deduped from dom.js)
function fmtDate(iso) {
  if (!iso) return "";
  try { return new Date(iso).toLocaleString(); } catch (_) { return String(iso); }
}
function session() { return State.getSession(); }

/* ---- the step map's freshness --------------------------------------------- */
/* process_map_step.bpmn is current when it is newer than annotations.json.
   A write that changes only the edited maps (a copy kept, renamed, given a
   role, duplicated, deleted) or the analysis's own rewrite of
   annotations.json for the PDD leaves it current: such a write marks the
   annotations.json it left as current (_current), so no analysis follows it.
   Any other write gives annotations.json another time, which the mark does
   not name. */
let _current = null;   // { folder, mtime }: annotations.json at that time is current for the map
function _fileMtime(p) {
  if (!p) return null;
  try { return require("node:fs").statSync(p).mtimeMs; } catch (_) { return null; }
}
function _annoMtime(folder) {
  return folder ? _fileMtime(require("node:path").join(folder, "annotations.json")) : null;
}
function _markCurrent(s) {
  if (s && s.sessionFolder) _current = { folder: s.sessionFolder, mtime: _annoMtime(s.sessionFolder) };
}
/* Whether process_map_step.bpmn (`srcPath`) needs an analysis before it is
   printed, exported or copied: missing, or older than annotations.json. Never in a
   hand-off opened read only (lane HV): it shows the map it came with. */
function _needsAnalyze(s, srcPath) {
  if (RO.isReadOnly(s)) return false;
  const bpmnMs = _fileMtime(srcPath);
  if (bpmnMs == null) return true;
  const annoMs = s ? _annoMtime(s.sessionFolder) : null;
  if (annoMs == null || annoMs <= bpmnMs) return false;
  return !(_current && _current.folder === s.sessionFolder && _current.mtime === annoMs);
}
function _stepMapCurrent(s) {
  const src = _deps.sourceBpmnPath ? _deps.sourceBpmnPath() : null;
  return !!(s && src && !_needsAnalyze(s, src));
}
/* Run `write`, a write of annotations.json that leaves the steps as they
   are (the analysis that writes the PDD, renderer.js), and keep the step map
   current when it was. */
async function keepingStepMapCurrent(write) {
  const s = session();
  const was = _stepMapCurrent(s);
  const out = await write();
  const now = session();
  if (was && now && s && now.sessionFolder === s.sessionFolder) _markCurrent(now);
  return out;
}

/* The edited maps' own saves: they change no step, so a step map current
   before stays current. */
async function persist(label) {
  const s = session();
  if (!s) return;
  const was = _stepMapCurrent(s);
  await Session.saveAnnotationsWithUndo(s.annotations, label);
  if (was) _markCurrent(s);
}

/* A write of a map file of the project at `folder`, reported to the save
   state like every write of the project: { phase: "start" }, then
   { phase: "end", ok, error, code }. */
function _mapReport(folder) {
  return (evt) => SaveState.noteWrite(Object.assign({ folder, channel: "map" }, evt));
}
/* Run `write` (a new copy, a duplicate) with its report; a failure is
   reported and thrown on to the act, which says it. */
function _writeMap(folder, write) {
  const report = _mapReport(folder);
  report({ phase: "start" });
  try {
    const out = write();
    report({ phase: "end", ok: true, error: null, code: null });
    return out;
  } catch (e) {
    report({ phase: "end", ok: false, error: (e && e.message) || String(e), code: (e && e.code) || null });
    throw e;
  }
}

/* The copy chosen as the PDD's As-Is map, when its file is on disk (the
   checklist's As-Is stage asks the same, checklist.js pathState). */
function _asIsMap(s) {
  const e = s ? RefStore.pddPick(s.annotations, "as_is") : null;
  return e && RefStore.fileExists(s.sessionFolder, e) ? e : null;
}

/* ---- drift -------------------------------------------------------------- */
/* Whether a copy was made before the steps changed (asis-freshness.js): a
   copy that kept the signature of the maps its steps drew compares it with
   the steps now, at once; an older copy compares the process of
   process_map_step.bpmn with the one it was copied from (so an analysis
   that only writes the same map in another order says nothing), once the
   steps are analyzed. A copy made from another map than the step map (the
   activity-level map of old) claims no drift. */
function driftFor(map) {
  return AsIsFresh.copyPredatesLabels(session(), map) ? "labels" : AsIsFresh.copyStale(session(), map);
}

/* ---- Draw the To-Be map ---------------------------------------------------- */
/* One button: it draws the To-Be map while the PDD has none, and opens the one
   it has. While there is no process map to copy (checklist.js mapLockHtml: no
   transaction marked, a failed check; or no transaction has a step) it is
   disabled with the reason in its title. */
const DRAW_TOBE = "Draw the To-Be map";
const EDIT_TOBE = "Edit the To-Be map";
const WITHHELD_TO_EDIT = "There is no process map to copy yet: mark the transactions first.";
const NO_STEPS_TO_EDIT = "There is no process map to copy yet: add steps first.";
function _hasSteps() {
  return !_deps.hasSteps || !!_deps.hasSteps();
}
/* The To-Be map the PDD prints, when its file is on disk. */
function _toBeMap(s) {
  const e = s ? RefStore.pddPick(s.annotations, "to_be") : null;
  return e && RefStore.fileExists(s.sessionFolder, e) ? e : null;
}
/* Why the act cannot copy the map now, or "". The lock is required lazily:
   the Document requires this module. */
function _forkBlocker(s) {
  if (!s) return "";
  if (require("./checklist.js").mapLockHtml(s.analysis)) return WITHHELD_TO_EDIT;
  return _hasSteps() ? "" : NO_STEPS_TO_EDIT;
}
function syncForkButton() {
  const btn = $("btn-fork-refmap");
  if (!btn || _forking) return;
  const has = !!_toBeMap(session());
  const why = has ? "" : _forkBlocker(session());
  btn.disabled = !!why;
  btn.removeAttribute("aria-busy");
  btn.textContent = has ? EDIT_TOBE : DRAW_TOBE;
  btn.title = why || (has ? "Open the To-Be map in the editor." : "Copy the process map into the editor and draw how it should be.");
}
function _setForkBusy() {
  const btn = $("btn-fork-refmap");
  if (!btn) return;
  btn.disabled = true;
  btn.setAttribute("aria-busy", "true");
  btn.textContent = "Updating the map...";
  btn.title = "Analyzing the project first";
}

/* ---- What the PDD prints, over the map ------------------------------------- */
/* Shown while the PDD prints an As-Is copy instead of the process map on
   screen: the copy opens read only, and one click prints the process map
   again (undoable; the copy stays in Edited maps). */
function syncMapBar() {
  const bar = $("map-view-bar");
  if (!bar) return;
  const s = session();
  const e = _asIsMap(s);
  bar.hidden = !e;
  if (!e) { bar.innerHTML = ""; return; }
  bar.innerHTML = "<span>" + esc('The PDD prints your edited map "' + (e.name || "As-Is map") + '", not this one' +
    (driftFor(e) ? ". The steps changed after it was made." : ".")) + "</span>" +
    '<button type="button" class="link-btn" id="btn-map-open-asis" title="Open the edited map to read it.">Open the edited map</button>' +
    '<button type="button" class="link-btn" id="btn-map-print-process" title="The PDD prints the process map again. Your edited map stays in the project.">Print the process map instead</button>';
  $("btn-map-open-asis").addEventListener("click", () => openEditor(e.map_id));
  $("btn-map-print-process").addEventListener("click", () => onRowPdd(e.map_id, ""));
}

/* ---- gallery ------------------------------------------------------------ */
function refresh() {
  const s = session();
  const maps = s ? RefStore.list(s.annotations) : [];
  syncForkButton();
  syncMapBar();
  const countEl = $("refmap-count");
  if (countEl) countEl.textContent = maps.length ? "(" + maps.length + ")" : "";
  const listEl = $("refmap-list");
  if (!listEl) return;
  // The list and its button are there once there is an edited map.
  const toggle = $("btn-toggle-refmaps");
  if (toggle) toggle.hidden = !maps.length;
  if (!maps.length) {
    listEl.innerHTML = "";
    _hideGallery();
    return;
  }
  listEl.innerHTML = maps.map((m) => rowHtml(m, s)).join("");
  listEl.querySelectorAll("[data-rm-act]").forEach((btn) => {
    btn.addEventListener("click", () =>
      onRowAction(btn.getAttribute("data-rm-act"), btn.getAttribute("data-rm-id")));
  });
  listEl.querySelectorAll("[data-rm-pdd]").forEach((sel) => {
    sel.addEventListener("change", () => onRowPdd(sel.getAttribute("data-rm-pdd"), sel.value));
  });
}

/* An As-Is copy (made before ADR-0031): read only, and the only kind that can
   be the PDD's As-Is map. */
function _isAsIs(m) { return !!m && (m.kind === "as_is" || m.pdd_role === "as_is"); }

/* One row, one line (P2.5): the name, the date it was made, the one role
   control ("Use in PDD as"), and the verbs. */
function rowHtml(m, s) {
  const missing = !RefStore.fileExists(s.sessionFolder, m);
  const stale = !missing && driftFor(m);
  const date = fmtDate(m.forked_at);
  const pddOpt = (val, lbl) =>
    '<option value="' + val + '"' + (((m.pdd_role || "") === val) ? " selected" : "") + ">" + lbl + "</option>";
  const actions = missing
    ? '<button type="button" class="tool-btn danger" data-rm-act="del" data-rm-id="' + esc(m.map_id) + '">Remove entry</button>'
    : (
      '<label class="refmap-bar-lbl">Use in PDD as ' +
        '<select class="map-status-select" data-rm-pdd="' + esc(m.map_id) + '">' +
          pddOpt("", "None") + (_isAsIs(m) ? pddOpt("as_is", "As-Is map") : pddOpt("to_be", "To-Be map")) +
        "</select></label>" +
      '<button type="button" class="tool-btn" data-rm-act="edit" data-rm-id="' + esc(m.map_id) + '">' + (_isAsIs(m) ? "Open" : "Edit") + "</button>" +
      (_isAsIs(m) ? "" : '<button type="button" class="tool-btn" data-rm-act="dup" data-rm-id="' + esc(m.map_id) + '" title="Copy this map">Duplicate</button>') +
      '<button type="button" class="tool-btn danger" data-rm-act="del" data-rm-id="' + esc(m.map_id) + '">Delete</button>'
    );
  return (
    '<li class="refmap-row' + (missing ? " missing" : "") + '">' +
      '<div class="refmap-row-main">' +
        '<span class="refmap-row-name">' + esc(m.name) + "</span>" +
        (date ? '<span class="refmap-row-date">' + esc(date) + "</span>" : "") +
        (stale ? '<span class="refmap-drift-chip" title="The process map changed after this copy was made. This copy is unchanged.">process map changed</span>' : "") +
        (missing ? '<span class="refmap-missing-chip" title="This map\'s file is gone: remove the entry.">⚠ file missing</span>' : "") +
      "</div>" +
      '<div class="refmap-row-actions">' + actions + "</div>" +
    "</li>"
  );
}

async function onRowAction(act, id) {
  const s = session();
  if (!s || RO.isReadOnly(s)) return;
  if (act === "edit") { openEditor(id); return; }
  if (act === "dup") {
    const src = RefStore.find(s.annotations, id);
    if (!src) return;
    try {
      _writeMap(s.sessionFolder, () =>
        RefStore.duplicate({ sessionFolder: s.sessionFolder, anno: s.annotations, srcEntry: src, nowIso: new Date().toISOString() }));
    } catch (e) {
      toast("The map was not duplicated: " + ((e && e.message) || e), "error");
      return;
    }
    await persist("Duplicate map");
    refresh();
    return;
  }
  if (act === "del") {
    const e = RefStore.find(s.annotations, id);
    if (!e) return;
    // Lane CC: the save takes its file out of derived_maps/ too, and Ctrl+Z
    // brings both back (analyst-files.js).
    const ok = await confirmModal({
      title: "Delete this map?",
      message: 'The map "' + (e.name || "") + '" leaves this project, with its file in the project folder.',
      detail: "Ctrl+Z brings both back.",
      okLabel: "Delete map",
      danger: true,
    });
    if (!ok || session() !== s) return;
    RefStore.destroy({ sessionFolder: s.sessionFolder, anno: s.annotations, id });
    await persist("Delete map");
    if (_editingId === id) closeEditor();
    refresh();
    return;
  }
}

async function onRowPdd(id, role) {
  const s = session();
  if (!s || RO.isReadOnly(s)) return;
  RefStore.setRole(s.annotations, id, role || null);
  await persist("Set PDD role");
  refresh();
  if (_editingId === id) { const sel = $("refmap-editor-pdd"); if (sel) sel.value = role || ""; }
  toast(role ? ("Will embed in the PDD as the " + (role === "as_is" ? "As-Is" : "To-Be") + " map.") : "Removed from the PDD.", "info");
}

/* ---- fork --------------------------------------------------------------- */
/* The copy is made from the step-level BPMN the pipeline writes on every
   analysis (process_map_step.bpmn). When annotations.json is newer than it (a
   rename, a merge since) or it is missing, the project is analyzed first
   (_needsAnalyze, above): the copy then carries the current step names (F1).
   The button is busy meanwhile. A failure is said, never a silent no-op.
   The copy opens in the editor unsaved and is kept at its first change
   (lane MV, _keepCopy): leaving without a change keeps nothing. */

/* The editing of a new copy: { folder, entry, xml, label, kept, touched }.
   `entry` is its row, written with its file at the first change; `touched`:
   its name or role was changed in the editor. */
let _edit = null;

async function onFork() {
  const s = session();
  if (!s || !s.sessionFolder) { toast("Open a project first.", "error"); return; }
  // Lane HV: no map is copied or edited in a hand-off opened read only.
  if (RO.isReadOnly(s)) return;
  if (_forking) return;
  const has = _toBeMap(s);
  if (has) { await openEditor(has.map_id); return; }
  // No transaction marked, a failed check, or no step: no map to copy, said
  // at once, with no analysis.
  const why = _forkBlocker(s);
  if (why) { toast(why, "error"); return; }
  const fs = require("node:fs");
  let srcPath = _deps.sourceBpmnPath ? _deps.sourceBpmnPath() : null;
  if (srcPath && _deps.analyze && _needsAnalyze(session(), srcPath)) {
    _forking = true;
    _setForkBusy();
    let analyzed = false;
    try { analyzed = await _deps.analyze(); }
    finally { _forking = false; syncForkButton(); }
    if (!analyzed) return;   // the analysis said why (its log and toast)
    srcPath = _deps.sourceBpmnPath ? _deps.sourceBpmnPath() : null;
  }
  const cur = session();
  if (!cur || !srcPath || !fs.existsSync(srcPath)) {
    toast("There is no process map to copy: the analysis drew none for these transactions.", "error");
    return;
  }
  let xml = null;
  try { xml = fs.readFileSync(srcPath, "utf-8"); } catch (e) {
    toast("Could not read the process map file: " + ((e && e.message) || e), "error");
    return;
  }
  const made = {
    xml, source: { notation: "bpmn", level: "step", scope: null }, sourceBpmnPath: srcPath,
    name: "To-Be map", kind: "to_be", nowIso: new Date().toISOString(),
    // Lane FX2: the maps the steps draw now, so the copy says when the
    // steps change after it (asis-freshness.js).
    stepsSig: AsIsFresh.stepsMapSignature(cur.annotations, cur.stats),
  };
  const entry = RefStore.forkEntry(made);
  entry.pdd_role = "to_be";
  _edit = { folder: cur.sessionFolder, entry, xml, label: "Draw the To-Be map", kept: false, touched: false };
  await _openEditorOn(cur, entry, xml);
}

/* The new copy's first change keeps it: its file (the process map as it was
   copied; the editor writes the change over it a moment later), its row,
   its role, and one undo entry. */
async function _keepCopy() {
  const t = _edit;
  if (!t || t.kept) return;
  const s = session();
  if (!s || s.sessionFolder !== t.folder) return;
  t.kept = true;
  try {
    _writeMap(t.folder, () => RefStore.writeBpmn(t.folder, t.entry, t.xml));
  } catch (e) {
    t.kept = false;
    toast("The map was not copied: " + ((e && e.message) || e), "error");
    return;
  }
  RefStore.upsert(s.annotations, t.entry);
  if (t.entry.pdd_role) RefStore.setRole(s.annotations, t.entry.map_id, t.entry.pdd_role);
  try { await persist(t.label); } catch (_) { /* the save said why; the next save writes it */ }
}

/* A new copy kept at its first change whose changes were all undone before
   the editor closed keeps nothing either: its keeping is taken back (its
   undo entry, its row, its file). When something else was saved since (its
   undo entry is not the last), it stays, since taking it back would undo
   that too. */
async function _takeBack(t) {
  const s = session();
  if (!s || s.sessionFolder !== t.folder) return false;
  const entry = RefStore.find(s.annotations, t.entry.map_id);
  if (!entry) return false;
  const last = State.popUndo(t.folder);
  if (!last || last.label !== t.label) { if (last) State.pushUndo(last); return false; }
  const was = _stepMapCurrent(s);
  RefStore.remove(s.annotations, entry.map_id);
  RefStore.deleteBpmn(t.folder, entry);
  try { await Session.saveAnnotationsDirect(s.annotations, "the unchanged copy removed"); }
  catch (_) { /* the save said why; the next save writes it */ }
  if (was) _markCurrent(s);
  return true;
}

/* ---- editor overlay ----------------------------------------------------- */
const { holdFocus } = require("./modals.js");
let _releaseEditorFocus = null;
/* Open a copy that is kept (the To-Be map, a gallery row); an As-Is copy
   opens read only. */
async function openEditor(id) {
  const s = session();
  if (!s || RO.isReadOnly(s)) return;
  const e = RefStore.find(s.annotations, id);
  if (!e) return;
  if (!RefStore.fileExists(s.sessionFolder, e)) {
    toast("This map's file is missing: remove the entry in Edited maps.", "error");
    return;
  }
  _edit = null;
  await _openEditorOn(s, e, null);
}
/* The editor overlay on `entry`: its file, or `xml` for a new copy whose
   file is written at its first change. */
async function _openEditorOn(s, entry, xml) {
  _editingId = entry.map_id;
  const full = RefStore.absPath(s.sessionFolder, entry);
  const nameInput = $("refmap-editor-name");
  const pddSel = $("refmap-editor-pdd");
  const readOnly = _isAsIs(entry);
  if (nameInput) { nameInput.value = entry.name || ""; nameInput.readOnly = readOnly; }
  if (pddSel) {
    for (const o of pddSel.options) o.hidden = o.disabled = o.value !== "" && (o.value === "as_is") !== readOnly;
    pddSel.value = entry.pdd_role || "";
  }
  const overlay = $("refmap-editor-overlay");
  if (overlay) {
    const was = overlay.style.display !== "none";
    overlay.style.display = "";
    // Lane A-2: the editor keeps the keyboard (modals.js holdFocus): Tab
    // stays inside it, and closing it gives the focus back to what opened
    // it. The focus starts on the editor itself, not in its name field, so
    // the map's own Ctrl+Z and Ctrl+Y answer at once.
    if (!was || !_releaseEditorFocus) {
      if (_releaseEditorFocus) _releaseEditorFocus();
      _releaseEditorFocus = holdFocus(overlay);
      overlay.focus();
    }
  }
  const host = $("refmap-editor-host");
  if (!host) return;
  try {
    // Its saves report to the save state in the top bar; a new copy is kept
    // at its first change.
    await PdtBpmn.render(host, full, {
      editable: !readOnly, report: _mapReport(s.sessionFolder),
      xml: xml == null ? undefined : xml,
      onChange: () => { _keepCopy().catch((e) => console.error("[refmap-ui] the new copy was not kept:", e)); },
    });
    setTimeout(() => { try { PdtBpmn.fit && PdtBpmn.fit(); } catch (_) {} }, 60);
  } catch (err) {
    toast("Could not open the map: " + ((err && err.message) || err), "error");
  }
}
async function closeEditor() {
  const overlay = $("refmap-editor-overlay");
  if (overlay) overlay.style.display = "none";
  if (_releaseEditorFocus) { const release = _releaseEditorFocus; _releaseEditorFocus = null; release(); }
  // Ctrl+Z and Ctrl+Y are the viewer's again (bpmn-viewer.js bound them to
  // the map while the editor showed).
  PdtBpmn.unbindKeys();
  _editingId = null;
  const t = _edit;
  _edit = null;
  // An edit still waiting for its delayed write is written first, so the
  // map drawn from the file shows it.
  await PdtBpmn.flush();
  if (t && t.kept) {
    // A new copy: kept when it differs from the process map (or was named
    // or given a role); one whose changes were all undone is taken back.
    const dropped = !t.touched && !(await PdtBpmn.changed()) && await _takeBack(t);
    if (!dropped) _showGallery(true);
  }
  // A new copy never changed left nothing: no row, no file.
  refresh();
}
async function onEditorField(which) {
  const s = session();
  if (!s || !_editingId) return;
  const t = _edit && _edit.entry.map_id === _editingId ? _edit : null;
  if (t) t.touched = true;
  if (t && !t.kept) {
    // A name or a role given to a new copy keeps it, with them.
    if (which === "name") {
      const v = (($("refmap-editor-name") || {}).value || "").trim();
      if (v) t.entry.name = v;
    } else if (which === "pdd") {
      const v = ($("refmap-editor-pdd") || {}).value || null;
      t.entry.pdd_role = v;
      if (v) t.entry.kind = v;
    }
    await _keepCopy();
    refresh();
    return;
  }
  if (which === "name") {
    const v = ($("refmap-editor-name") || {}).value || "";
    RefStore.rename(s.annotations, _editingId, v);
    await persist("Rename map");
  } else if (which === "pdd") {
    const v = ($("refmap-editor-pdd") || {}).value;
    RefStore.setRole(s.annotations, _editingId, v || null);
    await persist("Set PDD role");
  }
  refresh();
}

/* ---- PDD image bridge ---------------------------------------------------
   Render the maps selected for the PDD (pdd_role) to PNG data URLs the export
   path writes to tmp and passes as --pdd-map-image / --pdd-tobe-image (C19:
   and the sub-processes' maps, renderPlanesToPng, in the manifest passed as
   --pdd-map-images). Uses a throwaway off-screen bpmn-js so it never disturbs
   the live/editor viewer. */
async function renderPddMaps() {
  const out = { asis: null, tobe: null };
  const s = session();
  if (!s) return out;
  const asis = RefStore.pddPick(s.annotations, "as_is");
  const tobe = RefStore.pddPick(s.annotations, "to_be");
  if (asis) out.asis = await renderEntryToPng(s.sessionFolder, asis);
  if (tobe) out.tobe = await renderEntryToPng(s.sessionFolder, tobe);
  return out;
}
async function renderEntryToPng(sessionFolder, entry) {
  return renderBpmnToPng(RefStore.readBpmn(sessionFolder, entry));
}
/* A picture the PDD prints leaves the steps' notes out (lane FX2): the note
   dialog promises that notes stay in the app. The Map on screen, Export's
   map image and the BPMN file keep them. */
const PDD_PICTURE = { withoutNotes: true };
/* A BPMN diagram drawn by an off-screen bpmn-js and saved as a PNG data URL,
   or null. The one renderer of the PDD's map images: the As-Is and To-Be
   copies above, and (AD-28) the map from the runs, process_map_step.bpmn,
   when no As-Is copy exists (renderer.js exportArtifact). Export, Process
   map (image) saves the SVG the same renderer draws (xmlToSvg, renderer.js
   exportMapSvg), with the notes the PDD's picture leaves out. */
async function renderBpmnToPng(xml) {
  if (!xml) return null;
  const svg = (await _drawPlanes(xml, [[]], PDD_PICTURE)).maps[0].svg;
  if (!svg) return null;
  try { return await svgToPng(svg); } catch (_) { return null; }
}
/* The main map of a BPMN diagram as SVG, or null. */
function xmlToSvg(xml) {
  return _drawPlanes(xml, [[]]).then((r) => r.maps[0].svg);
}
/* The steps' notes (map-links.isStepNote) and the lines that join them to
   their tasks, taken off a drawn diagram: its picture then shows neither.
   Only the drawing changes; the diagram's file is not touched. */
function _dropNotes(v) {
  const canvas = v.get("canvas");
  for (const note of v.get("elementRegistry").filter((el) => MapLinks.isStepNote(el) && !el.labelTarget)) {
    for (const line of [...(note.incoming || []), ...(note.outgoing || [])]) {
      try { canvas.removeConnection(line); } catch (_) { /* already gone */ }
    }
    try { canvas.removeShape(note); } catch (_) { /* already gone */ }
  }
}

/* Contract C19: the maps of one BPMN diagram (its planes, map-planes.js),
   drawn by one off-screen bpmn-js and saved as SVG, the plane of each path of
   `paths` ([] the main map) in turn (saveSVG saves the plane shown):
   { drawn, maps: [{ svg, found }] }, found false for a map the file has no
   plane for; drawn false (and every svg null) when the file could not be
   drawn at all. `opts.withoutNotes` (the PDD's pictures, lane FX2): the
   steps' notes are left out of every plane. */
function _drawPlanes(xml, paths, opts) {
  const list = Array.isArray(paths) ? paths : [];
  const none = () => ({ drawn: false, maps: list.map(() => ({ svg: null, found: false })) });
  return new Promise((resolve) => {
    if (typeof BpmnJS === "undefined" || !xml) { resolve(none()); return; }
    const host = document.createElement("div");
    host.style.cssText = "position:absolute;left:-99999px;top:-99999px;width:1600px;height:1200px;";
    document.body.appendChild(host);
    // Lane FX3: names break between words, as on the Process page (bpmn-text-wrap.js).
    const v = new BpmnJS({ container: host, additionalModules: [TextWrapModule] });
    v.importXML(xml)
      .then(async () => {
        const canvas = v.get("canvas");
        const main = canvas.getRootElement();
        if (opts && opts.withoutNotes) _dropNotes(v);
        const maps = [];
        for (const p of list) {
          const sub = Array.isArray(p) && p.length > 0;
          const id = sub ? Planes.findPlane(v.getDefinitions(), p) : null;
          const root = !sub ? main : id ? canvas.findRoot(id + "_plane") : null;
          if (!root) { maps.push({ svg: null, found: false }); continue; }
          if (canvas.getRootElement() !== root) canvas.setRootElement(root);
          const { svg } = await v.saveSVG();
          maps.push({ svg: svg || null, found: true });
        }
        resolve({ drawn: true, maps });
      })
      .catch((e) => { console.error("[refmap-ui] a map could not be drawn:", e); resolve(none()); })
      .finally(() => { try { v.destroy(); } catch (_) {} host.remove(); });
  });
}
/* The maps at `paths` of one BPMN diagram as PNG data URLs (null for one it
   has no plane for, or that could not be drawn): the PDD's pictures of the
   sub-processes' maps (renderer.js exportArtifact), without the steps'
   notes. */
async function renderPlanesToPng(xml, paths) {
  const r = await _drawPlanes(xml, paths, PDD_PICTURE);
  const out = [];
  for (const m of r.maps) {
    let png = null;
    if (m.svg) { try { png = await svgToPng(m.svg); } catch (_) { png = null; } }
    out.push(png);
  }
  return out;
}
/* The maps at `paths` of one BPMN diagram as SVG, drawn as the PDD's
   pictures are (null for one it has no plane for): the Document page. */
async function renderPlanesToSvg(xml, paths) {
  return (await _drawPlanes(xml, paths, PDD_PICTURE)).maps.map((m) => m.svg);
}
/* The map at `path` of one BPMN diagram as SVG (Export, Process map
   (image)): { svg, missing }, missing when the file draws but has no plane
   for that map. */
async function renderPlaneToSvg(xml, path) {
  const r = await _drawPlanes(xml, [Array.isArray(path) ? path : []]);
  return { svg: r.maps[0].svg, missing: r.drawn && !r.maps[0].found };
}
function svgToPng(svg, scale) {
  scale = scale || 2;
  return new Promise((resolve, reject) => {
    // Ensure the SVG declares a size so the off-screen <img> has natural dims.
    let dimW = 1200, dimH = 800;
    const vb = /viewBox="[\d.\-]+ [\d.\-]+ ([\d.]+) ([\d.]+)"/.exec(svg);
    if (vb) { dimW = Math.ceil(parseFloat(vb[1])) || dimW; dimH = Math.ceil(parseFloat(vb[2])) || dimH; }
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || dimW;
      const h = img.naturalHeight || dimH;
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      try { ctx.drawImage(img, 0, 0, w, h); } catch (e) { URL.revokeObjectURL(url); reject(e); return; }
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}

function _hideGallery() {
  const panel = $("refmap-panel"), toggle = $("btn-toggle-refmaps");
  if (panel) panel.style.display = "none";
  if (toggle) toggle.setAttribute("aria-expanded", "false");
}

/* ---- gallery toggle ------------------------------------------------------ */
/* Show or hide the edited maps (collapsed by default). The toggle is its
   inverse: a click on a shown gallery hides it. */
function _showGallery(show) {
  const panel = $("refmap-panel");
  if (!panel) return;
  panel.style.display = show ? "" : "none";
  const toggle = $("btn-toggle-refmaps");
  if (toggle) toggle.setAttribute("aria-expanded", show ? "true" : "false");
  if (show) refresh();
}

/* ---- init --------------------------------------------------------------- */
/* deps = { sourceBpmnPath, analyze, hasSteps } (renderer.js): the step map's
   file; analyze resolves true when the project was analyzed and reloaded;
   hasSteps says whether a transaction has a visible step. */
function initRefmapUI(deps) {
  _deps = deps || {};
  const forkBtn = $("btn-fork-refmap");
  if (forkBtn) forkBtn.addEventListener("click", () => onFork());
  const toggle = $("btn-toggle-refmaps");
  if (toggle) toggle.addEventListener("click", () => {
    const panel = $("refmap-panel");
    if (!panel) return;
    _showGallery(panel.style.display === "none");
  });
  const closeBtn = $("btn-refmap-editor-close");
  if (closeBtn) closeBtn.addEventListener("click", () => closeEditor());
  const nameInput = $("refmap-editor-name");
  if (nameInput) nameInput.addEventListener("change", () => onEditorField("name"));
  const pddSel = $("refmap-editor-pdd");
  if (pddSel) pddSel.addEventListener("change", () => onEditorField("pdd"));
  // Esc closes the editor.
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && _editingId) { const o = $("refmap-editor-overlay"); if (o && o.style.display !== "none") closeEditor(); }
  });
}

module.exports = {
  initRefmapUI, refresh, renderPddMaps, showGallery: _showGallery,
  // The PDD export's map from the runs (renderer.js): the same renderer, and
  // the rule for when process_map_step.bpmn is older than the steps. Export,
  // Process map (image) saves the same drawing as SVG. C19: the maps of the
  // sub-processes, one plane each.
  renderBpmnToPng, renderPlanesToSvg, renderBpmnToSvg: xmlToSvg, needsAnalyze: _needsAnalyze,
  renderPlanesToPng, renderPlaneToSvg,
  // Lane MV: the PDD's own run keeps the step map current.
  keepingStepMapCurrent,
};
