/*
 * step-seen.js: where the selected step was seen, the right of the Process
 * page's step card (ADR-0031): the video at the step's moment, or its
 * screenshots, then *Seen in*, one chip for every time the step was done
 * ("1 at 0:14"), and what was said then. Always there while a step is
 * selected and has any of it; the card takes the whole width otherwise.
 *
 * A chip selects that time (steps-view.js: the screenshots, what was said and
 * the times are that time's own; the name, the description and what happens
 * next are the step's, wherever it was done). Play plays the time on screen,
 * from its start to its end. The video shows only a moment of the time
 * selected: one the video does not cover hides it, with one line saying so;
 * a step without a time shows the video's start, and a frame of it is taken
 * only once the analyst played it to the step's moment.
 *
 * The screenshots and what was said are drawn by the step card's own code
 * (step-editor.js `shotsHost` and `saidHost`), so they save by the same
 * handlers. The Timeline has its own video: there the step opens in the pane
 * beside it, and this column is not on the page.
 */

"use strict";

const State = require("../state.js");
const { escapeHtml, escapeAttr, toast, recordingStartMs, sinceStart } = require("../dom.js");
const RunsModel = require("../runs-model.js");
const { mapNodeLabel } = require("../process-map-levels.js");
const StepFacts = require("../step-facts.js");
const Video = require("./flow-view-video.js");
const SPM = require("../sub-process-maps.js");
const AC = require("../analyst-content.js");
const MarkerEdits = require("../marker-edits.js");
const TE = require("../time-edits.js");

let _id = null;        // the time of the step on screen (a step id)
let _cuedId = null;    // the one the video was last cued to
let _stopAt = null;    // where Play stops, in seconds into the video
let _onPick = null;    // what a chip does (steps-view.js)
/* The analyst moved the video (played it, or dragged its position) since it
   was cued; a seek this module makes itself (`_selfSeek`) is not theirs. A
   frame for a step without a time is taken only once they chose its moment. */
let _moved = false;
let _selfSeek = false;

const $ = (id) => document.getElementById(id);
function _session() { return State.getSession(); }
function _steps() {
  const s = _session();
  return (s && s.annotations && s.annotations.steps) || [];
}
/* A step by id at any level (C19), or null. */
function _find(id) {
  const hit = SPM.findStep(_steps(), id);
  return hit ? hit.step : null;
}

/* Lane E-1: whether the name of a step just marked on the Timeline takes the
   focus: only while the video is paused (the analyst stopped to write), never
   while it plays (the next S is the next step, Space still pauses), and never
   in a project open read only. Pure. */
function nameTakesFocus(o) {
  const x = o || {};
  return !x.playing && !x.readOnly;
}

/* The occurrences of a map box: the runs' visible steps with that label, in
   run order; a step outside every run joins when it is the focus. At a level
   below the main one (C19, `path`), the visible steps with that label in
   every visit of that level, in transaction order. */
function occurrences(label, runs, focus, path) {
  const out = [];
  if (path && path.length) {
    for (const v of SPM.levelVisits(runs.map((r) => r.members), path)) {
      for (const st of v.visible) if (mapNodeLabel(st) === label) out.push({ step: st, run: runs[v.t], list: v.visible });
    }
  } else {
    for (const r of runs) {
      for (const st of r.visible) if (mapNodeLabel(st) === label) out.push({ step: st, run: r, list: r.visible });
    }
  }
  if (focus && !out.some((o) => o.step.step_id === focus.step_id)) out.push({ step: focus, run: null });
  return out;
}

/* The occurrences open (time-edits.js isOpen; the owner, after 2.0.3: "you
   always add steps sequentially"): a step of the analyst's being marked,
   nothing after it yet, at the main level (`path` []). A Set of step ids. */
function _openIds(occ, path) {
  const s = _session();
  const sp = Video.timelineSpan();
  if (!s || !sp || (path && path.length)) return new Set();
  const moments = TE.markerMoments(MarkerEdits.currentMarkerEvents(MarkerEdits.sessionMarkerView(s)));
  return new Set(occ.filter((o) => AC.stepTimeMovable(o.step) && TE.isOpen({ startMs: Date.parse(o.step.time_range.start),
    endMs: Date.parse(o.step.time_range.end) }, sp.endMs, moments)).map((o) => o.step.step_id));
}

