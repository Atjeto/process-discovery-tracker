/*
 * notes-box.js: notes that draw the map (contract C31, ADR-0033). A box for
 * the analyst's notes with the map they make beside it, drawn while they are
 * written (notes-paste.js reads them, map-draw.js draws them), so a line read
 * wrongly shows at once. A project without a recording and without a step
 * starts here (#notes-start, in place of the map card); Paste notes... opens
 * the same box in a dialog. What is done with the notes is the caller's
 * (steps-view.js).
 *
 * The box and the map go together: the line the cursor is on has its step
 * marked on the map, and a click on a step goes to its line.
 *
 * .notes-canvas carries data-state ("empty", "drawing", "drawn", "failed")
 * for the smokes. What is written on the start page is kept per project
 * (draftOf, keepDraft) until its steps are made, and after it, so an undo
 * gives the notes back.
 */

"use strict";

const { escapeHtml, escapeAttr } = require("../dom.js");
const { holdFocus } = require("../modals.js");
const State = require("../state.js");
const Ipc = require("../ipc.js");
const MapDraw = require("../map-draw.js");
const { createCanvas } = require("../map-canvas.js");
const NotesPaste = require("../notes-paste.js");
const { DOC_FIELDS } = require("../checklist.js");

const EXAMPLE = "Invoice check\nTrigger: an invoice arrives by e-mail\n1. Open the invoice in Outlook\n2. Look up the order in SAP\n" +
  "3. Compare the amounts\n4. If the amounts differ, send the invoice back\n5. Book the invoice in SAP";
const LEAD = "Write or paste what you know about the process, one step on each line. The map draws as you type.";
const EMPTY = "The map of your notes shows here.";
const ONLY_FIELDS = "No step in the notes yet.";
const DRAW_MS = 250;

/* ---- What is written, kept per project ---------------------------------------- */

const DRAFTS = "pdt.notesDrafts";
const KEPT = 12;   // projects
function _drafts() {
  try { const d = JSON.parse(localStorage.getItem(DRAFTS) || "[]"); return Array.isArray(d) ? d : []; }
  catch (_) { return []; }
}
function draftOf(folder) {
  const d = _drafts().find((x) => x && x.folder === folder);
  return d ? String(d.text || "") : "";
}
function keepDraft(folder, text) {
  const rest = _drafts().filter((x) => x && x.folder !== folder);
  localStorage.setItem(DRAFTS, JSON.stringify((text.trim() ? [{ folder, text }] : []).concat(rest).slice(0, KEPT)));
}

/* ---- The box ------------------------------------------------------------------- */

/* The project the notes make, as map-draw.js takes one: their steps in one
   transaction. */
function _asProject(session, parsed) {
  const id = (i) => (i === "end" ? "end" : "n" + i);
  const document = {};
  for (const f of parsed.fields) document[f.key] = f.text;
  return {
    sessionFolder: session.sessionFolder,
    manifest: session.manifest,
    stats: { case_stats: [{ case_id: "notes", implicit: true }], meta: { app_names: {} } },
    annotations: {
      document,
      steps: parsed.steps.map((s, i) => Object.assign({}, s, {
        step_id: id(i), case_id: "notes", state: "manually_authored", time_range: null, order: i + 1,
        links: (s.links || []).map((l) => Object.assign({}, l, { to: id(l.to) })),
      })),
    },
  };
}

function _useLabel(parsed, verb) {
  const n = parsed.steps.length;
  if (!n && parsed.fields.length) return "Use what is written";
  return n === 1 ? verb + " this step" : verb + " these " + (n || "") + (n ? " " : "") + "steps";
}

function _hintsHtml(text, unread) {
  const rows = String(text).split(/\r\n|\r|\n/);
  return unread.map((u) => {
    const line = (rows[u.line] || "").trim();
    return "<li>" + escapeHtml("\u201c" + (line.length > 44 ? line.slice(0, 42).trimEnd() + "\u2026" : line) + "\u201d: " + u.text) + "</li>";
  }).join("");
}

/* The box in `host`. opts: { text, verb ("Use" or "Add"), readOpts() (the
   options of parseNotes), onText(text), onUse(parsed): resolves false when
   nothing was made, button: the one that uses the notes }. Returns { focus,
   show, destroy }. */
