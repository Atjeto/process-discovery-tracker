"use strict";

/*
 * project-card.js: what the project is and what it holds, on the Document
 * page under the list of contents: its name, who recorded it, its
 * transactions and steps in one line; the video and the transcript, a row
 * each with what it holds and its acts; a hand-off's version when it is
 * opened read only; and a warning line only when a marker problem, a missing
 * file, a check that could not run or an app recorded with less detail needs
 * one.
 */

const State = require("../state.js");
const { escapeHtml, escapeAttr, recordingStartMs, sinceStart } = require("../dom.js");
const TM = require("../transcript-model.js");
const RunsModel = require("../runs-model.js");
const SessionSummary = require("../session-summary.js");
const { isVideoCopy } = require("../analyst-files.js");
const VideoChain = require("../video-chain.js");
const AC = require("../analyst-content.js");
const RO = require("../read-only.js");
const Handoff = require("../handoff.js");
const SmeGives = require("../sme-gives.js");
const { stageError, technicalDetail } = require("../checklist.js");

function _plural(n, one, many) { return n + " " + (n === 1 ? one : many); }

/* The project's sources (plan D5, the owner 2026-11-12): a small table of
   two rows, the video and the transcript, each saying what it holds, then
   its acts, each named with its object, so no two acts of one name stand
   side by side (the Attach video flow syncs it with two clicks,
   flow-view-video.attachVideo; the transcript acts are delegated by id in
   flow-view-transcript.js). C23 (2.0.6): a project holds several of each.
   One video: its file's name, Replace, Remove and Add; several: how many
   (the names in the tooltip), and Add (each one's acts are on the
   Timeline's Videos lane). The same for the transcripts (each one's acts on
   the Transcript lane). A project opened read only shows the rows without
   acts. */
function sourcesHtml(sess) {
  const clips = VideoChain.clipsOf(sess && sess.annotations);
  const found = new Set(((sess && sess.videos) || []).filter((v) => v && v.path).map((v) => v.id));
  const baseName = (p) => String(p || "").split(/[\\/]/).filter(Boolean).pop() || "";
  const nameOf = (c) => baseName(c.path) || "video";
  const recorded = !!(sess && (sess.events || []).length);
  const addTitle = "Add a video" + (recorded
    ? ": the first is synced with two clicks, the others go after it."
    : ": it goes after the last one, back to back.");
  const btn = (id, title, label, clip) => '<button type="button" class="link-btn" id="' + id + '"' +
    (clip ? ' data-clip="' + escapeAttr(clip) + '"' : "") + ' title="' + escapeAttr(title) + '">' + escapeHtml(label) + "</button>";
  let video, videoActs;
  if (clips.length > 1) {
    const missing = clips.filter((c) => !found.has(c.id)).length;
    video = '<span data-summary="video" title="' + escapeAttr(clips.map((c, i) => (i + 1) + ". " + nameOf(c) +
        (found.has(c.id) ? "" : " (not found)")).join("\n")) + '">' + clips.length + " videos" +
        (missing ? ", " + missing + " not found" : "") + "</span>";
    videoActs = [btn("btn-add-video", addTitle, "Add a video...")];
  } else if (clips.length === 1 && found.has(clips[0].id)) {
    // Remove (lane CC), Attach's inverse: only for the video the analyst attached.
    const copy = isVideoCopy(clips[0].path);
    video = '<span data-summary="video">' + escapeHtml(nameOf(clips[0])) + "</span>";
    videoActs = [
      btn("btn-attach-video", "Put another video in place of this one" + (recorded ? ", then sync it." : ".") +
        " Ctrl+Z brings this one back.", "Replace the video...", clips[0].id),
      btn("btn-remove-video", copy ? "Take the video and its copy in the project folder out. Ctrl+Z brings both back."
        : "Take the video out of this project. Ctrl+Z brings it back.", "Remove the video", clips[0].id),
      btn("btn-add-video", addTitle, "Add a video..."),
    ];
  } else if (!clips.length && sess && sess.recordingAvailable) {
    // The recording's own video: another takes its place.
    video = '<span data-summary="video">' + escapeHtml(baseName(sess.recordingPath) || "Video") + "</span>";
    videoActs = [btn("btn-attach-video", "Attach another video in place of this one, then sync it with two clicks.", "Replace the video...")];
  } else {
    // None, or the one video's file is not found here (Attach finds it: it keeps its place).
    video = '<span data-summary="video">No video</span>';
    videoActs = [btn("btn-attach-video", "Attach a video of the recording, then sync it with two clicks.", "Attach a video...")];
  }
  const parts = TM.transcriptsOf(sess);
  let transcript, transcriptActs;
  if (parts.length > 1) {
    transcript = '<span data-summary="transcript">' + parts.length + " transcripts</span>";
    transcriptActs = [btn("btn-add-transcript", TM.ADD_TITLE, "Add a transcript...")];
  } else if (parts.length || (sess && sess.transcriptError)) {
    // The file the transcript was made from, when it says so (transcript_import.py's source_file).
    const from = parts.length ? baseName(parts[0].transcript && parts[0].transcript.source_file) : "";
    transcript = '<span data-summary="transcript">' + escapeHtml(parts.length ? from || "Transcript" : "The transcript cannot be read") + "</span>";
    transcriptActs = [btn("btn-attach-transcript", TM.REPLACE_TITLE, "Replace the transcript..."),
      btn("btn-remove-transcript", TM.REMOVE_TITLE, "Remove the transcript")]
      .concat(parts.length && clips.length > 1 ? [btn("btn-add-transcript", TM.ADD_TITLE, "Add a transcript...")] : []);
  } else {
    transcript = '<span data-summary="transcript">No transcript</span>';
    transcriptActs = [btn("btn-attach-transcript", TM.ATTACH_TITLE, "Attach a transcript...")];
  }
  const readOnly = RO.isReadOnly(sess);
  const row = (key, head, what, acts) => '<tr data-source="' + key + '"><th scope="row">' + head + "</th><td>" + what + "</td>" +
    (readOnly ? "" : '<td class="ov-source-acts">' + acts.join(" ") + "</td>") + "</tr>";
  return '<table class="ov-sources" id="ov-sources"><caption class="sr-only">The video and the transcript of this project</caption><tbody>' +
    row("video", "Video", video, videoActs) + row("transcript", "Transcript", transcript, transcriptActs) + "</tbody></table>";
}