/* The lengths of the videos whose file holds none (a recorded .webm reports
   Infinity), measured off screen (_measure), in seconds by file URL; NaN
   while one is measured. */
const _measured = new Map();

/* The panel's video length in ms, NaN while unknown. */
function _lengthMs() {
  const v = $("sp-video");
  const d = v ? v.duration : NaN;
  if (Number.isFinite(d) && d > 0) return d * 1000;
  const m = v ? _measured.get(v.getAttribute("src")) : undefined;
  return Number.isFinite(m) && m > 0 ? m * 1000 : NaN;
}

/* Measure the length of the video at `src` when its file holds none: a copy
   off screen is sought past its end, which makes the browser find it, so the
   panel's own video is never moved for it. The rows are drawn again once it
   is known (the ones past the end then say so). */
function _measure(src) {
  if (!src || _measured.has(src)) return;
  _measured.set(src, NaN);
  const m = document.createElement("video");
  m.muted = true;
  m.preload = "metadata";
  let over = false;
  const done = (secs) => {
    if (over) return;
    over = true;
    m.removeAttribute("src");
    try { m.load(); } catch (_) { /* nothing loaded */ }
    if (!(Number.isFinite(secs) && secs > 0)) { _measured.delete(src); return; }
    _measured.set(src, secs);
    const v = $("sp-video");
    if (_id && v && v.getAttribute("src") === src) refresh();
  };
  m.addEventListener("loadedmetadata", () => {
    if (Number.isFinite(m.duration)) { done(m.duration); return; }
    m.addEventListener("durationchange", () => { if (Number.isFinite(m.duration)) done(m.duration); });
    m.currentTime = 1e101;
  }, { once: true });
  m.addEventListener("error", () => done(NaN), { once: true });
  setTimeout(() => done(NaN), 20000);
  m.src = src;
}

/* C23 (2.0.6): the video of the chain the panel shows for `step`: the one
   showing its start, else (a step without a time, or one no video shows)
   the one in the Timeline's player, else the first one found. */
function _clipOf(step) {
  const start = Date.parse(step && step.time_range && step.time_range.start);
  const hit = Number.isFinite(start) ? Video.clipAtMs(start) : null;
  if (hit && hit.clip.file) return hit.clip;
  const cur = Video.currentClip();
  return cur && cur.file ? cur : (Video.chainOf().find((c) => c.file) || null);
}

/* Where a step's moment is in its video (StepFacts.videoMoment, `at` and
   `to` in that video's file): a moment no video of the chain shows is
   outside; without a video placed on the clock, unplaced. */
function _moment(step) {
  const start = Date.parse(step && step.time_range && step.time_range.start);
  if (!Number.isFinite(start)) return { kind: "untimed" };
  const hit = Video.clipAtMs(start);
  if (hit && hit.clip.file) {
    const len = hit.span.endMs != null ? hit.span.endMs - hit.span.fileStartMs : _lengthMs();
    return StepFacts.videoMoment(step, hit.span.fileStartMs, len);
  }
  const placed = Video.chainOf().some((c) => c.file && Video.clipSpan(c));
  return placed ? { kind: "outside", at: NaN } : { kind: "unplaced" };
}

/* What a moment's time is in (lane FX3, F22): the recording, else the
   video of a project made without one, else nothing (a project with
   neither has no clock). */
function _clockNoun() {
  const s = _session();
  if (!s || AC.hasRecording(s)) return "recording";
  return s.recordingAvailable ? "video" : "";
}

/* "This step has no time in the recording", or "in the video" in a project
   made from one (lane FX3, F22): the lead of the two lines below that need a
   video, so never a project with no clock. */
function _noTime() {
  return "This step has no time in the " + (_clockNoun() || "video");
}

/* The line under the video for a step without a time, after _noTime(). */
const UNTIMED_NOTE = ": play the video to its moment, then Add, Screenshot takes that frame.";

/* The chips: one per time the step was done. The transaction by its number,
   when the project has two or more, then the moment on the one clock. */