function create(host, opts) {
  const write = host.querySelector(".notes-write"), right = host.querySelector(".notes-map");
  const verb = opts.verb || "Use";
  write.insertAdjacentHTML("beforeend",
    '<p class="notes-lead">' + escapeHtml(opts.lead || LEAD) + "</p>" +
    '<textarea class="modal-input modal-textarea notes-text" spellcheck="false" aria-label="Your notes" placeholder="' + escapeAttr(EXAMPLE) + '"></textarea>' +
    '<p class="notes-read" aria-live="polite" hidden></p><ul class="notes-hints" hidden></ul>');
  right.innerHTML = '<p class="map-message notes-message"></p><div class="map-asis-canvas notes-canvas" hidden title="Click a step to go to its line."></div>';
  const area = write.querySelector(".notes-text"), readEl = write.querySelector(".notes-read"), hintsEl = write.querySelector(".notes-hints");
  const message = right.querySelector(".notes-message"), canvasEl = right.querySelector(".notes-canvas"), useBtn = opts.button;
  area.value = opts.text || "";

  const canvas = createCanvas();
  const drawer = MapDraw.createMapDraw((p) => Ipc.drawMap(p));
  let parsed = null, timer = 0, xml = "", busy = false, gone = false;

  const state = (s) => { canvasEl.dataset.state = s; };
  const say = (text) => { message.textContent = text || ""; message.hidden = !text; canvasEl.hidden = !!text; };

  canvas.configure({
    maxHeight: () => right.clientHeight - 28,
    readable: () => 0.75,
    whole: () => true,
    canRename: () => false,
    onSelect: (name) => {
      const i = parsed.steps.findIndex((s) => s.name === name);
      if (i < 0) return;
      const rows = area.value.split("\n");
      const from = rows.slice(0, parsed.lines[i]).reduce((n, r) => n + r.length + 1, 0);
      area.focus();
      area.setSelectionRange(from, from + rows[parsed.lines[i]].length);
      mark();
    },
  });

  /* The step of the line the cursor is on, marked on the map. */
  function mark() {
    if (!xml || canvasEl.hidden) return;
    const at = area.value.slice(0, area.selectionStart).split("\n").length - 1;
    const i = document.activeElement === area ? parsed.lines.indexOf(at) : -1;
    canvas.select(i < 0 ? null : parsed.steps[i].name);
  }

  async function draw() {
    const session = State.getSession();
    if (gone || !session) return;
    if (!parsed.steps.length) { xml = ""; canvas.clear(); say(parsed.fields.length ? ONLY_FIELDS : EMPTY); state("empty"); return; }
    state("drawing");
    const r = await drawer.request(_asProject(session, parsed));
    if (gone || !r.current || !parsed.steps.length) return;
    if (!r.ok || !r.xml) {
      xml = "";
      canvas.clear();
      say("The map could not be drawn: " + (r.error || "no step was read").replace(/[.\s]+$/, "") + ". The steps can still be used.");
      state("failed");
      return;
    }
    say("");
    if (!canvasEl.clientWidth) return;   // drawn when it shows (show)
    if (r.xml !== xml || !canvas.drawnIn(canvasEl)) {
      xml = r.xml;
      if (!(await canvas.draw(canvasEl, xml, []))) return;
    }
    mark();
    if (!drawer.busy() && !timer) state("drawn");
  }

  function sync(now) {
    parsed = NotesPaste.parseNotes(area.value, DOC_FIELDS, opts.readOpts());
    const read = NotesPaste.readLine(parsed);
    readEl.textContent = read;
    readEl.hidden = !read;
    hintsEl.innerHTML = _hintsHtml(area.value, parsed.unread);
    hintsEl.hidden = !parsed.unread.length;
    useBtn.textContent = _useLabel(parsed, verb);
    useBtn.disabled = busy || !(parsed.steps.length + parsed.fields.length);
    clearTimeout(timer);
    timer = 0;
    if (now) draw();
    else { state("drawing"); timer = setTimeout(() => { timer = 0; draw(); }, DRAW_MS); }
  }

  async function use() {
    if (busy || useBtn.disabled) return false;
    busy = true;
    sync(true);
    let done = false;
    try { done = (await opts.onUse(parsed)) !== false; }
    finally { busy = false; if (!gone) sync(true); }
    return done;
  }

  area.addEventListener("input", () => { if (opts.onText) opts.onText(area.value); sync(false); });
  for (const e of ["keyup", "click", "focus", "blur"]) area.addEventListener(e, mark);
  area.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.ctrlKey) { e.preventDefault(); e.stopPropagation(); use(); }
  });
  useBtn.addEventListener("click", use);
  sync(true);

  return {
    focus: () => { area.focus(); area.setSelectionRange(area.value.length, area.value.length); },
    show: () => { if (parsed.steps.length && !canvas.drawnIn(canvasEl)) draw(); },
    destroy: () => { gone = true; clearTimeout(timer); canvas.clear(); },
  };
}

