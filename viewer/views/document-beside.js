"use strict";

/*
 * document-beside.js: beside the place the analyst writes in on the Document
 * page: what the SME answered to its question at the end of the recording
 * (contract C24) and what was said (contract C8), each with one click to use
 * it there. The place is the one last written in or clicked, else the first
 * empty one; its name heads the column, so it is clear where a sentence goes.
 * A step's description has beside it what was said during the step.
 *
 * It also holds the menu that adds a sentence to a document field from the
 * Timeline's Transcript tab (showDocTargetMenu). Saving is the page's
 * (views/document-view.js, given to init).
 */

const State = require("../state.js");
const { escapeHtml, escapeAttr, toast, placeMenu, recordingStartMs } = require("../dom.js");
const TM = require("../transcript-model.js");
const RunsModel = require("../runs-model.js");
const AC = require("../analyst-content.js");
const RO = require("../read-only.js");
const LeftOut = require("../left-out.js");
const SmeGives = require("../sme-gives.js");
const { confirmModal } = require("../modals.js");
const { DOC_FIELDS, docValue } = require("../checklist.js");
const { persistAnnotations } = require("../session.js");

let _deps = { saveField: async () => {}, saveDescription: async () => {}, go: () => {}, place: () => null };
let _tr = _fresh();
function _fresh() { return { speaker: "", query: "", during: false }; }

const _field = (key) => DOC_FIELDS.find((f) => f.key === key) || { label: key, the: "the document" };

/* The fields a sentence can be added to: C6's, less the title and the
   request, which name things (and, in the Timeline's menu, the contacts). */
const TAKES = new Set(DOC_FIELDS.filter((f) => !["title", "request"].includes(f.key)).map((f) => f.key));
const TR_TARGETS = DOC_FIELDS.filter((f) => TAKES.has(f.key) && f.key !== "contacts");

/* A place's name in a sentence, and whether a sentence can be added there.
   `place`: { key } a document field, { stepId } a step's description. */
function _the(place) { return place.stepId ? "the description" : _field(place.key).the; }
function _takes(place) { return !!place && (!!place.stepId || TAKES.has(place.key)); }

function _step(sess, id) {
  const hit = require("../sub-process-maps.js").findStep((sess.annotations || {}).steps || [], id);
  return hit ? hit.step : null;
}

/* The place's element on the page while it is on screen. */
function _el(place) {
  if (State.getLevel() !== "overview") return null;
  return document.querySelector(place.stepId ? '#ov-doc [data-desc="' + place.stepId + '"]' : '#ov-doc [data-doc="' + place.key + '"]');
}

/* A document field's text: what is on the page (it may be being typed), else
   the document as saved. */
function fieldText(key) {
  const el = _el({ key });
  if (el) return el.value;
  const sess = State.getSession();
  return docValue(sess && sess.annotations && sess.annotations.document, key);
}
function _textOf(place) {
  if (!place.stepId) return fieldText(place.key);
  const el = _el(place), sess = State.getSession();
  if (el) return el.value;
  const st = sess && _step(sess, place.stepId);
  return (st && st.description) || "";
}

/* ---- What was said ---- */

/* The sentences the column lists for `place`, or null without a transcript:
   { synced, all, speakers, list, originMs, what }. For a document field the
   talk outside the transactions, where purpose, scope and rules are
   discussed (all of it while no transaction is marked, lane E, E6, with the
   tick, or when nothing was said outside them); for a step's description what was said during the step. A search
   looks through everything. */
function transcriptView(sess, place, opts) {
  const placed = TM.forSession(sess);
  if (!placed) return null;
  const o = opts || _fresh();
  const speakers = TM.speakersOf(placed.sentences);
  const speaker = speakers.includes(o.speaker) ? o.speaker : "";
  const steps = (sess.annotations || {}).steps || [];
  const timed = placed.sentences.filter((x) => Number.isFinite(x.startMs)).sort((a, b) => a.startMs - b.startMs);
  // C23: a transcript of several not synced yet keeps its sentences, after the placed ones.
  const untimed = placed.sentences.filter((x) => !Number.isFinite(x.startMs));
  const runs = RunsModel.buildRuns(sess.stats, steps).runs;
  let all = TM.listsAllTalk(runs, AC.implicitRunId(sess.stats));
  const step = place && place.stepId ? _step(sess, place.stepId) : null;
  let list = timed.concat(untimed), what = "Everything that was said";
  if (placed.synced && !String(o.query || "").trim()) {
    if (step) {
      const siblings = steps.includes(step) ? steps.filter((s) => s.case_id === step.case_id) : [step];
      list = LeftOut.saidOutside(TM.sentencesForStep(timed, step, siblings), sess.annotations);
      what = "Said during this step";
    } else if (!all && !o.during) {
      const evs = sess.events || [];
      const endMs = evs.length ? Date.parse(evs[evs.length - 1].timestamp) : NaN;
      const outside = TM.outsideRuns(timed, TM.runSpans(runs, endMs)).concat(untimed);
      if (outside.length) { list = outside; what = "Said outside the transactions"; }
      else all = true;
    }
  }
  return { synced: placed.synced, all, step: !!step, speakers, speaker, what,
    list: TM.filterSentences(list, speaker, o.query), originMs: recordingStartMs(sess) };
}

