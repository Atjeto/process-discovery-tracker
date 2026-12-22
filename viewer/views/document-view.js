"use strict";

/*
 * document-view.js: the Document page (contract C30, ADR-0032), the default
 * level of a project (its key stays "overview"). The PDD as it will print,
 * written in place:
 *   - in the middle the page itself: every section in the order of the Word
 *     file, from the PDD's own writer (document-draw.js), drawn again at
 *     every change. What the analyst writes is a field on it: the document's
 *     fields and each step's description. An empty one asks its question;
 *   - on the left the next act with its one button, the list of contents,
 *     which marks what is still empty and what is still to do on the steps,
 *     the map and the transactions, and the project's own card
 *     (project-card.js);
 *   - on the right, in a project with a transcript or an SME's answers, what
 *     belongs to the place being written (document-beside.js).
 * Until the project is analyzed (the analysis runs by itself, AD-22) the page
 * is one line that says where the analysis is, and the project's card.
 *
 * #ov-doc carries data-state ("writing", "written", "failed").
 */

const State = require("../state.js");
const { escapeHtml, escapeAttr, toast } = require("../dom.js");
const { persistAnnotations } = require("../session.js");
const SessionSummary = require("../session-summary.js");
const { pushRecent } = require("../recent.js");
const AnalystUI = require("./analyst-ui.js");
const RO = require("../read-only.js");
const Handoff = require("../handoff.js");
const Readiness = require("../readiness.js");
const SystemNames = require("../system-names.js");
const StepFacts = require("../step-facts.js");
const SmeGives = require("../sme-gives.js");
const Library = require("../library.js");
const Checklist = require("../checklist.js");
const DocumentDraw = require("../document-draw.js");
const Page = require("../document-page.js");
const Card = require("./project-card.js");
const Beside = require("./document-beside.js");
const { DOC_FIELDS, docValue, pathState } = Checklist;

const WRITING = "Writing the page...";
const FAILED = "The page could not be written: ";

/* ---- The next act ---------------------------------------------------------- */

function _level(name) {
  const btn = document.querySelector('.view-mode-btn[data-level="' + name + '"]');
  if (btn && !btn.classList.contains("active")) btn.click();
}

/* Switch to the Timeline, where the transactions are marked, with the pane's
   Steps tab on screen. Lazy require: flow-view requires this module at load. */
function openMarkersInFlow() {
  _level("flow");
  require("./flow-view.js").activateAnnoTab("markers");
  const panel = document.querySelector('.anno-panel[data-panel="markers"]');
  if (panel) panel.scrollIntoView({ block: "nearest" });
}

/* Land on the Process page with `stepId` selected, so the arrival reveals it
   (the same arrival "Open in Process" uses). */
function _openStepInSteps(stepId) {
  if (stepId) State.setSelectedStepId(stepId);
  _level("steps");
}

/* Do the project's next act: open the page it is done on, at its place. The
   top bar's button on every level and the one on this page. */
function goNext() {
  const sess = State.getSession();
  if (!sess) return;
  const state = pathState(sess);
  const act = Checklist.nextAct(state);
  switch (act.act || state.next) {
    // Where nothing on the page points at it, a message says what to do.
    case "runs": openMarkersInFlow(); toast(Checklist.MARK_RUNS_INSTRUCTION, "info"); break;
    case "steps-timeline": _level("flow"); toast(act.say, "info"); break;
    case "steps-list": _openStepInSteps(null); toast(act.say, "info"); break;
    case "asis": _openStepInSteps(null); break;
    case "written": _openStepInSteps(state.unwritten[0] && state.unwritten[0].step_id); break;
    case "pattern": _openStepInSteps((state.unchecked[0] || {}).step_id); break;
    case "review":
      if (state.nextOther) require("./steps-view.js").openTransaction(state.nextOther.caseId, true);
      _openStepInSteps(null);
      break;
    case "document": goToPlace({ key: state.doc.firstEmpty }); break;
    default: _handOff();
  }
}

/* The hand-off is the Export menu's Hand off... item (views/handoff-ui.js):
   one path. */
function _handOff() {
  const item = document.getElementById("btn-session-handoff");
  if (!item) { toast("The hand-off is not available in this window.", "error"); return; }
  item.click();
}

/* The next act with its button; once everything before the hand-off is done,
   one line that says so. */
