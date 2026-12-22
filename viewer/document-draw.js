"use strict";

/*
 * document-draw.js: the PDD as the Document page shows it (contract C30),
 * asked for as soon as the project changes. The page is written by one
 * program, the PDD's own writer (normalization/pdd_export.py through
 * draw_page.py), from the project the window holds, with no analysis: so the
 * page and the Word file cannot say different things.
 *
 * request(session, chosen) resolves { ok, page: { blocks, map }, error,
 * current } by the rules of map-draw.js: one runs at a time, the newest
 * request waits, the same project is written once. `chosen`: { asIs, toBe,
 * handoff }: whether an edited map is chosen for the PDD and its file is there,
 * and the version of a hand-off opened to read.
 */

const { createDraw } = require("./map-draw.js");

/* What the page is written from, as JSON text. Everything the analyst wrote
   counts except what the page never shows. */
const NOT_SHOWN = ["opened_runs", "analyst_notes", "sme_answers_dismissed", "sme_files_adopted", "marker_edits"];
function pageText(session) {
  const s = session || {};
  const annotations = Object.assign({}, s.annotations || {});
  for (const k of NOT_SHOWN) delete annotations[k];
  const stats = s.stats || {};
  return JSON.stringify({
    annotations, case_stats: stats.case_stats || null, app_names: (stats.meta && stats.meta.app_names) || null,
    pictures: (stats.meta && stats.meta.pictures) || null,
    manifest: s.manifest || {}, as_is: !!s.asIs, to_be: !!s.toBe, handoff: s.handoff || null,
  });
}

let _shared = null;
function request(session, chosen) {
  if (!_shared) _shared = createDraw({ draw: (p) => require("./ipc.js").drawPage(p), text: pageText, empty: { page: null } });
  return _shared.request(Object.assign({}, session, chosen));
}

module.exports = { request, pageText, busy: () => (_shared ? _shared.busy() : false) };