function listHtml(view, place, text) {
  if (!view.list.length) {
    return '<p class="tr-note">' + (view.step && !_tr.query ? "Nothing was said during this step. A search looks through everything that was said."
      : "No sentence matches.") + "</p>";
  }
  const takes = _takes(place);
  return '<ol class="tr-list">' + view.list.map((s) => {
    const added = takes && TM.isAdded(text, s.text);
    return '<li class="tr-row">' + TM.sentenceRowHtml(s, view.originMs) + (takes
      ? '<button type="button" class="tr-add tr-add-to" data-seg="' + escapeAttr(s.id) + '"' + (added ? " disabled" : "") +
        ' title="' + escapeAttr("Adds this sentence to the end of " + _the(place)) + '">' + (added ? "Added" : "Add to " + escapeHtml(_the(place))) + "</button>" : "") + "</li>";
  }).join("") + "</ol>";
}

function _toolsHtml(view) {
  const speakers = view.speakers.map((sp) => '<option value="' + escapeAttr(sp) + '"' + (sp === view.speaker ? " selected" : "") + ">" + escapeHtml(sp) + "</option>").join("");
  return (view.synced ? "" : '<p class="tr-note">' + escapeHtml(TM.NOT_SYNCED_LINE) + "</p>") +
    '<div class="ov-tr-tools"><input type="search" class="ov-tr-search" placeholder="Search what was said" aria-label="Search what was said" value="' +
    escapeAttr(_tr.query) + '">' +
    (view.speakers.length > 1 ? '<select class="ov-tr-speaker" aria-label="Speaker"><option value="">All speakers</option>' + speakers + "</select>" : "") +
    (view.synced && !view.all && !view.step ? '<label class="cb ov-tr-during"><input type="checkbox" class="ov-tr-during-cb"' +
      (_tr.during ? " checked" : "") + "> Include talk during the transactions</label>" : "") + "</div>";
}

/* ---- What the SME answered (contract C24, lane C) ---- */

/* The answer waiting for `key`, and the other places that have one. A project
   opened read only shows the answer as text, no buttons. */
function smeHtml(waiting, place, readOnly) {
  if (!waiting.length) return "";
  const W = SmeGives.WORDS;
  const here = place && place.key ? waiting.find((w) => w.key === place.key) : null;
  const others = waiting.filter((w) => w !== here);
  return '<section class="doc-card" id="doc-sme">' + (here
    ? '<div class="ov-sme" data-sme="' + escapeAttr(here.key) + '"><h3>' + escapeHtml(W.wrote) + '</h3><p class="ov-sme-text">' + escapeHtml(here.answer) + "</p>" +
      (readOnly ? "" : '<button type="button" class="primary ov-sme-use" data-sme-act="use" title="' + escapeAttr(W.useTitle) + '">Use as ' + escapeHtml(_the(place)) + "</button> " +
        '<button type="button" class="link-btn ov-sme-dismiss" data-sme-act="dismiss" title="' + escapeAttr(W.dismissTitle) + '">' + escapeHtml(W.dismiss) + "</button>") + "</div>" : "") +
    (others.length ? '<p class="doc-sme-others">' + (here ? "The SME also answered: " : "The SME answered: ") + others.map((w) =>
      '<button type="button" class="link-btn" data-sme-go="' + escapeAttr(w.key) + '">' + escapeHtml(_field(w.key).label) + "</button>").join(", ") + "</p>" : "") + "</section>";
}

/* ---- The column ---- */

/* Whether the project has anything to show beside the page: it keeps its
   width while it does, whichever place is written in. */
function hasAnything(sess) {
  return !!TM.forSession(sess) || SmeGives.waitingAnswers(sess && sess.manifest, (sess && sess.annotations) || {}).length > 0;
}