function nextHtml(state) {
  const act = Checklist.nextAct(state);
  const say = state.ready ? Checklist.readyText(state) : act.say;
  return '<section class="doc-card' + (state.ready ? " ov-next-ready" : "") + '" id="ov-next" data-next="' + state.next + '">' +
    '<h2 class="doc-side-title">Next</h2>' + (say ? '<p class="ov-next-say">' + escapeHtml(say) + "</p>" : "") +
    '<button type="button" class="primary" id="btn-ov-next"' + (act.title ? ' title="' + escapeAttr(act.title) + '"' : "") + ">" +
    escapeHtml(act.button) + "</button></section>";
}

/* ---- What a reader of the next version will miss (lane B-V2) --------------- */

/* The lookups readiness.js cannot do itself, for the project on screen: the
   screenshots a step shows (the step card's, analyst-ui.js shotsOf), the
   system it is done in (the step card's System, system-names.js
   whereOfStep), whether its description is only the recorder's narration
   (step-facts.js) and the description its library activity gives it. */
function _missLookups(sess) {
  const inter = {};
  for (const ev of (sess && sess.events) || []) if (ev && ev.type === "interaction" && ev.event_id) inter[ev.event_id] = ev;
  const names = (sess && sess.stats && sess.stats.meta && sess.stats.meta.app_names) || {};
  const library = sess && sess.library && sess.library.library;
  return {
    libraryDescription: (s) => {
      const hit = library && s.library_activity ? Library.findActivity(library, s.library_activity) : null;
      return (hit && hit.activity.description) || "";
    },
    shotCount: (s) => AnalystUI.shotsOf(s).length,
    systemOf: (s) => SystemNames.whereOfStep(s, inter, names).system,
    isNarration: (s) => StepFacts.isDraftedDescription(s.description, StepFacts.stepDatas(s, inter)),
  };
}

/* What a reader of the next version will miss (readiness.js missing), for
   `sess` with its pathState `state`: the hand-off's dialog lists it, the
   contents mark it. `lookups` replaces the project's own (the unit tests
   pass theirs). */
function missingOf(sess, state, lookups) {
  const st = state || pathState(sess);
  return Readiness.missing({ annotations: (sess && sess.annotations) || {}, runs: st.runs, reference: st.pattern },
    Object.assign(_missLookups(sess), lookups || {}, { document: st.doc, asIsStale: st.asIsStale }));
}

/* Go where an entry of the hand-off's dialog leads: a step opens Process with
   it selected, a document field its place on the page, the As-Is map Process. */
function goToMissing(entry) {
  const lead = entry && entry.lead;
  if (!lead) return;
  if (lead.kind === "document") goToPlace({ key: lead.field || DOC_FIELDS[0].key });
  else _openStepInSteps(lead.kind === "step" ? lead.stepId : null);
}

/* ---- The page's HTML ------------------------------------------------------- */

/* The left column for `sess`; `blocks`: the page's (null before it is
   written: no contents yet). Pure but for the lookups. */
function sideHtml(sess, blocks, lookups) {
  const readOnly = RO.isReadOnly(sess);
  const state = pathState(sess);
  let html = readOnly ? "" : nextHtml(state);
  if (blocks) {
    const doc = (sess.annotations || {}).document;
    const list = Page.contents(blocks, {
      missing: (key) => { const f = DOC_FIELDS.find((x) => x.key === key); return !!f && !f.optional && !docValue(doc, key).trim(); },
      waiting: new Set(SmeGives.waitingAnswers(sess.manifest, sess.annotations || {}).map((w) => w.key)),
    });
    const todo = Page.todos(readOnly ? [] : missingOf(sess, state, lookups), state);
    html += '<nav class="doc-card" aria-label="Contents"><h2 class="doc-side-title">Contents</h2><ol id="doc-contents">' +
      Page.contentsHtml(list, todo, readOnly) + "</ol></nav>";
  }
  return html;
}

function waitingHtml(sess, run) {
  const stale = !!(sess.analysis && sess.stats);
  return '<div class="analysis-empty ov-waiting" id="ov-waiting" data-run="' + escapeAttr((run && run.status) || "") + '">' +
    escapeHtml(Checklist.waitingSentence(run, stale)) + "</div>" + Card.summaryHtml(sess, null);
}

/* ---- The page on screen ------------------------------------------------------ */

let _ui = null;       // { folder, place, blocks, html, map, notes }: the project on screen
const _host = () => document.getElementById("overview-content");
const _q = (sel) => { const h = _host(); return h ? h.querySelector(sel) : null; };