function chipsHtml(occ, runCount, selectedId, origin, noun, open) {
  const inRun = new Set();
  return occ.map((o) => {
    const again = !!o.run && inRun.has(o.run.caseId);
    if (o.run) inRun.add(o.run.caseId);
    const st = o.step;
    const at = sinceStart(st.time_range && st.time_range.start, origin);
    const where = !o.run ? "outside" : runCount > 1 ? String(o.run.ordinal) : "";
    const text = where && at ? where + " at " + at : where || at || "no time";
    const on = st.step_id === selectedId;
    return '<button type="button" class="sp-occ' + (on ? " focus" : "") + '" data-step-id="' + escapeAttr(st.step_id) + '" aria-pressed="' + on +
      '" title="' + escapeAttr(StepFacts.occurrenceLine(st, o.run, again, origin, noun, !!(open && open.has(st.step_id)))) + '">' + escapeHtml(text) + "</button>";
  }).join("");
}

/* Draw the column for `step` (null: none selected). `onPick(stepId)`: a chip
   was chosen. Called after the step card drew the screenshots and what was
   said into their hosts. */
function show(step, onPick) {
  const aside = $("step-seen");
  if (!aside) return;
  if (onPick) _onPick = onPick;
  _id = step ? step.step_id : null;
  if (step) aside.dataset.stepId = step.step_id; else delete aside.dataset.stepId;
  const video = $("sp-video"), note = $("sp-video-note"), play = $("btn-step-watch"), seen = $("step-seen-in");
  if (!step) {
    if (video && !video.paused) video.pause();
    _cuedId = null;
    aside.hidden = true;
    return;
  }
  const s = _session();
  const runs = RunsModel.buildRuns(s.stats, _steps()).runs;
  const loc = SPM.findStep(_steps(), step.step_id);
  const path = loc ? loc.path : [];
  const occ = occurrences(mapNodeLabel(step), runs, step, path);
  const m = Video.chainOf(s).some((c) => c.file) ? _moment(step) : null;
  const clip = m ? _clipOf(step) : null;
  const src = clip ? Video.fileUrl(clip.file) : "";
  if (!src || m.kind === "unplaced") { if (!video.paused) video.pause(); video.removeAttribute("src"); video.hidden = true; }
  else {
    // Another video starts at 0: the step is cued again.
    if (video.getAttribute("src") !== src) { video.setAttribute("src", src); _cuedId = null; }
    video.hidden = m.kind === "outside";
  }
  const text = !m ? "" : m.kind === "outside" ? StepFacts.NOT_COVERED + "." : m.kind === "untimed" ? _noTime() + UNTIMED_NOTE : "";
  note.textContent = text;
  note.hidden = !text;
  play.hidden = !m || m.kind !== "covered";
  const timed = occ.some((o) => AC.hasTime(o.step));
  const chips = occ.length > 1 || timed;
  seen.hidden = !chips;
  seen.innerHTML = !chips ? "" : '<span class="step-seen-lead">' + (runs.length > 1 ? "Seen in transaction" : "Seen at") + "</span>" +
    chipsHtml(occ, runs.length, step.step_id, recordingStartMs(s), _clockNoun(), _openIds(occ, path));
  $("btn-step-jump").hidden = !AC.hasTime(step);
  const drawn = (id) => !!($(id) && $(id).childElementCount);
  // Only screenshots the analyst added: seen nowhere, and they have a title of their own.
  const seenSomewhere = chips || !video.hidden || drawn("step-seen-said");
  $("step-seen-head").hidden = !seenSomewhere;
  aside.hidden = !(seenSomewhere || drawn("step-seen-shots"));
  if (_cuedId !== step.step_id) _cue(step.step_id);
}

function refresh() { const st = _id && _find(_id); if (st) show(st); }

/* The video at the step's start, paused. Before it has loaded, the time set
   is where it starts once it has. A step without a time is cued to the
   video's start, and a moment the video does not cover is not cued (the video
   is hidden then). */
function _cue(stepId) {
  _cuedId = stepId;
  _moved = false;
  const video = $("sp-video");
  const step = _find(stepId);
  _stopAt = null;
  if (!video || !video.getAttribute("src") || !step) return;
  if (!video.paused) video.pause();
  const m = _moment(step);
  const clip = _clipOf(step);
  const at = m.kind === "covered" ? m.at : m.kind === "untimed" ? (clip ? clip.in_ms / 1000 : 0) : NaN;
  if (isFinite(at) && at >= 0 && Math.abs((video.currentTime || 0) - at) > 0.001) {
    _selfSeek = true;
    video.currentTime = at;
  }
}