function _title(sess, place) {
  if (!place) return "Beside the document";
  const st = place.stepId ? _step(sess, place.stepId) : null;
  return "Beside " + (st ? '"' + (String(st.name || "").trim() || "this step") + '"' : _field(place.key).the);
}

function _set(el, html) { if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; } }

function render(host, sess, place) {
  if (host.dataset.folder !== sess.sessionFolder) {
    host.dataset.folder = sess.sessionFolder;
    _tr = _fresh();
    host.innerHTML = '<h2 class="doc-side-title" id="doc-beside-title"></h2><div id="doc-beside-sme"></div>' +
      '<section class="doc-card" id="ov-tr" hidden><h3><span id="ov-tr-what"></span> <span id="ov-tr-count"></span></h3>' +
      '<div id="ov-tr-tools"></div><div id="ov-tr-list"></div></section>';
  }
  const q = (s) => host.querySelector(s);
  const readOnly = RO.isReadOnly(sess);
  q("#doc-beside-title").textContent = _title(sess, place);
  _set(q("#doc-beside-sme"), smeHtml(SmeGives.waitingAnswers(sess.manifest, sess.annotations || {}), place, readOnly));
  const view = transcriptView(sess, place, _tr);
  q("#ov-tr").hidden = !view;
  if (!view) return;
  _tr.speaker = view.speaker;
  q("#ov-tr-what").textContent = view.what;
  q("#ov-tr-count").textContent = "(" + view.list.length + ")";
  // The search being typed keeps its field.
  if (!q("#ov-tr-tools").contains(document.activeElement)) _set(q("#ov-tr-tools"), _toolsHtml(view));
  _set(q("#ov-tr-list"), listHtml(view, readOnly ? null : place, place ? _textOf(place) : ""));
}

function _again(host) {
  const sess = State.getSession();
  if (sess) render(host, sess, _deps.place());
}

/* A sentence at the end of a place's text, saved as typing there is: one
   undoable edit. */
async function addSentence(place, sentence) {
  const text = TM.appendText(_textOf(place), sentence);
  const el = _el(place);
  if (el) el.value = text;
  await (place.stepId ? _deps.saveDescription(place.stepId, text) : _deps.saveField(place.key, text));
  toast("Added to " + _the(place) + ". Ctrl+Z takes it back.", "success");
}

/* Use: the SME's answer into its field and its key dismissed, one undoable
   edit under the field's own label (sme-gives.js usedAnswer): an answer used
   does not come back once the field is edited, and one Ctrl+Z gives back
   the field's old text and the answer. A field that holds other text asks
   first, so nothing typed is lost unseen. */
async function useSmeAnswer(key) {
  const sess = State.getSession();
  if (!sess || RO.isReadOnly(sess)) return;
  const answer = SmeGives.answersOf(sess.manifest)[key];
  if (!answer) return;
  const now = fieldText(key);
  if (now.trim() && !SmeGives.holdsAnswer(now, answer)) {
    const ok = await confirmModal({ title: "Use the SME's answer", message: SmeGives.WORDS.replaceQuestion,
      detail: "Ctrl+Z brings back what the field holds now.", okLabel: SmeGives.WORDS.replaceOk });
    if (!ok || State.getSession() !== sess) return;
  }
  const el = _el({ key });
  if (el) el.value = answer;
  const anno = sess.annotations || {};
  Object.assign(anno, SmeGives.usedAnswer(anno, key, answer));
  try { await persistAnnotations(anno, "edit document field " + _field(key).label, ["analysis"]); }
  catch (_) { return; }   // already shown to the analyst by session.js
  toast(_field(key).label + " now holds the SME's answer. Ctrl+Z takes it back.", "success");
}

/* Dismiss: the SME's answer for `key` waits no more (one undoable edit,
   annotations.sme_answers_dismissed). */
async function dismissSmeAnswer(key) {
  const sess = State.getSession();
  if (!sess || RO.isReadOnly(sess)) return;
  const anno = sess.annotations || {};
  anno.sme_answers_dismissed = SmeGives.withDismissed(anno, key);
  try { await persistAnnotations(anno, "dismiss the SME's answer", ["analysis"]); }
  catch (_) { return; }   // already shown to the analyst by session.js
  toast("The SME's answer is hidden. Ctrl+Z brings it back.", "success");
}