function _freshUi(folder) { return { folder, place: null, blocks: null, html: [], map: null, pictures: new Map(), notes: false }; }

/* Change an element's HTML only when it differs, so a focus in it stays. */
function _set(el, html) { if (el && el._html !== html) { el._html = html; el.innerHTML = html; } }

function _skeleton(host) {
  host.innerHTML = '<div class="doc-layout"><div class="doc-side" id="doc-side"><div id="doc-side-top"></div><section class="doc-card" id="doc-project"></section></div>' +
    '<div class="doc-scroll" id="doc-scroll"><p class="doc-note" id="doc-note" role="status"></p><article class="doc-paper" id="ov-doc" aria-label="The document"></article></div>' +
    '<aside class="doc-beside" id="doc-beside" aria-label="Beside the place you write in"></aside></div>';
  _wirePage(host);
  Beside.wire(host.querySelector("#doc-beside"));
}

function renderOverviewLevel() {
  const host = _host();
  if (!host) return;
  const sess = State.getSession();
  if (!sess) { host.innerHTML = ""; _ui = null; return; }
  if (!_ui || _ui.folder !== sess.sessionFolder) { _ui = _freshUi(sess.sessionFolder); host.innerHTML = ""; }
  const run = State.getAnalysisRun();
  if (!Checklist.hasAnalysisBlocks(sess.analysis)) {
    host.innerHTML = waitingHtml(sess, run && run.folder === sess.sessionFolder ? run : null);
    Object.assign(_ui, _freshUi(sess.sessionFolder));
    Card.wireSummary(host);
    return;
  }
  if (!host.querySelector("#ov-doc")) _skeleton(host);
  _syncFields(sess);
  _refreshAround();
  if (State.getLevel() === "overview") _writePage();
}

/* The columns beside the page, from the session as it is now. */
function _refreshAround() {
  const sess = State.getSession();
  if (!sess || !_q("#ov-doc")) return;
  if (!_ui.place) _ui.place = _firstPlace(sess);
  _set(_q("#doc-side-top"), sideHtml(sess, _ui.blocks));
  const card = _q("#doc-project"), html = Card.summaryHtml(sess, pathState(sess));
  if (card._html !== html) { _set(card, html); Card.wireSummary(card); }
  const beside = _q("#doc-beside");
  beside.hidden = !Beside.hasAnything(sess);
  if (!beside.hidden) Beside.render(beside, sess, _ui.place);
  _markPlace();
  _markContents();
}

/* The place the column starts at: the first empty field a sentence can be
   added to, else the purpose. */
function _firstPlace(sess) {
  const doc = (sess.annotations || {}).document;
  const f = DOC_FIELDS.find((x) => !x.optional && x.key !== "title" && !docValue(doc, x.key).trim());
  return { key: f ? f.key : "purpose" };
}

/* ---- Writing the page ---- */

/* Whether an edited map is chosen for the PDD and its file is there. */
function _chosenMaps(sess) {
  const RefStore = require("../reference-maps.js");
  const file = (role) => {
    const e = RefStore.pddPick(sess.annotations || {}, role);
    return e && RefStore.fileExists(sess.sessionFolder, e) ? RefStore.absPath(sess.sessionFolder, e) : null;
  };
  return { as_is: file("as_is"), to_be: file("to_be") };
}

/* The version a hand-off opened to read is; null for a project worked on,
   also while it is open in another window. */
function _versionOf(sess) {
  const last = RO.isReadOnly(sess) && !RO.isOpenElsewhere(sess) ? Handoff.latest(sess.annotations) : null;
  return last ? last.version : null;
}

function _writePage() {
  const sess = State.getSession(), ui = _ui;
  const files = _chosenMaps(sess);
  const paper = _q("#ov-doc");
  paper.dataset.state = "writing";
  if (!ui.blocks) _q("#doc-note").textContent = WRITING;
  DocumentDraw.request(sess, { asIs: !!files.as_is, toBe: !!files.to_be, handoff: _versionOf(sess) })
    .catch((e) => ({ ok: false, error: (e && e.message) || String(e), current: true }))
    .then(async (r) => {
      if (_ui !== ui || State.getSession() !== sess || !r.current || !_q("#ov-doc")) return;
      _q("#doc-note").textContent = r.ok ? "" : FAILED + String(r.error).replace(/[.\s]+$/, "") + ". You can still write its fields here.";
      _show(sess, r.ok ? r.page.blocks : Page.placesOnly((sess.annotations || {}).document));
      if (r.ok) await _drawMaps(ui, files, r.page.map);
      if (_ui === ui && _q("#ov-doc") && !DocumentDraw.busy()) _q("#ov-doc").dataset.state = r.ok ? "written" : "failed";
    });
}