/* The project in one line: its name (the document title once written,
   P3.9), who recorded it (the SME's name when the capture app's Profile set
   one, else the Windows login), its transactions, the reference
   transaction's steps (not every transaction's: the process has that many
   steps). The video and the transcript are rows of their own under it
   (sourcesHtml, plan D5). `state` is pathState, or null before the project
   is analyzed (the parts that need the runs are left out). */
function summaryLine(sess, state) {
  const s = SessionSummary.computeSummary(sess);
  const m = (sess && sess.manifest) || {};
  // The document title, else the analyst-given name (manifest.label: a
  // project made in the viewer, C16), else the request's name or code, else
  // the folder's name; never the capture app's default request ("Default
  // engagement", lane FX1). The hand-off's file names use the same name.
  const folderName = String((sess && sess.sessionFolder) || "").split(/[\\/]/).filter(Boolean).pop() || "";
  const login = s ? s.worker : ((m.config && m.config.worker && m.config.worker.id) || "");
  const sme = SessionSummary.smeName(m) || login;
  const shown = SessionSummary.displayName(sess, folderName);
  // AD-30, lane FX3 (validation pass 3, F23): the request shows on the
  // line, its code next to its name: beside the name when the capture's
  // request names the project, else as a part of its own once the document
  // title or the recording's name names it. Never the capture app's
  // defaults. 2.0.1: the request the analyst writes in the document wins.
  const docReq = SessionSummary.documentRequest(sess);
  const reqName = docReq ? "" : SessionSummary.requestName(m);
  const reqCode = docReq ? "" : SessionSummary.requestCode(m);
  const reqText = docReq || SessionSummary.requestOf(m);
  const namesProject = !docReq && !!reqText && (shown === reqName || shown === reqCode);
  const parts = ['<strong class="ov-summary-name">' + escapeHtml(shown) + "</strong>" +
    (namesProject && shown === reqName && reqCode && reqCode !== reqName
      ? ' <span class="ov-summary-code" data-summary="request">(' + escapeHtml(reqCode) + ")</span>" : "")];
  if (reqText && !namesProject) parts.push('<span data-summary="request">Request: ' + escapeHtml(reqText) + "</span>");
  // A project made from a video or from nothing (C16) was not recorded by anyone.
  if (sme && !["video", "blank"].includes(m.source)) parts.push("recorded by " + escapeHtml(sme));
  if (state) {
    const runs = state.runs.length;
    parts.push('<span data-summary="runs">' + (state.implicit ? AC.IMPLICIT_TRANSACTION
      : runs ? _plural(runs, "transaction", "transactions") : "No transactions") + "</span>");
    if (state.pattern) {
      parts.push('<span data-summary="steps">' + _plural(state.refStepCount, "step", "steps") + "</span>");
    }
  }
  // AD-30: the tooltip names the request (only when one was set), never as
  // the project: that word is what is opened.
  const request = reqText;
  const analyzed = s && s.analyzedAt ? new Date(s.analyzedAt).toLocaleString() : "";
  const title = [request ? "Request: " + request : "", analyzed ? "Analyzed " + analyzed : ""]
    .filter(Boolean).join(" · ");
  return '<div class="ov-summary-line"' + (title ? ' title="' + escapeAttr(title) + '"' : "") + ">" +
    parts.join(" · ") + "</div>";
}

