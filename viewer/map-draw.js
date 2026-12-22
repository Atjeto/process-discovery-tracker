/*
 * map-draw.js: the process map drawn as soon as a step changes (contract
 * C29, ADR-0031). The map is written by one program, the pipeline's own
 * writer (normalization/bpmn_observed.py): normalize.py --mine writes the
 * project's map files with it, and draw_map.py draws the same map for the
 * screen from the steps the window holds, in a moment and without an
 * analysis. So the map on screen, the PDD's and the exported one are one
 * drawing.
 *
 * request(session) resolves { ok, xml, error, current }: one drawing runs at
 * a time, and while it runs only the newest request waits; an older one
 * resolves with current: false (the caller keeps what it shows). A project
 * asked for again unchanged gets the drawing it had.
 *
 * Pure but for the `draw` it is given (createMapDraw) or the IPC.
 */

"use strict";

/* What the map is drawn from, as JSON text: the parts of annotations.json the
   writer reads, the transactions, the application names and the manifest. */
const PARTS = ["steps", "analyst_notes", "attachments", "document", "excluded_ranges", "pattern_run"];
function projectText(session) {
  const s = session || {};
  const anno = s.annotations || {};
  const annotations = {};
  for (const k of PARTS) if (anno[k] !== undefined) annotations[k] = anno[k];
  const stats = s.stats || {};
  return JSON.stringify({
    annotations, case_stats: stats.case_stats || null,
    app_names: (stats.meta && stats.meta.app_names) || null, manifest: s.manifest || {},
  });
}

/* The rules above for any program that writes something from the project:
   `draw` runs it, `text` is what it is given, `empty` the values of a result
   without one (the map's { xml: "" }, the page's { page: null }). */
function createDraw({ draw, text: textOf, empty }) {
  let last = null;      // { folder, text, result }: the newest drawing made
  let waiting = null;   // { folder, text, resolve }: the newest request not started
  let running = false;

  async function run() {
    if (running || !waiting) return;
    running = true;
    const job = waiting;
    waiting = null;
    let r;
    try { r = await draw({ sessionFolder: job.folder, project: job.text }); }
    catch (e) { r = { ok: false, error: (e && e.message) || String(e) }; }
    const result = { ok: !!(r && r.ok), error: (r && r.error) || "" };
    for (const k of Object.keys(empty)) result[k] = (r && r[k]) || empty[k];
    // A failure is not kept: asked again, it is tried again.
    last = result.ok ? { folder: job.folder, text: job.text, result } : null;
    running = false;
    job.resolve(Object.assign({ current: !waiting }, result));
    run();
  }

  function request(session) {
    const folder = session && session.sessionFolder;
    const text = textOf(session);
    if (last && !waiting && !running && last.folder === folder && last.text === text) {
      return Promise.resolve(Object.assign({ current: true }, last.result));
    }
    if (waiting) waiting.resolve(Object.assign({ ok: false, error: "", current: false }, empty));
    return new Promise((resolve) => { waiting = { folder, text, resolve }; run(); });
  }
  return { request, busy: () => running || !!waiting };
}

const createMapDraw = (draw) => createDraw({ draw, text: projectText, empty: { xml: "" } });

let _shared = null;
function shared() {
  if (!_shared) _shared = createMapDraw((p) => require("./ipc.js").drawMap(p));
  return _shared;
}

module.exports = {
  createDraw, createMapDraw, projectText,
  request: (session) => shared().request(session),
  busy: () => (_shared ? _shared.busy() : false),
};