/* Notes is a section only once it is written: its place while the analyst
   has asked for it (Add notes). */
function _withNotes(blocks) {
  if (!_ui.notes || blocks.some((b) => b.t === "field" && b.key === "notes")) return blocks;
  const at = blocks.findIndex((b) => b.t === "h" && /^\d+\. Attachments$/.test(b.text));
  const add = [{ t: "h", level: 1, text: "Notes" }, { t: "field", key: "notes", text: "" }];
  return at < 0 ? blocks.concat(add) : blocks.slice(0, at).concat(add, blocks.slice(at));
}

function _look(sess) {
  return { readOnly: RO.isReadOnly(sess), image: AnalystUI.fileUrl,
    attachments: () => AnalystUI.attachmentsHtml(sess.annotations || {}) };
}

/* Put `blocks` on the page: only the elements that changed. The place being
   typed in keeps its text, its focus and its cursor. */
function _show(sess, blocks) {
  const paper = _q("#ov-doc"), readOnly = RO.isReadOnly(sess);
  const list = _withNotes(blocks), html = Page.pageHtml(list, _look(sess));
  const typed = _typing();
  const c = Page.changes(_ui.html, html);
  if (c) {
    const after = paper.children[c.at + c.remove] || null;
    for (let i = 0; i < c.remove; i++) paper.children[c.at].remove();
    const t = document.createElement("template");
    t.innerHTML = c.add.join("");
    if (readOnly) RO.lockInputs(t.content);
    paper.insertBefore(t.content, after);
  }
  _ui.blocks = list;
  _ui.html = html;
  _placePictures();
  if (typed) _typeOn(typed);
  _syncPlaces();
  _refreshAround();
}

/* Every place holds the text of the page just written. An element that did
   not change can hold another text: what was typed in it and taken back by
   Undo before the page was written again. The place being typed in, and one
   whose text is being saved, keep theirs. */
function _syncPlaces() {
  const texts = Page.placeTexts(_ui.blocks), typed = _typing();
  _q("#ov-doc").querySelectorAll(".doc-place").forEach((el) => {
    const text = texts[el.dataset.desc ? "desc:" + el.dataset.desc : "doc:" + el.dataset.doc];
    if ((typed && typed.el === el) || _saving.has(el) || text === undefined || el.value === text) return;
    el.value = el.defaultValue = text;
  });
}
const _saving = new Set();

/* The document's fields as saved, at once: an Undo shows before the page is
   written again. The request shows the capture's while it has none. */
function _syncFields(sess) {
  const typed = _typing(), doc = (sess.annotations || {}).document;
  _q("#ov-doc").querySelectorAll("[data-doc]").forEach((el) => {
    const text = docValue(doc, el.dataset.doc);
    if ((typed && typed.el === el) || _saving.has(el) || el.value === text || (el.dataset.doc === "request" && !text)) return;
    el.value = el.defaultValue = text;
  });
}

const _sel = (place) => (place.stepId ? '[data-desc="' + place.stepId + '"]' : '[data-doc="' + place.key + '"]');
const _placeOf = (el) => (el.dataset.desc ? { stepId: el.dataset.desc } : { key: el.dataset.doc });

function _typing() {
  const el = document.activeElement, paper = _q("#ov-doc");
  return el && paper && paper.contains(el) && el.matches(".doc-place")
    ? { el, place: _placeOf(el), value: el.value, start: el.selectionStart, end: el.selectionEnd } : null;
}
function _typeOn(t) {
  if (t.el.isConnected) return;
  const el = _q("#ov-doc " + _sel(t.place));
  if (!el) return;
  el.value = t.value;
  el.focus({ preventScroll: true });
  el.setSelectionRange(t.start, t.end);
  // A value put back here is not a "change" the field reports on leaving it,
  // so leaving it saves it (unchanged text saves nothing).
  el.addEventListener("blur", () => _savePlace(el), { once: true });
}

/* ---- The maps' pictures ---- */