/* The warning lines, each only when there is something to say: the marker
   problems (with their fixes), files missing from the copy, the run check
   that could not run (C12: said, never shown as a measured negative), and the
   apps the recorder saw with less detail (analysis.json `coverage_caveat`,
   capture_detail.py; the findings that once held it are cut, lane FX1). */
function _summaryWarnings(sess) {
  const out = [];
  const problems = SessionSummary.detectMarkerProblems((sess && sess.events) || []);
  const origin = recordingStartMs(sess);
  for (const p of problems) {
    // The one clock: the time since the recording started, as the Timeline shows it.
    const time = sinceStart(p.timestamp, origin);
    // AD-29: each line names the transaction. A label that only numbers it
    // ("Transaction 2", or "Run 2" in a recording made before 2.0.0) says
    // nothing the line does not, so it is left out, as in Process.
    const named = p.label && !RunsModel.numberOnlyLabel(p.label) ? ' "' + escapeHtml(p.label) + '"' : "";
    let text = "", fix = "";
    if (p.kind === "dangling_start") {
      text = "The transaction" + named + " at " + time + " has no end.";
      fix = '<button class="summary-fix" data-fix="close-start">End it where the recording ends</button>';
    } else if (p.kind === "orphan_end") {
      text = "The end at " + time + " has no open transaction to end.";
      if (p.eventId) {
        fix = '<button class="summary-fix" data-fix="delete-end" data-event-id="' +
          escapeAttr(p.eventId) + '">Remove this end</button>';
      }
    } else if (p.kind === "short_case") {
      text = "The transaction" + named + " at " + time + " is only " + Math.round((p.durationMs || 0) / 1000) +
        "s long (accidental?)";
    }
    out.push('<div class="summary-problem"><span class="p-text">⚠ ' + text + "</span>" + fix + "</div>");
  }
  const integ = sess && sess.integrity;
  if (integ && integ.missing && integ.missing.length) {
    const n = integ.missing.length;
    const names = integ.missing.slice(0, 6).map(escapeHtml).join(", ");
    out.push('<div class="summary-problem"><span class="p-text">⚠ ' + n + " file" + (n === 1 ? "" : "s") +
      " recorded in this project " + (n === 1 ? "is" : "are") + " missing (the folder may have been " +
      "copied incompletely): " + names + (n > 6 ? ", …" : "") + ".</span></div>");
  }
  const analysis = (sess && sess.analysis) || {};
  if (!analysis.case_quality) {
    const err = stageError(analysis, "case_quality");
    if (err) {
      out.push('<div class="analysis-note ov-stage-not-run">' + escapeHtml("The transaction check could not run " +
        "on this recording, so the transactions are not compared and the map is not drawn.") + "</div>" + technicalDetail(err));
    }
  }
  // C24 (lane C): a file the SME added that did not come with the project.
  for (const name of _smeMissing(sess)) {
    out.push('<div class="summary-problem ov-sme-missing"><span class="p-text">⚠ ' + escapeHtml(SmeGives.missingLine(name)) + "</span></div>");
  }
  const coverage = analysis.coverage_caveat && typeof analysis.coverage_caveat.claim === "string"
    ? analysis.coverage_caveat : null;
  if (coverage) {
    out.push('<div class="summary-problem ov-coverage"><span class="p-text">⚠ ' + escapeHtml(coverage.claim) + "</span></div>");
  }
  return out.join("");
}

