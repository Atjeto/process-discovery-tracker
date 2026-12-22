"use strict";
/* C23 (2.0.6): the first video of the chain (external_videos), or the one
   external_video of a project of 2.0.5. */
const firstVideo = (a) => (a && Array.isArray(a.external_videos) && a.external_videos[0]) || (a && a.external_video) || null;
/*
 * The step's video e2e smoke. Launches the REAL viewer on a throwaway profile
 * against a TEMP copy of the demo, analyzed with the current pipeline, and a
 * synthetic 32 s video recorded in the viewer's own window (a canvas and
 * MediaRecorder, kept in the OS temp folder for the next run). Checks:
 *   (a) Attach video copies the video into the project folder (video/) and
 *       stores its path relative to the folder;
 *   (b) on Process, the selected step's card has the video cued at the step's
 *       start and paused; Play plays it from there and stops at its end; a
 *       time of the step the video does not cover says so in the video's
 *       place, with no Play; leaving the page stops it;
 *   (c2) on the Timeline a step's band opens the step in the pane beside the
 *       video, the video at its start and still paused;
 *   (E1-timeline) typed there: Escape puts the name back, Enter saves it,
 *       Ctrl+Z takes it back;
 *   (L) the Timeline's lanes show their names at the left, each with a
 *       tooltip, in the order of the work, and the bar of the whole length's
 *       tooltip says what it is;
 *   (f1) Export, Process map (image) saves the map the PDD prints;
 *   (e) the folder moved to another place still has its video;
 *   (E1-read-only) in a hand-off opened read only the step in the pane is
 *       read, not typed in;
 *   and zero page errors.
 *
 * Screenshots land in this dir (gitignored). A missing Python with the
 * pipeline's dependencies is a hard fail.
 */

const path = require("path");
const fs = require("fs");
const os = require("os");
const { execFileSync } = require("child_process");
const { _electron: electron } = require("playwright-core");
const { launchViewer, logActionError } = require("./throwaway-profile.js");
const { on } = require("./process-page.js");

const REPO = path.resolve(__dirname, "..");
const VIEWER = path.join(REPO, "viewer");
const StepFacts = require(path.join(VIEWER, "step-facts.js"));
const SystemNames = require(path.join(VIEWER, "system-names.js"));
const SRC = path.join(REPO, "sessions", "example-aggregate", "sess-2026-0514-0900");
const electronPath = require(path.join(VIEWER, "node_modules", "electron"));
const VIDEO = path.join(os.tmpdir(), "pdt-e2e-synthetic-32s-v1.webm");
const TRACE = path.join(os.tmpdir(), "pdt-panel-trace-" + process.pid + ".log");
const T = 20000;
const SEP = " " + String.fromCharCode(45) + " ";   // a window title's separator

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
/* Where the smoke is: a step that waits forever (seen once on the CI runner,
   after the owner's review checks) says which one before run-all stops it. */
let phase = "start";
let lastMove = Date.now();
let live = null;          // { v, page } once the viewer is open
let stalled = false;
const at = (p) => { phase = p; lastMove = Date.now(); };
const within = (promise, ms) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error("no answer in " + ms + " ms")), ms))]);
/* What the viewer was doing: its processes' load, and the renderer's
   JavaScript stack (the debugger pauses a page that loops). */