/* The pictures the PDD prints, drawn by its own renderer (refmap-ui.js): the
   map from the steps, or the edited map chosen for the PDD, whose missing
   sub-process maps come from the steps'. Kept while the maps are the same. */
async function _drawMaps(ui, files, stepsXml) {
  const fs = require("fs");
  const Refmap = require("../refmap-ui.js");
  const xmlOf = { steps: stepsXml };
  for (const k of ["as_is", "to_be"]) {
    if (files[k]) { try { xmlOf[k] = fs.readFileSync(files[k], "utf-8"); } catch (e) { console.error("[document] an edited map could not be read:", e); } }
  }
  const wanted = ui.blocks.filter((b) => b.t === "map");
  const same = JSON.stringify([xmlOf, wanted]);
  if (ui.map !== same) {
    const pictures = new Map();
    for (const which of ["as_is", "steps", "to_be"]) {
      const need = wanted.filter((b) => !pictures.get(_mapKey(b)) && (b.which === which || (which === "steps" && b.which === "as_is")));
      if (!need.length || !xmlOf[which]) continue;
      const svgs = await Refmap.renderPlanesToSvg(xmlOf[which], need.map((b) => b.path || []));
      need.forEach((b, i) => { if (svgs[i]) pictures.set(_mapKey(b), svgs[i]); });
    }
    if (_ui !== ui) return;
    ui.map = same;
    ui.pictures = pictures;
  }
  _placePictures();
}
const _mapKey = (b) => b.which + "|" + (b.path || []).join("|");

function _placePictures() {
  for (const b of _host().querySelectorAll(".doc-map")) {
    const svg = _ui.pictures.get(b.dataset.map), img = b.querySelector("img");
    if (!svg || img._svg === svg) continue;
    img._svg = svg;
    const size = /viewBox="[\d.\-]+ [\d.\-]+ ([\d.]+) ([\d.]+)"/.exec(svg);
    if (size) { img.width = Math.round(size[1]); img.height = Math.round(size[2]); }
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }
}

/* ---- Places ---- */

/* The place the column beside the page belongs to, marked on the page. */
function _markPlace() {
  const paper = _q("#ov-doc"), on = !_q("#doc-beside").hidden;
  paper.querySelectorAll(".doc-place.is-current").forEach((el) => el.classList.remove("is-current"));
  const el = on && _ui.place && paper.querySelector(_sel(_ui.place));
  if (el) el.classList.add("is-current");
}

function _setPlace(place) {
  if (_ui.place && _ui.place.key === place.key && _ui.place.stepId === place.stepId) return;
  _ui.place = place;
  const beside = _q("#doc-beside");
  if (!beside.hidden) Beside.render(beside, State.getSession(), place);
  _markPlace();
}

/* Open the page with the cursor in `place`; once the page is written when it
   is not there yet. */
function goToPlace(place) {
  _level("overview");
  let tries = 0;
  (function go() {
    const paper = _q("#ov-doc"), el = paper && paper.querySelector(_sel(place));
    if (el) { el.scrollIntoView({ block: "center" }); el.focus({ preventScroll: true }); return; }
    if (tries++ < 100 && State.getLevel() === "overview") setTimeout(go, 100);
  })();
}

/* Save one field through the one write path (persistAnnotations: undoable,
   one entry per field). */
async function _saveDocField(key, value) {
  const sess = State.getSession();
  if (!sess || RO.isReadOnly(sess)) return;
  const anno = sess.annotations || {};
  const cur = (anno.document && typeof anno.document === "object") ? anno.document : {};
  if (docValue(cur, key) === value) return;
  const next = {};
  for (const f of DOC_FIELDS) next[f.key] = docValue(cur, f.key);
  // Keys a later contract adds are kept as they are.
  for (const k of Object.keys(cur)) if (!(k in next)) next[k] = cur[k];
  next[key] = value;
  anno.document = next;
  const field = DOC_FIELDS.find((f) => f.key === key);
  try { await persistAnnotations(anno, "edit document field " + (field ? field.label : key), []); }
  catch (_) { return; }   // already shown to the analyst by session.js
  // The Recents entry is named by the document title once it is written.
  if (key === "title") {
    const base = String(sess.sessionFolder || "").split(/[\\/]/).filter(Boolean).pop() || "";
    pushRecent(sess.sessionFolder, SessionSummary.recentLabel(sess, base));
  }
  if (State.getSession() === sess) renderOverviewLevel();
}

/* A step's description, by the step card's own save: it reaches every time
   the step was done. */