/* ---- The start page --------------------------------------------------------------- */

let _start = null;   // { folder, box }

/* Show the start page of `folder` in #notes-start, or take it away (null).
   opts: { readOpts, onUse, acts: [{ id, label, title, run }] }: the other ways
   to start. */
function syncStart(folder, opts) {
  const host = document.getElementById("notes-start");
  if (!host) return;
  host.hidden = !folder;
  if (_start && _start.folder !== folder) { _start.box.destroy(); _start = null; host.innerHTML = ""; }
  if (!folder) return;
  if (_start) {
    // A video added since then is offered as it now is.
    for (const a of opts.acts) { const b = document.getElementById(a.id); b.textContent = a.label; b.title = a.title; }
    _start.box.show();
    return;
  }
  host.innerHTML = '<div class="notes-write"><h2>Start from your notes</h2></div><div class="notes-map"></div>';
  const foot = document.createElement("div");
  foot.className = "notes-foot";
  foot.innerHTML = '<button type="button" class="primary" id="btn-use-notes" title="Make the steps on the map. Ctrl+Z takes them back."></button>' +
    '<h3>Or start from</h3><div class="notes-or">' +
    opts.acts.map((a) => '<button type="button" id="' + a.id + '" title="' + escapeAttr(a.title) + '">' + escapeHtml(a.label) + "</button>").join("") + "</div>";
  const box = create(host, { text: draftOf(folder), readOpts: opts.readOpts, onUse: opts.onUse,
    onText: (t) => keepDraft(folder, t), button: foot.querySelector("#btn-use-notes") });
  host.querySelector(".notes-write").appendChild(foot);
  for (const a of opts.acts) foot.querySelector("#" + a.id).addEventListener("click", a.run);
  _start = { folder, box };
}

/* The keyboard in the start page's box, when it is on screen. */
function focusStart() {
  const host = document.getElementById("notes-start");
  if (_start && host && host.checkVisibility()) _start.box.focus();
}

/* ---- The dialog --------------------------------------------------------------------- */

/* Paste notes...: the box in a dialog. opts: { where (where the steps go),
   readOpts, onUse }. Resolves once it closes. */
function openDialog(opts) {
  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop modal-prompt modal-notes";
    backdrop.innerHTML = '<div class="modal"><header class="modal-header"><h2>Paste notes</h2>' +
      '<button class="icon-btn modal-close" title="Cancel (Esc)" aria-label="Close">\u2715</button></header>' +
      '<div class="modal-body notes-body"><div class="notes-write"></div><div class="notes-map"></div></div>' +
      '<footer class="modal-footer"><span class="notes-where">' + escapeHtml(opts.where || "") + "</span>" +
      '<button class="modal-cancel">Cancel</button><button class="primary modal-ok"></button></footer></div>';
    document.body.appendChild(backdrop);
    const release = holdFocus(backdrop.querySelector(".modal"));
    let box = null;
    const close = () => { if (!box) return; box.destroy(); box = null; backdrop.remove(); release(); resolve(); };
    box = create(backdrop, { verb: "Add", readOpts: opts.readOpts, button: backdrop.querySelector(".modal-ok"),
      onUse: async (parsed) => { const done = (await opts.onUse(parsed)) !== false; if (done) close(); return done; } });
    backdrop.querySelector(".modal-cancel").addEventListener("click", close);
    backdrop.querySelector(".modal-close").addEventListener("click", close);
    backdrop.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } });
    setTimeout(() => { if (box) box.focus(); }, 0);
  });
}

module.exports = { syncStart, focusStart, openDialog, draftOf, keepDraft };