async function diagnose() {
  const info = await within(live.v.app.evaluate(async ({ app, BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    app.getAppMetrics();                      // CPU use is measured between two calls
    await new Promise((r) => setTimeout(r, 1000));
    return { crashed: w ? w.webContents.isCrashed() : null,
      cpu: app.getAppMetrics().map((m) => m.type + " " + Math.round(m.cpu.percentCPUUsage) + "%") };
  }), 10000);
  console.log("[panel-e2e] viewer: " + JSON.stringify(info));
  const wins = await within(live.v.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({
    title: w.getTitle(), visible: w.isVisible(), focused: w.isFocused(), minimized: w.isMinimized(), bounds: w.getBounds(),
    loading: w.webContents.isLoading(), waiting: w.webContents.isWaitingForResponse(), pid: w.webContents.getOSProcessId() }))), 10000);
  console.log("[panel-e2e] windows: " + JSON.stringify(wins));
  if (process.platform === "win32") {
    // The desktop at the stall (CI uploads it) and the windows on it.
    const shot = path.join(process.env.PDT_E2E_STALL_DIR || os.tmpdir(), "pdt-stall-desktop.png");
    const ps = "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; " +
      "$i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); " +
      "$i.Save('" + shot + "'); Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { $_.ProcessName + ': ' + $_.MainWindowTitle }";
    try { console.log("[panel-e2e] desktop windows:" + String.fromCharCode(10) + execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf-8", timeout: 20000 }).trim()); }
    catch (e) { console.log("[panel-e2e] no desktop view: " + String(e.message).split(String.fromCharCode(10))[0]); }
  }
  const cdp = live.cdp;
  if (!cdp) throw new Error("no debugger session");
  const paused = new Promise((r) => cdp.once("Debugger.paused", r));
  await within(cdp.send("Debugger.pause"), 10000);
  const ev = await within(paused, 10000);
  console.log("[panel-e2e] renderer stack:\n" + ev.callFrames.slice(0, 15).map((f) =>
    "    " + (f.functionName || "(anonymous)") + " " + String(f.url).split("/").slice(-2).join("/") + ":" + (f.location.lineNumber + 1)).join("\n"));
}
setInterval(async () => {
  if (stalled || Date.now() - lastMove < 180000) return;
  stalled = true;
  console.log("[panel-e2e] stalled for 3 min at: " + phase);
  try { console.log("[panel-e2e] last calls in the page (when traced):\n" + fs.readFileSync(TRACE, "utf-8").trim().split("\n").slice(-25).map((l) => "    " + l).join("\n")); } catch (_) { /* no trace */ }
  if (live) await diagnose().catch((e) => console.log("[panel-e2e] could not look inside the viewer: " + e.message));
  process.exit(1);
}, 5000).unref();
function record(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  at("after " + name.slice(0, 12));
  console.log(`[${ok ? " OK " : "FAIL"}] ${name}` + (detail ? "  | " + detail : ""));
}
const errText = (e) => { logActionError("panel-smoke", e); return String((e && e.message) || e).split("\n")[0]; };
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf-8"));

function freshSession() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pdt-panel-"));
  for (const f of ["events.jsonl", "manifest.json", "annotations.json"]) fs.copyFileSync(path.join(SRC, f), path.join(tmp, f));
  fs.mkdirSync(path.join(tmp, "screenshots"));
  for (const f of fs.readdirSync(path.join(SRC, "screenshots"))) fs.copyFileSync(path.join(SRC, "screenshots", f), path.join(tmp, "screenshots", f));
  const bundled = path.join(VIEWER, "python", "python.exe");
  for (const py of fs.existsSync(bundled) ? [bundled] : ["python", "python3"]) {
    try { execFileSync(py, [path.join(REPO, "normalization", "normalize.py"), tmp, "--mine"], { cwd: REPO, stdio: "ignore" }); return tmp; }
    catch (_) { /* the next interpreter */ }
  }
  return null;
}

async function open(folder, errs) {
  const v = await launchViewer(electron, { executablePath: electronPath, args: [".", "--session=" + folder], cwd: VIEWER });
  const page = await v.app.firstWindow();
  page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  page.on("pageerror", (e) => errs.push(String(e && e.message ? e.message : e)));
  await page.waitForSelector("#session-loaded", { state: "visible", timeout: T });
  return { v, page };
}

/* The step card's video: where it is, what stands in its place, and Seen in. */
const seenState = (page) => page.evaluate(() => {
  const v = document.getElementById("sp-video"), n = document.getElementById("sp-video-note"), p = document.getElementById("btn-step-watch");
  return { t: v.currentTime, paused: v.paused, hidden: v.hidden, note: n.hidden ? "" : (n.textContent || "").trim(), play: !p.hidden,
    name: (document.getElementById("step-name") || {}).value,
    chips: [...document.querySelectorAll("#step-seen-in .sp-occ")].map((c) => ({ id: c.dataset.stepId, text: c.textContent.trim(), on: c.getAttribute("aria-pressed") === "true" })) };
});

/* Lane PANE: the step opened in place in the Timeline's pane (the Steps
   editor's own fields, in #tp-editor), and what the pane offers on it. */
const paneState = (page) => page.evaluate(() => {
  const ed = document.getElementById("tp-editor");
  const n = ed && ed.querySelector("#step-name");
  const a = document.activeElement;
  const vd = document.getElementById("video");
  return { open: ed ? ed.dataset.stepId : null, input: n ? n.value : null, readOnly: n ? n.readOnly : null,
    system: !!(ed && ed.querySelector("#step-system")), desc: !!(ed && ed.querySelector("#step-desc")),
    verbs: [...document.querySelectorAll("#tp-steps .tp-verb")].filter((b) => !b.hidden && b.getClientRects().length).map((b) => b.textContent.trim()),
    tools: [...document.querySelectorAll("#tp-steps .tp-tools button, #tp-steps .tp-here, #tp-steps .tp-tx-rename, #tp-steps .tp-tx-delete")].length,
    focus: a ? (a.id || a.className || "") : "", row: a && a.classList && a.classList.contains("tp-row") ? a.dataset.stepId : null,
    video: vd ? { t: vd.currentTime, paused: vd.paused } : null };
});