async function _saveDescription(stepId, text) {
  await require("./steps-view.js").describeStepAction(stepId, text);
}

/* Save what is in a place when it was changed: the request shown may be the
   capture's, which only a change makes the document's. */
async function _savePlace(el) {
  const shown = el.defaultValue;
  if (el.value === shown) return;
  el.defaultValue = el.value;
  _saving.add(el);
  try {
    if (el.dataset.desc) await _saveDescription(el.dataset.desc, el.value.trim());
    else await _saveDocField(el.dataset.doc, el.value);
  } finally { _saving.delete(el); }
}

/* ---- The contents ---- */

/* The contents entry of the section being written in, else of the one on
   screen: the last heading above the place, or above the upper part of the
   window. */
function _markContents() {
  const scroll = _q("#doc-scroll");
  if (!scroll) return;
  const box = scroll.getBoundingClientRect(), t = _typing(), at = t && t.el.getBoundingClientRect();
  const line = at && at.bottom > box.top && at.top < box.bottom ? at.top : box.top + 90;
  let n = -1;
  scroll.querySelectorAll("[data-h]").forEach((h, i) => { if (h.getBoundingClientRect().top <= line) n = i; });
  _host().querySelectorAll("#doc-contents .doc-go").forEach((b) => {
    if (b.dataset.n === String(n)) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
  });
}

function _goEntry(btn) {
  if (btn.dataset.n == null) { goToPlace({ key: btn.dataset.key }); return; }
  const h = _q("#ov-doc").querySelectorAll("[data-h]")[Number(btn.dataset.n)];
  if (!h) return;
  h.scrollIntoView({ block: "start" });
  // A section that is one place: the cursor goes in it.
  (btn.dataset.key ? _q("#ov-doc " + _sel({ key: btn.dataset.key })) || h : h).focus({ preventScroll: true });
}

function _goTodo(btn) {
  if (btn.dataset.todo === "review") {
    const other = pathState(State.getSession()).nextOther;
    if (other) require("./steps-view.js").openTransaction(other.caseId, true);
    _openStepInSteps(null);
  } else if (btn.dataset.todo === "descriptions") goToPlace({ stepId: btn.dataset.step });
  else _openStepInSteps(btn.dataset.step || null);
}

/* ---- Wiring: once, what the page holds is drawn again under it ---- */

function _wirePage(host) {
  const paper = host.querySelector("#ov-doc"), side = host.querySelector("#doc-side");
  paper.addEventListener("focusin", (e) => { if (e.target.matches(".doc-place")) { _setPlace(_placeOf(e.target)); _markContents(); } });
  paper.addEventListener("change", (e) => { if (e.target.matches(".doc-place")) _savePlace(e.target); });
  // One line of text: Enter leaves the place, which saves it.
  paper.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.dataset.line) { e.preventDefault(); e.target.blur(); } });
  paper.addEventListener("click", (e) => {
    const step = e.target.closest("[data-open-step]");
    if (step) _openStepInSteps(step.dataset.openStep);
    else if (e.target.closest(".doc-map")) {
      // The map of a sub-process opens that sub-process.
      State.setMapPath(e.target.closest(".doc-map").dataset.map.split("|").slice(1).filter(Boolean));
      _openStepInSteps(null);
    }
    else if (e.target.closest("#btn-doc-notes")) {
      _ui.notes = true;
      _show(State.getSession(), _ui.blocks);
      goToPlace({ key: "notes" });
    }
  });
  AnalystUI.wireAttachments(paper);
  side.addEventListener("click", (e) => {
    if (e.target.closest("#btn-ov-next")) { goNext(); return; }
    const todo = e.target.closest("[data-todo]"), entry = e.target.closest(".doc-go");
    if (todo) _goTodo(todo); else if (entry) _goEntry(entry);
  });
  let queued = false;
  host.querySelector("#doc-scroll").addEventListener("scroll", () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; _markContents(); });
  });
}

Beside.init({ saveField: _saveDocField, saveDescription: _saveDescription, go: (key) => goToPlace({ key }), place: () => _ui && _ui.place });

module.exports = {
  renderOverviewLevel, openMarkersInFlow, goNext, missingOf, goToMissing, goToPlace, sideHtml, waitingHtml, nextHtml,
  // A sentence added to a document field, from the Timeline's Transcript tab.
  showDocTargetMenu: Beside.showDocTargetMenu,
};