/* Wire the column once: its content is drawn again under it. */
function wire(host) {
  host.addEventListener("input", (e) => { if (e.target.matches(".ov-tr-search")) { _tr.query = e.target.value; _again(host); } });
  host.addEventListener("change", (e) => {
    if (e.target.matches(".ov-tr-speaker")) _tr.speaker = e.target.value;
    else if (e.target.matches(".ov-tr-during-cb")) _tr.during = e.target.checked;
    else return;
    _again(host);
  });
  host.addEventListener("click", (e) => {
    const go = e.target.closest("[data-sme-go]");
    if (go) { _deps.go(go.dataset.smeGo); return; }
    const act = e.target.closest("[data-sme-act]");
    if (act) {
      const key = act.closest("[data-sme]").dataset.sme;
      if (act.dataset.smeAct === "use") useSmeAnswer(key); else dismissSmeAnswer(key);
      return;
    }
    const add = e.target.closest(".tr-add-to");
    const place = add && _deps.place();
    if (!place) return;
    const placed = TM.forSession(State.getSession());
    const s = placed && placed.sentences.find((x) => x.id === add.dataset.seg);
    if (s) addSentence(place, s.text);
  });
}

/* ---- The Timeline's menu ---- */

function _closeAddToMenu() {
  const menu = document.getElementById("ov-tr-add-menu");
  if (menu) menu.remove();
}

/* The menu of the document fields a sentence `s` can be added to, under
   `btn`: the Timeline's Transcript tab (lane E, E3). `opts.focus`: the first field takes the focus
   (a menu opened by the keyboard), and Escape gives it back to `btn`.
   `opts.head`: a heading over the items; `opts.first`: an item before the
   fields ({ label, title, off, act }: the Transcript tab's step
   description; `off` keeps it readable and not acting). */
function showDocTargetMenu(btn, s, opts) {
  _closeAddToMenu();
  const sess = State.getSession();
  if (!s || !sess || RO.isReadOnly(sess)) return;
  const o = opts || {};
  const menu = document.createElement("div");
  menu.id = "ov-tr-add-menu";
  menu.className = "project-menu-popup tr-add-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", o.head || "Add to a document field");
  const head = o.head ? '<p class="tr-add-menu-head" aria-hidden="true">' + escapeHtml(o.head) + "</p>" : "";
  const first = o.first ? '<button type="button" class="project-menu-item" role="menuitem" data-first="1"' +
    (o.first.off ? ' aria-disabled="true"' : "") + (o.first.title ? ' title="' + escapeAttr(o.first.title) + '"' : "") + ">" +
    escapeHtml(o.first.label) + "</button>" : "";
  menu.innerHTML = head + first + TR_TARGETS.map((f) => {
    const added = TM.isAdded(fieldText(f.key), s.text);
    return '<button type="button" class="project-menu-item" role="menuitem" data-doc-target="' + f.key + '"' +
      (added ? " disabled" : "") + ">" + escapeHtml(f.label) + (added ? " (added)" : "") + "</button>";
  }).join("");
  document.body.appendChild(menu);
  const r = btn.getBoundingClientRect();
  placeMenu(menu, r.left, r.bottom + 2);
  const dismiss = (e) => {
    if (e.type === "keydown" && e.key !== "Escape") return;
    if (e.type === "mousedown" && menu.contains(e.target)) return;
    close();
    if (e.type === "keydown" && btn.isConnected) btn.focus();
  };
  function close() {
    menu.remove();
    document.removeEventListener("mousedown", dismiss, true);
    document.removeEventListener("keydown", dismiss, true);
  }
  menu.addEventListener("click", (e) => {
    const one = e.target.closest("[data-first]");
    if (one) {
      if (one.getAttribute("aria-disabled") === "true") return;
      close();
      o.first.act();
      if (o.focus && btn.isConnected) btn.focus();
      return;
    }
    const item = e.target.closest("[data-doc-target]");
    if (!item || item.disabled) return;
    close();
    addSentence({ key: item.dataset.docTarget }, s.text);
    if (opts && opts.focus && btn.isConnected) btn.focus();
  });
  // Up and Down move between the items; the first takes the focus when the
  // keyboard opened the menu.
  const items = () => [...menu.querySelectorAll(".project-menu-item:not([disabled])")];
  menu.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const list = items();
    if (!list.length) return;
    e.preventDefault();
    const i = list.indexOf(document.activeElement);
    list[(i + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length].focus();
  });
  if (o.focus) {
    const firstItem = items()[0];
    if (firstItem) firstItem.focus();
  }
  setTimeout(() => {
    document.addEventListener("mousedown", dismiss, true);
    document.addEventListener("keydown", dismiss, true);
  }, 0);
}

module.exports = {
  init: (deps) => { _deps = Object.assign(_deps, deps); }, wire, render, hasAnything, showDocTargetMenu, closeMenu: _closeAddToMenu,
  transcriptView, listHtml, smeHtml,
};