/* Where "A frame of the video" takes the frame for step `stepId`
   (views/analyst-ui.js), so it never saves another step's frame:
     { video }  this column's video, when it shows this step at its moment
                (cued there, or moved by the analyst, which is the only way
                for a step without a time);
     { at }     the step's start, in seconds into the video, when it does not
                (the frame is read from a copy of the video, off screen);
     { why }    no frame can be taken, and why.
   `src` is the video's file URL. */
function frameSource(stepId) {
  const s = _session();
  const step = _find(stepId);
  const clip = s && step ? _clipOf(step) : null;
  if (!s || !step || !clip) return { why: "There is no video to take a frame from." };
  const src = Video.fileUrl(clip.file);
  // C23: where that video's file starts on the clock (the frame's moment).
  const sp = Video.clipSpan(clip);
  const baseMs = sp ? sp.fileStartMs : NaN;
  const m = _moment(step);
  if (m.kind === "outside") return { why: StepFacts.NOT_COVERED + ": no frame of it can be taken." };
  if (m.kind === "unplaced") return { why: "The video cannot be lined up with the project, so no frame of this step can be taken." };
  const onTimeline = State.getLevel() === "flow";
  const video = $("sp-video");
  const shown = !onTimeline && _id === stepId && !!video && !video.hidden && video.getAttribute("src") === src;
  if (shown && (m.kind === "covered" || _moved)) return { video, src, baseMs };
  // On the Timeline the step is beside the Timeline's own video; a step
  // without a time takes the frame it shows now (the analyst played it to the
  // step's moment).
  if (onTimeline && m.kind === "untimed") {
    const main = $("video");
    const cur = Video.currentClip();
    if (main && cur && cur.file && main.getAttribute("src")) {
      const sp2 = Video.clipSpan(cur);
      return { video: main, src: Video.fileUrl(cur.file), baseMs: sp2 ? sp2.fileStartMs : NaN };
    }
  }
  if (m.kind === "covered") return { at: m.at, src, baseMs };
  return { why: _noTime() + ": play the video to its moment first, then add the frame." };
}

/* Play the step on screen, from its start to its end (or its video's end,
   whichever comes first). */
function play() {
  const step = _id && _find(_id);
  const video = $("sp-video");
  const clip = step ? _clipOf(step) : null;
  const m = clip ? _moment(step) : null;
  if (!m || !video) { toast("No video is linked to this project.", "error"); return; }
  if (m.kind !== "covered") { toast(m.kind === "untimed" ? _noTime() + "." : StepFacts.NOT_COVERED + ".", "error"); return; }
  const from = m.at;
  const sp = Video.clipSpan(clip);
  const out = sp && sp.endMs != null ? (sp.endMs - sp.fileStartMs) / 1000 : Infinity;
  const to = Math.min(m.to != null ? m.to : NaN, out);
  const main = $("video");
  if (main && !main.paused) main.pause();
  _cuedId = _id;
  _stopAt = isFinite(to) && to > from ? to : null;
  const go = () => { _selfSeek = true; video.currentTime = from; video.play().catch(() => {}); };
  if (video.readyState >= 1) go(); else video.addEventListener("loadedmetadata", go, { once: true });
}

/* The video stops when the page is left. */
function pause() {
  const v = $("sp-video");
  if (v && !v.paused) v.pause();
}

(function wire() {
  const aside = $("step-seen");
  if (!aside) return;
  aside.addEventListener("click", (e) => {
    const t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    const chip = t.closest(".sp-occ");
    if (chip) { if (_onPick) _onPick(chip.dataset.stepId); return; }
    if (t.closest("#btn-step-watch")) play();
  });
  const video = $("sp-video");
  if (!video) return;
  video.addEventListener("timeupdate", () => {
    if (_stopAt != null && video.currentTime >= _stopAt) { video.pause(); _stopAt = null; }
  });
  video.addEventListener("play", () => { _moved = true; });
  video.addEventListener("seeked", () => { if (_selfSeek) _selfSeek = false; else _moved = true; });
  // Once the video's length is known the column says which moments it covers.
  // A video whose file holds no length (a recorded .webm) is measured off
  // screen.
  video.addEventListener("loadedmetadata", () => {
    if (!isFinite(video.duration)) _measure(video.getAttribute("src"));
  });
  video.addEventListener("durationchange", () => {
    if (isFinite(video.duration) && video.duration > 0) refresh();
  });
})();

module.exports = { show, play, pause, occurrences, frameSource, nameTakesFocus, chipsHtml };