/* C24 (lane C): the names of the files the SME added that are not in the
   project folder, as the project's open found them (flow-view.js
   adoptSmeFiles sets `smeFilesMissing`). */
function _smeMissing(sess) {
  const list = sess && sess.smeFilesMissing;
  return Array.isArray(list) ? list.filter((n) => typeof n === "string" && n) : [];
}

/* Lane HV (contract C20): the line of a hand-off opened read only, "Version
   2, handed off 2026-09-25 by rasha · Read only", what changed in its
   tooltip; "" for a project the analyst works on. Lane MW: a project open
   for editing in another window says so instead (#ov-elsewhere). */
function _handoffLineHtml(sess) {
  if (!RO.isReadOnly(sess)) return "";
  if (RO.isOpenElsewhere(sess)) {
    return '<div class="ov-handoff" id="ov-elsewhere" title="' +
      escapeAttr("Changes are made in the window where this project was opened first. Opened again once that window closes, it can be changed here.") +
      '">' + escapeHtml(RO.ELSEWHERE_LINE) + "</div>";
  }
  const entry = Handoff.latest(sess.annotations);
  const title = entry && entry.note ? "What changed in this version: " + entry.note : "";
  return '<div class="ov-handoff" id="ov-handoff"' + (title ? ' title="' + escapeAttr(title) + '"' : "") + ">" +
    escapeHtml(Handoff.readOnlyLine(entry)) + "</div>";
}

function summaryHtml(sess, state) {
  const line = summaryLine(sess, state);
  const warn = state ? _summaryWarnings(sess) : "";
  return '<div class="ov-summary" id="ov-summary">' + _handoffLineHtml(sess) + line + sourcesHtml(sess) +
    (warn ? '<div class="ov-summary-warn">' + warn + "</div>" : "") + "</div>";
}

function wireSummary(host) {
  host.querySelectorAll("#ov-summary .summary-fix").forEach((btn) => {
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      // Lazy require: flow-view requires this module at load.
      const Flow = require("./flow-view.js");
      let saved = false;
      if (btn.dataset.fix === "close-start") {
        const evs = (State.getSession() && State.getSession().events) || [];
        if (evs.length) saved = await Flow.queueSyntheticMarker(evs[evs.length - 1].timestamp, "end");
      } else if (btn.dataset.fix === "delete-end") {
        saved = await Flow.queueMarkerDelete(btn.dataset.eventId);
      }
      if (saved) btn.textContent = "Done";
      else btn.disabled = false;
    });
  });
  _wireVideoActs(host);
}

/* The video row's acts (plan D5): Attach a video (or Replace the video),
   Remove the video and Add a video. Lazy require: flow-view-video.js wires
   DOM controls at require() time. */
function _wireVideoActs(host) {
  const Video = () => require("./flow-view-video.js");
  const attachVideo = host.querySelector("#ov-summary #btn-attach-video");
  if (attachVideo) {
    attachVideo.addEventListener("click", () => (attachVideo.dataset.clip ? Video().replaceVideo(attachVideo.dataset.clip) : Video().attachVideo()));
  }
  const addVideo = host.querySelector("#ov-summary #btn-add-video");
  if (addVideo) addVideo.addEventListener("click", () => Video().attachVideo());
  const removeVideo = host.querySelector("#ov-summary #btn-remove-video");
  if (removeVideo) removeVideo.addEventListener("click", () => Video().removeVideo(removeVideo.dataset.clip));
}

module.exports = { summaryLine, sourcesHtml, summaryHtml, wireSummary };