(async () => {
  const S = freshSession();
  if (!S) { console.log("[panel-e2e] FATAL: no Python with the pipeline dependencies"); process.exit(2); }
  const errs = [];
  const temps = [S, TRACE];
  let { v, page } = await open(S, errs).catch((e) => { console.error("FATAL:", e); process.exit(2); });
  live = { v, page };
  // A debugger session from the start: one opened on a page that already
  // loops gets no answer, one enabled before can pause it.
  try { live.cdp = await page.context().newCDPSession(page); await live.cdp.send("Debugger.enable"); } catch (_) { live.cdp = null; }

  // The synthetic video: 32 s, each frame showing its own time.
  if (!fs.existsSync(VIDEO)) {
    await page.evaluate(async (out) => {
      const c = document.createElement("canvas");
      c.width = 320; c.height = 180;
      c.style.cssText = "position:fixed;left:-9999px;top:0";
      document.body.appendChild(c);
      const g = c.getContext("2d");
      const rec = new MediaRecorder(c.captureStream(10), { mimeType: "video/webm;codecs=vp8" });
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      const t0 = performance.now();
      const draw = () => { g.fillStyle = "#123"; g.fillRect(0, 0, 320, 180); g.fillStyle = "#fff"; g.font = "28px monospace";
        g.fillText("video " + ((performance.now() - t0) / 1000).toFixed(1), 20, 100); };
      draw();
      const iv = setInterval(draw, 100);
      rec.start(1000);
      await new Promise((r) => setTimeout(r, 32000));
      await new Promise((r) => { rec.onstop = r; rec.stop(); });
      clearInterval(iv);
      c.remove();
      require("fs").writeFileSync(out, Buffer.from(await new Blob(chunks, { type: "video/webm" }).arrayBuffer()));
    }, VIDEO);
  }
  const manifest = readJson(path.join(S, "manifest.json"));
  const started = Date.parse(manifest.started_at);

  // (a) Attach video: the two-click sync (video t=0 is the recording's 0:15),
  // and the copy into the folder.
  let attach = {};
  try {
    await v.app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, VIDEO);
    await page.locator("#ov-summary #btn-attach-video").click({ timeout: T });
    await page.locator("#video-sync-card .vs-mark").click({ timeout: T });
    await page.locator("#timeline").scrollIntoViewIfNeeded({ timeout: T });
    const at = await page.evaluate((iso) => {
      const tl = document.getElementById("timeline");
      const evs = require("./state.js").getSession().events;
      const f = Date.parse(evs[0].timestamp), l = Date.parse(evs[evs.length - 1].timestamp);
      const r = tl.getBoundingClientRect();
      return { x: r.left + ((Date.parse(iso) - f) / (l - f)) * r.width, y: r.top + 60 };
    }, new Date(started + 15000).toISOString());
    await page.mouse.click(at.x, at.y);
    await page.waitForFunction(() => /Video attached and synced/.test((document.getElementById("toast") || {}).textContent || ""), null, { timeout: 60000 });
    attach = firstVideo(readJson(path.join(S, "annotations.json"))) || {};
  } catch (e) { attach.err = errText(e); }
  const copied = path.join(S, "video", path.basename(VIDEO));
  record("(a) Attach video copies the video into the recording folder (video/) and stores its path relative to the folder",
    !attach.err && attach.path === "video/" + path.basename(VIDEO) && fs.existsSync(copied) &&
      fs.statSync(copied).size === fs.statSync(VIDEO).size && Math.abs(attach.offset_ms - 15000) <= 2500,
    JSON.stringify(attach));
  await page.waitForFunction(() => !!require("./state.js").getSession().recordingAvailable, null, { timeout: T }).catch(() => {});
  const offset = (firstVideo(readJson(path.join(S, "annotations.json"))) || {}).offset_ms || 0;
  const expectAt = (step) => (Date.parse(step.time_range.start) - started - offset) / 1000;
  const anno = readJson(path.join(S, "annotations.json"));
  const run1 = (readJson(path.join(S, "stats.json")).case_stats || []).filter((c) => !c.parent_case_id)
    .sort((a, b) => Date.parse(a.start_ts) - Date.parse(b.start_ts))[0].case_id;
  const inRun1 = (name) => anno.steps.find((s) => s.case_id === run1 && s.name === name);
  const SAVE = inRun1("Salesforce" + SEP + "Order: Save order");
  const OPEN = inRun1("Salesforce" + SEP + "Account lookup: Open customer record");
  // (b) Process: the card of the selected step has its video.
  const P = on(page);
  const b = {};
  try {
    await P.list("first");
    await P.select(SAVE.step_id);
    const want = expectAt(SAVE);
    b.cued = await page.waitForFunction((w) => { const vd = document.getElementById("sp-video");
      return !vd.hidden && vd.paused && !vd.seeking && vd.readyState >= 1 && Math.abs(vd.currentTime - w) <= 0.3; }, want, { timeout: T }).then(() => true, () => false);
    // The synthetic video's file holds no length; once it is measured, a
    // time past its end is known to be.
    b.first = await seenState(page);
    await page.locator("#btn-step-watch").click({ timeout: T });
    b.played = await page.waitForFunction((w) => { const vd = document.getElementById("sp-video"); return !vd.paused && vd.currentTime > w + 0.1 && vd.currentTime < w + 5; }, want, { timeout: T }).then(() => true, () => false);
    const len = (Date.parse(SAVE.time_range.end) - Date.parse(SAVE.time_range.start)) / 1000;
    b.stopped = await page.waitForFunction((e) => { const vd = document.getElementById("sp-video"); return vd.paused && Math.abs(vd.currentTime - e) <= 1; }, want + len, { timeout: 40000 }).then(() => true, () => false);
    await page.screenshot({ path: path.join(__dirname, "panel-smoke-card.png") }).catch(() => {});
    await page.locator('#step-seen-in .sp-occ[data-step-id="' + b.first.chips[1].id + '"]').click({ timeout: T });
    b.outside = await page.waitForFunction(() => document.getElementById("sp-video").hidden, null, { timeout: T }).then(() => seenState(page));
    await page.locator('#step-seen-in .sp-occ[data-step-id="' + SAVE.step_id + '"]').click({ timeout: T });
    await page.waitForFunction(() => !document.getElementById("sp-video").hidden, null, { timeout: T });
    b.back = await seenState(page);
    await page.locator("#btn-step-watch").click({ timeout: T });
    await page.waitForFunction(() => !document.getElementById("sp-video").paused, null, { timeout: T });
    await page.locator('.view-mode-btn[data-level="overview"]').click({ timeout: T });
    b.left = await page.waitForFunction(() => document.getElementById("sp-video").paused, null, { timeout: T }).then(() => true, () => false);
  } catch (e) { b.err = errText(e); }
  const f0 = b.first || { chips: [] };
  record("(b) on Process the selected step's card has the video at the step's start, paused; Play plays it from there and it stops at the step's end; leaving the page stops it",
    !!(!b.err && b.cued && f0.play && f0.name === SAVE.name && f0.note === "" && b.played && b.stopped && b.left), JSON.stringify(b));
  record("(b) a time of the step the video does not cover says so in the video's place, with no Play; back at the first time the video is there again",
    !!(!b.err && f0.chips.length === 4 && f0.chips[0].on && b.outside.hidden && b.outside.note === StepFacts.NOT_COVERED + "." && !b.outside.play &&
      b.outside.chips[1].on && b.outside.name === SAVE.name && !b.back.hidden && b.back.play && b.back.note === ""), JSON.stringify({ err: b.err, outside: b.outside }));

  // (c2) A timeline step band (the Steps lane is on by default).
  let fromBand = {};
  try {
    await page.locator('.view-mode-btn[data-level="flow"]').click({ timeout: T });
    await page.waitForSelector('#timeline .tl-step-band[data-step-id="' + OPEN.step_id + '"]', { timeout: T });
    fromBand.laneOn = await page.evaluate(() => document.querySelector('#lanes-popup input[data-lane="steps"]').checked);
    await page.evaluate(() => { const vd = document.getElementById("video"); if (vd && !vd.paused) vd.pause(); });
    await page.evaluate((id) => document.querySelector('#timeline .tl-step-band[data-step-id="' + id + '"]')
      .dispatchEvent(new MouseEvent("click", { bubbles: true })), OPEN.step_id);
    await page.waitForFunction((id) => (document.getElementById("tp-editor") || { dataset: {} }).dataset.stepId === id, OPEN.step_id, { timeout: T });
    const want = expectAt(OPEN);
    fromBand.cued = await page.waitForFunction((w) => { const vd = document.getElementById("video");
      return !!(vd && vd.paused && !vd.seeking && Math.abs(vd.currentTime - w) <= 0.3); }, want, { timeout: T }).then(() => true, () => false);
    fromBand.st = await paneState(page);
    fromBand.band = await page.evaluate((id) => document.querySelector('#timeline .tl-step-band[data-step-id="' + id + '"]').classList.contains("tl-step-selected"), OPEN.step_id);
  } catch (e) { fromBand.err = errText(e); }
  record("(c2) V2 items 4 and 8, lane PANE: the Steps lane is on by default, and a click on its band opens that step in place in the pane beside the video (its band outlined), the video at its start and still paused",
    !!(!fromBand.err && fromBand.laneOn && fromBand.cued && fromBand.st.open === OPEN.step_id && fromBand.st.input === OPEN.name &&
      fromBand.band && fromBand.st.video.paused),
    JSON.stringify(fromBand));

  // (E1-timeline) Lane E-1, lane PANE: on the Timeline the step opened in
  // the pane edits the step it is on (the Steps editor's fields): keys typed
  // there stay in the field (S adds no step), Escape puts the name back,
  // leaves and goes back to the list (the focus on the step's row), Enter
  // saves a rename and leaves (the band shows it), and Ctrl+Z takes it back.
  let head = {};
  const openBand = async () => {
    await page.evaluate((id) => document.querySelector('#timeline .tl-step-band[data-step-id="' + id + '"]')
      .dispatchEvent(new MouseEvent("click", { bubbles: true })), OPEN.step_id);
    await page.waitForFunction((id) => (document.getElementById("tp-editor") || { dataset: {} }).dataset.stepId === id, OPEN.step_id, { timeout: T });
  };
  try {
    head.before = await paneState(page);
    const stepsNow = () => page.evaluate(() => (require("./state.js").getSession().annotations.steps || []).length);
    const nameOf = () => page.evaluate((id) => ((require("./state.js").getSession().annotations.steps || []).find((x) => x.step_id === id) || {}).name, OPEN.step_id);
    head.n0 = await stepsNow();
    await page.locator("#tp-editor #step-name").click({ timeout: T });
    await page.keyboard.press("Control+A");
    await page.keyboard.type("Look up the customer s");
    await wait(400);
    head.typed = { value: await page.locator("#tp-editor #step-name").inputValue(), steps: await stepsNow() };
    await page.keyboard.press("Escape");
    await wait(400);
    head.escaped = Object.assign(await paneState(page), { name: await nameOf() });
    await openBand();
    await page.locator("#tp-editor #step-name").click({ timeout: T });
    await page.keyboard.press("Control+A");
    await page.keyboard.type("Open the customer record");
    await page.keyboard.press("Enter");
    await page.waitForFunction(([id, n]) => ((require("./state.js").getSession().annotations.steps || []).find((x) => x.step_id === id) || {}).name === n,
      [OPEN.step_id, "Open the customer record"], { timeout: T });
    await wait(500);
    head.renamed = Object.assign(await paneState(page), {
      band: await page.evaluate((id) => { const b = document.querySelector('#timeline .tl-step-band[data-step-id="' + id + '"]');
        return b ? ((b.textContent || "") + " | " + (b.title || "")) : ""; }, OPEN.step_id) });
    await page.screenshot({ path: path.join(__dirname, "panel-smoke-timeline-head.png") }).catch(() => {});
    await page.keyboard.press("Control+z");
    await page.waitForFunction(([id, n]) => ((require("./state.js").getSession().annotations.steps || []).find((x) => x.step_id === id) || {}).name === n,
      [OPEN.step_id, OPEN.name], { timeout: T });
    await wait(400);
    head.undone = await paneState(page);
  } catch (e) { head.err = errText(e); }
  record("(E1-timeline) lane E-1, lane PANE: on the Timeline the step opened in the pane has the step's name, system and description as fields; S typed in the name stays there (no step added), Escape puts the name back, leaves the field and goes back to the list on its row, Enter saves a rename and leaves it (the band shows the new name), and Ctrl+Z takes it back",
    !!(!head.err && head.before.input === OPEN.name && head.before.system && head.before.desc &&
      head.typed.value === "Look up the customer s" && head.typed.steps === head.n0 &&
      head.escaped.open === null && head.escaped.row === OPEN.step_id && head.escaped.name === OPEN.name &&
      head.renamed.input === "Open the customer record" && head.renamed.focus !== "step-name" && /Open the customer record/.test(head.renamed.band) &&
      head.undone.input === OPEN.name),
    JSON.stringify(head));

  // (L) The owner's reviews: the lanes have a header column, like a video
  // editor's track headers (the second review: "just text labels standing
  // there on the side"): a cell per lane with a key and the lane's name,
  // centred on what the lane draws, in the type of the small section labels
  // (uppercase), with a tooltip saying what it shows; the dividers between
  // the cells run on across the timeline as the lanes' separators; pointing
  // at a cell lights its lane up. Lane LANES: the lanes in the order of the
  // work (Transactions, Steps, Systems, then the media), and the bar of the
  // whole length under them says what it is. The default lanes, then
  // Screenshots turned on (and off again).
  const lanes = {};
  const laneNames = () => page.evaluate(() => {
    const mid = (el) => { const r = el.getBoundingClientRect(); return (r.top + r.bottom) / 2; };
    const within = (y, sel) => [...document.querySelectorAll(sel)].some((b) => { const r = b.getBoundingClientRect(); return r.height > 0 && y >= r.top && y <= r.bottom; });
    // How far a name's middle is from the middle of its lane's first mark.
    const offset = (n, sel) => { const b = [...document.querySelectorAll(sel)].find((m) => m.getBoundingClientRect().height > 0); return b ? Math.round(Math.abs(mid(n) - mid(b)) * 10) / 10 : null; };
    // C23 (2.0.6): the video attached shows on the Videos lane, under the systems.
    const MARK = { cases: "#timeline .tl-case-band", activity: "#timeline .tl-activity", videos: "#timeline .tl-clip",
      screenshots: "#timeline .tl-screenshot", steps: "#timeline .tl-step-band" };
    const col = document.getElementById("tl-lane-names");
    const tl = document.getElementById("timeline-scroll").getBoundingClientRect();
    // The separators' heights on the page, in the column and across the timeline.
    const ys = (sel) => [...document.querySelectorAll(sel)].map((e) => Math.round(e.getBoundingClientRect().top)).sort((a, b) => a - b).join();
    return {
      leftOfTimeline: !!col && !col.hidden && col.getBoundingClientRect().right <= tl.left + 1,
      seps: { column: ys("#tl-lane-names .tl-lane-sep"), timeline: ys("#timeline .tl-lane-sep") },
      names: [...document.querySelectorAll("#tl-lane-names .tl-lane-name")].map((n) => {
        const lbl = n.querySelector(".tl-lane-label") || n;
        return { lane: n.dataset.lane, text: (n.textContent || "").trim(), key: !!n.querySelector(".tl-lane-key"),
          title: n.title, inLane: MARK[n.dataset.lane] ? within(mid(lbl), MARK[n.dataset.lane]) : null, whole: lbl.scrollWidth <= lbl.clientWidth,
          off: MARK[n.dataset.lane] ? offset(lbl, MARK[n.dataset.lane]) : null, upper: getComputedStyle(lbl).textTransform === "uppercase" };
      }),
    };
  });
  try {
    lanes.def = await laneNames();
    // The pointer on the Systems header lights the Systems lane up across the
    // timeline, as tall as the cell; off it, nothing is lit.
    const cell = page.locator('#tl-lane-names .tl-lane-name[data-lane="activity"]');
    // Lane SCREEN: the timeline is at the foot of the window, where an
    // earlier act can leave the pointer; a cell drawn again under a pointer
    // that does not move gets no mouseenter, so the pointer leaves first.
    await page.mouse.move(2, 2);
    await cell.hover({ timeout: T });
    lanes.lit = await page.evaluate(() => {
      const c = document.querySelector('#tl-lane-names .tl-lane-name[data-lane="activity"]').getBoundingClientRect();
      const l = [...document.querySelectorAll("#timeline .tl-lane-hover")].map((e) => e.getBoundingClientRect());
      return l.length === 1 && Math.abs(l[0].top - c.top) <= 1 && Math.abs(l[0].height - c.height) <= 1;
    });
    await page.mouse.move(2, 2);
    lanes.unlit = await page.evaluate(() => document.querySelectorAll("#timeline .tl-lane-hover").length === 0);
    await page.locator("#btn-lanes").click({ timeout: T });
    await page.locator('#lanes-popup input[data-lane="screenshots"]').check({ timeout: T });
    await page.waitForSelector("#tl-lane-names .tl-lane-name[data-lane=\"screenshots\"]", { timeout: T });
    lanes.shots = await laneNames();
    await page.locator('#lanes-popup input[data-lane="screenshots"]').uncheck({ timeout: T });
    await page.locator("#btn-lanes").click({ timeout: T });
    await page.locator("#btn-zoom-in").click({ timeout: T });
    lanes.bar = await page.evaluate(() => { const m = document.getElementById("tl-bar"), b = document.getElementById("tl-bar-box");
      return { shown: m.checkVisibility(), part: b.getBoundingClientRect().width < m.getBoundingClientRect().width - 2, title: m.title }; });
    await page.locator("#btn-zoom-reset").click({ timeout: T });
  } catch (e) { lanes.err = errText(e); }
  const said = (list) => (list || []).map((n) => n.text);
  const eachOk = (list) => (list || []).every((n) => n.title.startsWith(n.text + ": ") && n.inLane === true && n.whole &&
    n.off !== null && n.off <= 1.5 && n.upper && n.key);
  const sepsOk = (x) => !!(x && x.seps.column && x.seps.column === x.seps.timeline);
  record("(L) the owner's reviews: the Timeline's lanes have a header column (lane LANES: Transactions, Steps, Systems, Videos; Screenshots once turned on): a cell per lane with its key and its name centred on the lane's marks, in uppercase like the section labels, with a tooltip saying what it shows; the dividers run on across the timeline; pointing at a cell lights its lane; the bar of the whole length's tooltip says what it is, its box the part shown while zoomed in",
    !!(!lanes.err && lanes.def.leftOfTimeline && JSON.stringify(said(lanes.def.names)) === '["Transactions","Steps","Systems","Videos"]' && eachOk(lanes.def.names) &&
      sepsOk(lanes.def) && sepsOk(lanes.shots) && lanes.lit === true && lanes.unlit === true &&
      JSON.stringify(said(lanes.shots.names)) === '["Transactions","Steps","Systems","Videos","Screenshots"]' && eachOk(lanes.shots.names) &&
      lanes.def.names.find((n) => n.lane === "steps").title === "Steps: each step in the order of the process; click one to open it beside the video." &&
      lanes.bar.shown && lanes.bar.part && lanes.bar.title === "The whole length of the timeline: drag the box, or click a place to go there."),
    JSON.stringify(lanes));

  // (f1) A note and a file on Save order, as the step card stores them: the
  // map the PDD prints has both.
  const NOTE = "Saved only after the credit check passes; a blocked customer goes to the credit team first, never straight to SAP.";
  const ATT = { id: "att-e2e-spec", file: "order-spec.txt", label: "Order spec" };
  const asis = {};
  try {
    await P.open();
    fs.mkdirSync(path.join(S, "attachments"), { recursive: true });
    fs.writeFileSync(path.join(S, "attachments", ATT.file), "Order spec\n");
    await page.evaluate(async ({ stepId, note, att }) => {
      const s = require("./state.js").getSession();
      const a = s.annotations;
      const now = new Date().toISOString();
      a.analyst_notes = (a.analyst_notes || []).concat([{ id: "note-e2e", text: note, step_id: stepId, at: null, added_at: now }]);
      a.attachments = (a.attachments || []).concat([Object.assign({ step_id: stepId, added_at: now }, att)]);
      await require("./session.js").saveAnnotationsWithUndo(a, "e2e: a note and a file");
    }, { stepId: SAVE.step_id, note: NOTE, att: ATT });

    // (f1) Export, Process map (image), with no As-Is copy: the step BPMN
    // drawn off screen by bpmn-js, the PDD's picture (analyzed first: the
    // note and the file are on it), and the level stays Steps.
    const svgOut = path.join(os.tmpdir(), "pdt-panel-map-" + Date.now() + ".svg");
    await v.app.evaluate(({ dialog, shell }, p) => {
      global.__pdtSaveDefault = null;
      global.__pdtRevealed = null;
      dialog.showSaveDialog = async (_w, opts) => { global.__pdtSaveDefault = (opts && opts.defaultPath) || null; return { canceled: false, filePath: p }; };
      shell.showItemInFolder = (f) => { global.__pdtRevealed = f; };
    }, svgOut);
    await page.locator("#btn-session-export-menu").click({ timeout: T });
    await page.locator("#btn-session-map-svg").click({ timeout: T });
    const by = Date.now() + 120000;
    while (Date.now() < by && !(fs.existsSync(svgOut) && fs.statSync(svgOut).size > 0)) await wait(250);
    await wait(300);
    const svg = fs.existsSync(svgOut) ? fs.readFileSync(svgOut, "utf-8") : "";
    try { fs.unlinkSync(svgOut); } catch (_) { /* not written */ }
    asis.image = {
      bpmnJs: /created with bpmn-js/.test(svg) && /djs-/.test(svg),
      note: svg.includes('data-element-id="TextAnnotation_1"'), file: svg.includes('data-element-id="DataObjectReference_' + ATT.id + '"'),
      labels: /data-element-id="TextAnnotation_system(?:_\d+)?"/.test(svg),
      suggested: path.basename((await v.app.evaluate(() => global.__pdtSaveDefault)) || ""),
      revealed: path.resolve((await v.app.evaluate(() => global.__pdtRevealed)) || ".").toLowerCase() === path.resolve(svgOut).toLowerCase(),
      level: await page.evaluate(() => require("./state.js").getLevel()),
      // Lane FX3: offered under the project's name, then the map's kind.
      base: await page.evaluate(() => {
        const s = require("./state.js").getSession();
        return require("./session-summary.js").exportBaseName(s, require("path").basename(s.sessionFolder));
      }),
    };
  } catch (e) { asis.err = errText(e); }

  const im = asis.image || {};
  record("(f1) C18 + AD-32: Export, Process map (image), with no As-Is copy, saves the step BPMN drawn by bpmn-js (the PDD's picture, its note, file and system labels on it), and the level stays",
    !asis.err && im.bpmnJs && im.note && im.file && im.labels && !!im.base && im.suggested === im.base + " map.svg" && im.revealed && im.level === "steps",
    JSON.stringify(asis.err || im));
  await v.close();

  // (e) The folder moved, opened on a fresh profile.
  const moved = fs.mkdtempSync(path.join(os.tmpdir(), "pdt-panel-moved-"));
  temps.push(moved);
  fs.cpSync(S, moved, { recursive: true });
  fs.rmSync(S, { recursive: true, force: true });
  let travel = {};
  try {
    ({ v, page } = await open(moved, errs));
    travel.relative = await page.evaluate(() => { const s = require("./state.js").getSession(); return { ok: s.recordingAvailable, path: s.recordingPath }; });
    await v.close();
    // An absolute path from the analyst's computer, the file put in the folder.
    const a = readJson(path.join(moved, "annotations.json"));
    firstVideo(a).path = "C:\\Users\\pm\\Videos\\" + path.basename(VIDEO);
    fs.writeFileSync(path.join(moved, "annotations.json"), JSON.stringify(a, null, 2));
    fs.renameSync(path.join(moved, "video", path.basename(VIDEO)), path.join(moved, path.basename(VIDEO)));
    ({ v, page } = await open(moved, errs));
    travel.absolute = await page.evaluate(() => { const s = require("./state.js").getSession(); return { ok: s.recordingAvailable, path: s.recordingPath }; });
    await v.close();
  } catch (e) { travel.err = errText(e); }
  const inMoved = (p) => !!p && path.resolve(p).toLowerCase().startsWith(path.resolve(moved).toLowerCase());
  record("(e) V2 item 5: moved and opened on a fresh profile, the recording still has its video (stored relative); an absolute path from another computer falls back to the file of that name in the folder",
    !travel.err && travel.relative.ok && inMoved(travel.relative.path) && travel.absolute.ok &&
      path.resolve(travel.absolute.path) === path.resolve(moved, path.basename(VIDEO)), JSON.stringify(travel));

  // (E1-read-only) Lane E-1: in a hand-off opened read only (here one
  // unzipped by hand: its PDD beside the folder, its version in
  // annotations.json) the step opened in the pane on the Timeline is read,
  // with no act that changes the project (lane PANE).
  let ro = {};
  const roParent = fs.mkdtempSync(path.join(os.tmpdir(), "pdt-panel-ro-"));
  temps.push(roParent);
  try {
    const roProj = path.join(roParent, "Order to cash");
    fs.cpSync(moved, roProj, { recursive: true });
    const a = readJson(path.join(roProj, "annotations.json"));
    a.handoffs = [{ version: 1, handed_off_at: "2026-11-10T09:00:00Z", by: "pm", note: "First version" }];
    fs.writeFileSync(path.join(roProj, "annotations.json"), JSON.stringify(a, null, 2));
    fs.writeFileSync(path.join(roParent, "Order to cash v1 PDD.docx"), "not read");
    ({ v, page } = await open(roProj, errs));
    ro.readOnly = await page.evaluate(() => require("./read-only.js").isReadOnly(require("./state.js").getSession()));
    await page.locator('.view-mode-btn[data-level="flow"]').click({ timeout: T });
    await page.waitForSelector('#timeline .tl-step-band[data-step-id="' + OPEN.step_id + '"]', { timeout: T });
    await page.evaluate((id) => document.querySelector('#timeline .tl-step-band[data-step-id="' + id + '"]')
      .dispatchEvent(new MouseEvent("click", { bubbles: true })), OPEN.step_id);
    await page.waitForFunction((id) => (document.getElementById("tp-editor") || { dataset: {} }).dataset.stepId === id, OPEN.step_id, { timeout: T });
    ro.head = await paneState(page);
    ro.adds = await page.evaluate(() => [...document.querySelectorAll("#tp-editor .step-adds button")].filter((b) => b.getClientRects().length).length);
    await page.locator("#tp-steps .tp-back").click({ timeout: T });
    ro.list = await paneState(page);
    await v.close();
  } catch (e) { ro.err = errText(e); try { await v.close(); } catch (_) { /* closed */ } }
  record("(E1-read-only) lane E-1, lane PANE: in a hand-off opened read only the step opened in the pane on the Timeline is read, not typed in (its name read only), with no verb, no add and, back on the list, no act that changes the project",
    !ro.err && ro.readOnly === true && !!ro.head && ro.head.input === OPEN.name && ro.head.readOnly === true &&
      ro.head.verbs.length === 0 && ro.adds === 0 && !!ro.list && ro.list.tools === 0, JSON.stringify(ro));

  record("zero PAGE ERRORs", errs.length === 0, errs.slice(0, 5).join(" | "));
  for (const d of temps) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) { /* temp */ } }
  const pass = results.filter((r) => r.ok).length;
  console.log("\n[panel-e2e] " + pass + "/" + results.length + " checks passed, " + (results.length - pass) + " failed");
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error("[panel-e2e] driver crash:", e && e.stack ? e.stack : e); process.exit(2); });
