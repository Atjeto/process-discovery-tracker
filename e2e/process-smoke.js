"use strict";
/*
 * Process page e2e smoke (ADR-0031): the map and the steps are one place.
 *
 * Launches the REAL viewer on re-normalized TEMP copies of the demo session
 * and asserts:
 *   (a) the page opens on the map of the whole process: a box per step, the
 *       usual way straight on one line and what happens only sometimes above
 *       it, the application over each box, each gateway with its marker, one
 *       piece from its start to its end, nothing in its folder written, and
 *       no pool or frame; its names are readable, and Show the whole map is
 *       one click;
 *   (b) a click on a box opens the step under the map, its card in the order
 *       of the work, each fact once, and Seen in lists every time it was
 *       done; a chip there shows that time;
 *   (c) a step renamed in its card, and another by a double-click on its box,
 *       are renamed on the map at once, with no analysis; Ctrl+Z takes both back;
 *   (d) a transaction's chip lights its way through the map and says what it
 *       did differently, the rest dimmed;
 *   (e) Show as a list has the same steps as rows, in the same order, and the
 *       page keeps the choice;
 *   (f) with The process on screen a change reaches every transaction: Hide
 *       step (the box goes; Ctrl+Z brings it back), Add step, a condition,
 *       Merge with next;
 *   (g) on one transaction, Hide step takes the step out of that one only;
 *   (h) Draw the To-Be map: left unchanged it keeps nothing; changed, it is
 *       kept under Edited maps; in the editor Ctrl+Z and Ctrl+Y are the map's
 *       own; the process map does not change;
 *   (i) an As-Is copy of an earlier version: the page says the PDD prints it,
 *       it opens to be read, and Print the process map instead gives the PDD
 *       the process map again (Ctrl+Z takes that back);
 *   (j) no transactions marked: the page says so with its button, which goes
 *       to the Timeline, and the To-Be button says why it is off;
 *   (k) a failed transaction check is said as one, never as "not analyzed";
 *   (l) one transaction: its map, with no chips to choose from;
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
const SRC = path.join(REPO, "sessions", "example-aggregate", "sess-2026-0514-0900");
const electronPath = require(path.join(VIEWER, "node_modules", "electron"));
const T = 20000;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function record(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`[${ok ? " OK " : "FAIL"}] ${name}` + (detail ? "  | " + detail : ""));
}
const errText = (e) => { logActionError("process-smoke", e); return String((e && e.message) || e).split("\n")[0]; };
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf-8"));

const ONE_RUN_END = Date.parse("2026-05-14T09:01:05Z");   // the demo's first transaction ends there
function tempSession(kind) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pdt-process-"));
  const events = fs.readFileSync(path.join(SRC, "events.jsonl"), "utf-8").split(/\r?\n/).filter((line) => {
    if (!line.trim()) return false;
    const ev = JSON.parse(line);
    return kind === "unmarked" ? ev.type !== "marker" : kind === "one" ? Date.parse(ev.timestamp) <= ONE_RUN_END : true;
  }).join("\n") + "\n";
  fs.writeFileSync(path.join(dir, "events.jsonl"), events);
  fs.copyFileSync(path.join(SRC, "manifest.json"), path.join(dir, "manifest.json"));
  const py = path.join(VIEWER, "python", "python.exe");
  execFileSync(fs.existsSync(py) ? py : "python", [path.join(REPO, "normalization", "normalize.py"), dir, "--mine"], { cwd: REPO, stdio: "ignore" });
  if (kind === "failed") {
    const p = path.join(dir, "analysis.json"), a = readJson(p);
    a.case_quality = null;
    a.stage_errors = (a.stage_errors || []).concat([{ stage: "case_quality", error: "TypeError: seeded by the e2e" }]);
    fs.writeFileSync(p, JSON.stringify(a, null, 2));
  }
  return dir;
}

const errs = [];
async function open(dir) {
  const v = await launchViewer(electron, { executablePath: electronPath, args: [".", "--session=" + dir], cwd: VIEWER });
  const page = await v.app.firstWindow();
  page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  page.on("pageerror", (e) => errs.push(String(e && e.message ? e.message : e)));
  await page.waitForSelector("#session-loaded", { state: "visible", timeout: T });
  await page.waitForFunction(() => { const s = require("./state.js").getSession(); return !!(s && s.stats && s.analysis) && !document.getElementById("run-status"); }, null, { timeout: 120000 });
  return { page, close: v.close, P: on(page) };
}
const shot = (page, name) => page.screenshot({ path: path.join(__dirname, "process-" + name + ".png") }).catch(() => {});

/* What the drawing is, read from its boxes and flows. */
function shape(d) {
  const STEP = /^(Task|ManualTask|UserTask|SubProcess)$/;
  const byId = new Map(d.nodes.map((n) => [n.id, n]));
  const on = d.nodes.filter((n) => n.type !== "TextAnnotation");
  const seen = new Set(), todo = [on[0] && on[0].id];
  while (todo.length) {
    const id = todo.pop();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    for (const f of d.flows) { if (f.from === id) todo.push(f.to); if (f.to === id) todo.push(f.from); }
  }
  const steps = d.nodes.filter((n) => STEP.test(n.type));
  const mid = (n) => Math.round(n.y + n.h / 2);
  const line = mid(d.nodes.find((n) => n.type === "StartEvent") || { y: 0, h: 0 });
  // A box as tall as its name needs has its middle on the line to a pixel.
  const at = (s) => (Math.abs(mid(s) - line) <= 1 ? 0 : mid(s) - line);
  const labels = d.nodes.filter((n) => n.type === "TextAnnotation");
  const over = (s) => labels.find((l) => l.y + l.h <= s.y + 2 && l.y >= s.y - 40 && Math.abs(l.x + l.w / 2 - (s.x + s.w / 2)) <= 2);
  return {
    names: steps.map((s) => s.name), onLine: steps.filter((s) => at(s) === 0).map((s) => s.name),
    above: steps.filter((s) => at(s) < 0).map((s) => s.name), below: steps.filter((s) => at(s) > 0).map((s) => s.name),
    onePiece: seen.size === on.length, starts: d.nodes.filter((n) => n.type === "StartEvent").length, ends: d.nodes.filter((n) => n.type === "EndEvent").length,
    systems: Object.fromEntries(steps.map((s) => [s.name, (over(s) || {}).name || null])),
    pools: d.nodes.filter((n) => /Participant|Lane|Group/.test(n.type)).length,
    flows: d.flows.filter((f) => f.name).map((f) => f.name), byId,
  };
}

(async () => {
  let DIR, UNMARKED, FAILED, ONE;
  try { [DIR, UNMARKED, FAILED, ONE] = ["all", "unmarked", "failed", "one"].map(tempSession); }
  catch (e) { record("analyze the temp sessions (prerequisite)", false, String(e.message)); process.exit(1); }
  const ANNO = path.join(DIR, "annotations.json");

  let w;
  try { w = await open(DIR); } catch (e) { console.error("FATAL: could not launch the viewer:", e); process.exit(2); }
  const { page, P } = w;
  const steps = () => page.evaluate(() => (require("./state.js").getSession().annotations.steps || [])
    .map((s) => ({ id: s.step_id, name: s.name, run: s.case_id, state: s.state, when: s.only_when || "" })));
  const undo = async () => { await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.keyboard.press("Control+z"); await wait(300); };
  const selected = () => page.evaluate(() => require("./state.js").getSelectedStepId());
  const named = async (n) => (await steps()).filter((s) => s.name === n);
  const line = () => page.evaluate(() => (document.getElementById("process-line").textContent || "").replace(/\s+/g, " ").trim());

  // ---- (a) the map ----
  const a = {};
  try {
    const files = () => fs.readdirSync(DIR).filter((f) => /\.bpmn$/.test(f)).map((f) => f + fs.statSync(path.join(DIR, f)).mtimeMs).join();
    const before = files();
    await P.map();
    a.m = shape(await P.drawing());
    delete a.m.byId;
    a.chip = await page.evaluate(() => (document.querySelector('.tx-chip[aria-pressed="true"]') || {}).textContent);
    a.expected = [...new Set((await steps()).filter((s) => s.run && s.state !== "hidden").map((s) => s.name))].sort();
    a.filesSame = files() === before;
    a.gateways = await page.evaluate(() => { const h = document.getElementById("map-asis-canvas");
      return h.__bpmnViewer.get("elementRegistry").filter((e) => e.type === "bpmn:ExclusiveGateway")
        .map((e) => h.querySelectorAll('.djs-element[data-element-id="' + e.id + '"] .djs-visual path').length); });
    const zoom = () => page.evaluate(() => document.getElementById("map-asis-canvas").__bpmnViewer.get("canvas").zoom());
    a.zoom = await zoom();
    a.whole = await page.locator("#btn-map-whole").isVisible();
    if (a.whole) { await page.click("#btn-map-whole"); await wait(300); a.wholeZoom = await zoom(); await page.click("#btn-map-whole"); await wait(300); a.backZoom = await zoom(); }
    await shot(page, "map");
  } catch (e) { a.err = errText(e); }
  const m = a.m || { names: [], onLine: [], above: [], systems: {} };
  record("(a) the page opens on the map of the whole process: a box for each step, once, in one piece with one start and one end, the usual way on one line, what happens only sometimes above it, nothing under it; drawn without writing a file, with no pool or frame, each gateway marked",
    !a.err && a.chip === "The process" && JSON.stringify(m.names.slice().sort()) === JSON.stringify(a.expected) && m.onePiece && m.starts === 1 && m.ends === 1 &&
      m.onLine.length >= 4 && m.above.length >= 1 && m.below.length === 0 && m.pools === 0 && a.filesSame && a.gateways.length >= 1 && a.gateways.every((n) => n >= 1), JSON.stringify(a));
  record("(a) the application is written over every box, by the business system's name (never the browser), and the names are readable; Show the whole map shrinks a wide map and gives it back",
    !a.err && Object.values(m.systems).every(Boolean) && Object.values(m.systems).includes("Salesforce") && !Object.values(m.systems).includes("Chrome") &&
      a.zoom >= 0.9 && (!a.whole || (a.wholeZoom < a.zoom && Math.abs(a.backZoom - a.zoom) < 0.01)), JSON.stringify({ systems: m.systems, zoom: a.zoom, whole: a.whole, wholeZoom: a.wholeZoom }));

  // ---- (b) a click on a box: the step's card ----
  const b = {};
  const SAVE = m.names.find((n) => /Save order/.test(n)) || "Save order";
  try {
    await P.clickBox(SAVE);
    b.id = await selected();
    b.card = await page.evaluate(() => {
      const seen = (el) => !!el && el.getClientRects().length > 0;
      const d = document.getElementById("step-detail");
      return { name: (document.getElementById("step-name") || {}).value, state: ((d.querySelector(".step-state") || {}).textContent || "").trim(),
        parts: [...d.querySelectorAll(".step-sect-title")].filter(seen).map((e) => e.textContent.trim()),
        adds: [...d.querySelectorAll(".step-adds button")].map((e) => e.textContent.trim()),
        names: [...document.querySelectorAll("#step-detail input, #step-detail textarea")].filter((e) => seen(e) && e.value === document.getElementById("step-name").value).length,
        lit: document.querySelectorAll("#map-asis-canvas .djs-element.pdt-selected").length,
        chips: [...document.querySelectorAll("#step-seen-in .sp-occ")].map((e) => e.textContent.trim()),
        shots: document.querySelectorAll("#step-seen-shots img").length,
        rows: seen(document.getElementById("step-list")) };
    });
    // The card points at its box: a pointer under the box's middle, the card's edge in the box's colour.
    b.link = await page.evaluate(() => {
      const box = document.querySelector("#map-asis-canvas .pdt-selected .djs-visual rect"), p = document.getElementById("card-pointer");
      const mid = (e) => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; };
      return { off: Math.abs(mid(box) - mid(p)), shown: p.getClientRects().length > 0,
        same: getComputedStyle(document.querySelector(".step-card")).borderTopColor === getComputedStyle(box).stroke,
        head: document.getElementById("step-seen-head").getClientRects().length > 0 && document.getElementById("step-seen-head").textContent };
    });
    await page.locator("#step-seen-in .sp-occ").nth(1).click({ timeout: T });
    await wait(400);
    b.second = { id: await selected(), name: await page.locator("#step-name").inputValue(), pressed: await page.evaluate(() => (document.querySelector("#step-seen-in .sp-occ.focus") || {}).textContent) };
    const all = await steps();
    b.runs = [all.find((s) => s.id === b.id).run, all.find((s) => s.id === b.second.id).run];
    await shot(page, "card");
  } catch (e) { b.err = errText(e); }
  const c0 = b.card || { parts: [], adds: [], chips: [] };
  record("(b) a click on a box opens its step under the map: its name, what the person does, what is entered, what happens next; a part with nothing in it is not shown, and Add names what the card can hold",
    !b.err && c0.name === SAVE && c0.state === "Not checked" && JSON.stringify(c0.parts) === JSON.stringify(["What the person does", "What is entered or used", "What happens next"]) &&
      c0.adds[0] === "Information" && c0.adds.includes("Decision") && c0.names === 1 && !c0.rows, JSON.stringify(b));
  record("(b) the card points at its box: a pointer under the box's middle, the card's edge in the box's colour, and Where this step was seen over the video and the screenshots",
    !b.err && b.link.shown && b.link.off <= 1.5 && b.link.same && b.link.head === "Where this step was seen", JSON.stringify(b.link || b.err));
  record("(b) Seen in lists every time the step was done, its transaction and its moment, with its screenshots; a click on another shows that time of the same step",
    !b.err && c0.chips.length === 4 && /^1 at \d+:\d\d$/.test(c0.chips[0]) && b.second.id !== b.id && b.runs[0] !== b.runs[1] && b.second.name === SAVE && b.second.pressed === c0.chips[1],
    JSON.stringify({ chips: c0.chips, second: b.second, runs: b.runs }));

  // ---- (c) renamed in the card and on the box ----
  const c = {};
  const SECOND = m.onLine[0] === SAVE ? m.onLine[1] : m.onLine[0];
  try {
    c.statBefore = fs.statSync(path.join(DIR, "analysis.json")).mtimeMs;
    await page.fill("#step-name", "Enter the order");
    await page.press("#step-name", "Enter");
    await page.waitForFunction(() => (require("./state.js").getSession().annotations.steps || []).filter((s) => s.name === "Enter the order").length === 4, null, { timeout: T });
    await P.drawn();
    c.card = (await P.boxes()).map((x) => x.name).filter((n) => n === "Enter the order" || n === SAVE);
    const p = await P.boxAt(SECOND);
    await page.mouse.dblclick(p.x, p.y);
    const field = page.locator(".map-name-input");
    await field.waitFor({ timeout: T });
    c.fieldValue = await field.inputValue();
    await field.fill("Find the customer");
    await field.press("Enter");
    await page.waitForFunction(() => (require("./state.js").getSession().annotations.steps || []).some((s) => s.name === "Find the customer"), null, { timeout: T });
    await P.drawn();
    c.box = (await P.boxes()).map((x) => x.name).filter((n) => n === "Find the customer" || n === SECOND);
    c.busy = await page.evaluate(() => require("./views/flow-view.js").analysisBusy());
    c.statAfter = fs.statSync(path.join(DIR, "analysis.json")).mtimeMs;
    c.disk = [...new Set(readJson(ANNO).steps.map((s) => s.name))].filter((n) => n === "Enter the order" || n === "Find the customer").sort();
    await undo(); await undo(); await P.drawn();
    c.undone = (await P.boxes()).map((x) => x.name).sort();
  } catch (e) { c.err = errText(e); }
  record("(c) renamed in the card, and by a double-click on its box, a step is renamed in every transaction and on the map at once, with no analysis; Ctrl+Z takes both back",
    !c.err && JSON.stringify(c.card) === '["Enter the order"]' && c.fieldValue === SECOND && JSON.stringify(c.box) === '["Find the customer"]' && !c.busy &&
      c.statBefore === c.statAfter && c.disk.length === 2 && JSON.stringify(c.undone) === JSON.stringify(m.names.slice().sort()), JSON.stringify(c));

  // ---- (d) one transaction's way ----
  const d = {};
  try {
    await P.map(2);
    d.line = await line();
    await P.map(1);
    d.run = (await page.evaluate(() => (document.querySelector('.tx-chip[aria-pressed="true"]') || { dataset: {} }).dataset.caseId));
    d.dim = await page.evaluate(() => { const h = document.getElementById("map-asis-canvas");
      return h.__bpmnViewer.get("elementRegistry").filter((e) => /Task|SubProcess/.test(e.type) && h.querySelector('.djs-element[data-element-id="' + e.id + '"]').classList.contains("pdt-dim")).map((e) => e.businessObject.name.replace(/\s+/g, " ")); });
    const mine = new Set((await steps()).filter((s) => s.run === d.run && s.state !== "hidden").map((s) => s.name));
    d.others = m.names.filter((n) => !mine.has(n)).sort();
    await shot(page, "transaction");
  } catch (e) { d.err = errText(e); }
  record("(d) a transaction's chip lights its way through the map (the steps it did not do are dimmed), and the line says when it ran and what it did differently from the first",
    !d.err && d.others.length >= 1 && JSON.stringify(d.dim.slice().sort()) === JSON.stringify(d.others) && /Starts at/.test(d.line) && /steps? · /.test(d.line) && /(extra|again|skipped|moved|Extra|Again|Skipped|Moved|twice)/i.test(d.line), JSON.stringify(d));

  // ---- (e) the list ----
  const e1 = {};
  try {
    await P.list("all");
    e1.rows = (await P.rows()).map((r) => r.name);
    e1.mapShown = await page.locator("#map-asis-canvas").isVisible();
    e1.button = await page.locator("#btn-process-view").textContent();
    await page.click('.view-mode-btn[data-level="overview"]');
    await P.open();
    e1.kept = await page.locator("#step-list").isVisible();
    await shot(page, "list");
  } catch (e) { e1.err = errText(e); }
  record("(e) Show as a list has the same steps as rows, each once; the page keeps the choice",
    !e1.err && JSON.stringify(e1.rows.slice().sort()) === JSON.stringify(m.names.slice().sort()) && !e1.mapShown && e1.kept, JSON.stringify(e1));

  // ---- (f) a change with The process on screen ----
  const f = {};
  try {
    await P.map("all");
    f.last = m.onLine[m.onLine.length - 1];
    f.count = (await named(f.last)).length;
    await P.clickBox(f.last);
    await P.change("Hide step");
    await P.drawn();
    f.hidden = (await named(f.last)).filter((s) => s.state === "hidden").length;
    f.gone = !(await P.boxes()).some((x) => x.name === f.last);
    await undo(); await P.drawn();
    f.back = (await P.boxes()).some((x) => x.name === f.last) && (await named(f.last)).every((s) => s.state !== "hidden");
    // Add step: after the step selected, in every transaction that did it.
    await P.clickBox(SAVE);
    await page.click("#btn-add-manual-step");
    await page.waitForSelector(".modal-prompt .modal-input", { timeout: T });
    await page.fill(".modal-prompt .modal-input", "File the order");
    await page.click(".modal-prompt .modal-ok");
    await page.waitForFunction(() => (require("./state.js").getSession().annotations.steps || []).some((s) => s.name === "File the order"), null, { timeout: T });
    await P.drawn();
    f.added = (await named("File the order")).length;
    const g = await P.drawing();
    const id = (n) => (g.nodes.find((x) => x.name === n) || {}).id;
    f.after = g.flows.some((x) => x.from === id(SAVE) && x.to === id("File the order"));
    // A condition, from Add.
    await P.clickBox("File the order");
    await page.locator(".step-adds button", { hasText: "Condition" }).click({ timeout: T });
    await page.fill("#step-only-when", "the customer asks for a copy");
    await page.press("#step-only-when", "Enter");
    await page.waitForFunction(() => (require("./state.js").getSession().annotations.steps || []).some((s) => s.only_when), null, { timeout: T });
    await P.drawn();
    const s2 = shape(await P.drawing());
    f.named = s2.flows.includes("the customer asks for a copy");
    f.aboveNow = s2.above.includes("File the order");
    await shot(page, "condition");
    await undo(); await undo(); await P.drawn();
    f.clean = (await P.boxes()).length === m.names.length;
    // Merge with next.
    const i = m.onLine.indexOf(SAVE);
    f.pair = i > 0 ? [m.onLine[i - 1], SAVE] : [SAVE, m.onLine[1]];
    f.before = (await steps()).filter((s) => s.run && s.state !== "hidden").length;
    await P.clickBox(f.pair[0]);
    await P.change("Merge with next");
    await wait(500); await P.drawn();
    f.merged = f.before - (await steps()).filter((s) => s.run && s.state !== "hidden").length;
    f.boxes = (await P.boxes()).length;
    await undo(); await P.drawn();
    f.restored = (await P.boxes()).length === m.names.length;
  } catch (e) { f.err = errText(e); }
  record("(f) with The process on screen, Hide step takes the step out of every transaction and off the map; Ctrl+Z brings it back",
    !f.err && f.count >= 2 && f.hidden === f.count && f.gone && f.back, JSON.stringify(f));
  record("(f) Add step puts a step after the selected one, in every transaction, and on the map; a condition on it, from Add, moves it above the usual way with its words on the line",
    !f.err && f.added === 4 && f.after && f.named && f.aboveNow && f.clean, JSON.stringify(f));
  record("(f) Merge with next joins the two steps in every transaction that did them one after the other; Ctrl+Z parts them",
    !f.err && f.merged >= 2 && f.boxes < m.names.length + 1 && f.restored, JSON.stringify(f));

  // ---- (g) a change on one transaction ----
  const g = {};
  try {
    await P.map(2);
    await P.clickBox(SAVE);
    await P.change("Hide step");
    await P.drawn();
    const mine = (await named(SAVE)).filter((s) => s.state === "hidden");
    g.hidden = mine.length;
    g.onMap = (await P.boxes()).some((x) => x.name === SAVE);
    await undo();
    g.back = (await named(SAVE)).every((s) => s.state !== "hidden");
    await P.map("all");
  } catch (e) { g.err = errText(e); }
  record("(g) with Transaction 2 on screen, Hide step takes the step out of that transaction only: its box stays on the map; Ctrl+Z brings it back",
    !g.err && g.hidden === 1 && g.onMap && g.back, JSON.stringify(g));

  // ---- (h) the To-Be map ----
  const h = {};
  const DERIVED = path.join(DIR, "derived_maps");
  const derived = () => (fs.existsSync(DERIVED) ? fs.readdirSync(DERIVED) : []);
  const maps = () => page.evaluate(() => (require("./state.js").getSession().annotations.reference_maps || []).map((x) => x.name + ":" + (x.pdd_role || "none")));
  const editor = async (btn) => {
    await page.locator(btn).click({ timeout: T });
    await page.waitForSelector("#refmap-editor-host .djs-container", { timeout: 60000 });
    await wait(900);
  };
  const leave = async () => { await page.locator("#btn-refmap-editor-close").click({ timeout: T }); await wait(1200); };
  const change = async (name) => {
    await page.evaluate((n) => { const ed = document.getElementById("refmap-editor-host").__bpmnViewer;
      ed.get("modeling").updateLabel(ed.get("elementRegistry").filter((e) => /Task$/.test(e.type))[0], n); }, name);
    await wait(1400);   // the editor writes after a delay
  };
  const inEditor = (n) => page.evaluate((x) => document.getElementById("refmap-editor-host").__bpmnViewer.get("elementRegistry").filter((e) => e.businessObject && e.businessObject.name === x).length, n);
  try {
    h.label = (await page.locator("#btn-fork-refmap").textContent()).trim();
    await wait(600);   // the undo before it is written
    await editor("#btn-fork-refmap");
    h.role = await page.locator("#refmap-editor-pdd").inputValue();
    await leave();
    h.nothing = [(await maps()).length, derived().length, (readJson(ANNO).reference_maps || []).length === 0];
    await editor("#btn-fork-refmap");
    await change("Sent by the web shop");
    await change("A change taken back");
    h.edited = await inEditor("A change taken back");
    await page.keyboard.press("Control+Z");
    await wait(1400);
    h.undone = [await inEditor("A change taken back"), await inEditor("Sent by the web shop")];
    await page.keyboard.press("Control+Y"); await wait(300);
    h.redone = await inEditor("A change taken back");
    await page.keyboard.press("Control+Z"); await wait(1400);
    await leave();
    h.maps = await maps();
    h.files = derived();
    h.file = fs.readFileSync(path.join(DERIVED, h.files[0]), "utf-8");
    h.saved = h.file.includes("Sent by the web shop") && !h.file.includes("A change taken back");
    delete h.file;
    h.list = (await page.locator("#btn-toggle-refmaps").textContent()).trim();
    await P.drawn();
    h.process = JSON.stringify((await P.boxes()).map((x) => x.name).sort()) === JSON.stringify(m.names.slice().sort());
  } catch (e) { h.err = errText(e); }
  record("(h) Draw the To-Be map opens a copy of the process map: left unchanged it keeps nothing; changed, it is listed under Edited maps with its file, and the process map stays as the steps draw it",
    !h.err && h.label === "Draw the To-Be map" && h.role === "to_be" && JSON.stringify(h.nothing) === "[0,0,true]" && JSON.stringify(h.maps) === '["To-Be map:to_be"]' && h.files.length === 1 && h.saved &&
      h.list === "Edited maps (1)" && h.process, JSON.stringify(h));
  record("(h) in the editor Ctrl+Z and Ctrl+Y undo and redo the map's own change; the project's undo does not run underneath",
    !h.err && h.edited === 1 && h.undone[0] === 0 && h.undone[1] === 1 && h.redone === 1, JSON.stringify({ edited: h.edited, undone: h.undone, redone: h.redone, err: h.err }));
  await w.close();

  // ---- (i) an As-Is copy an earlier version made ----
  const i1 = {};
  {
    const anno = readJson(ANNO);
    const to = (anno.reference_maps || [])[0];
    fs.mkdirSync(DERIVED, { recursive: true });
    fs.copyFileSync(path.join(DIR, "process_map_step.bpmn"), path.join(DERIVED, "rm_old.bpmn"));
    anno.reference_maps = [Object.assign({}, to, { map_id: "rm_old", name: "As-Is map", kind: "as_is", pdd_role: "as_is", file: "derived_maps/rm_old.bpmn", forked_from_steps: "an earlier map" })];
    fs.writeFileSync(ANNO, JSON.stringify(anno, null, 2));
  }
  let x;
  try {
    x = await open(DIR);
    await x.P.map();
    const bar = () => x.page.evaluate(() => { const e = document.getElementById("map-view-bar"); return e.hidden ? null : e.textContent.replace(/\s+/g, " ").trim(); });
    i1.bar = await bar();
    i1.next = await x.page.evaluate(() => { return (document.getElementById("next-act") || document.getElementById("btn-next-act") || {}).textContent || ""; });
    await x.page.click("#btn-map-open-asis");
    await x.page.waitForSelector("#refmap-editor-host .djs-container", { timeout: 60000 });
    await wait(500);
    i1.palette = await x.page.locator("#refmap-editor-host .djs-palette").count();
    await x.page.locator("#btn-refmap-editor-close").click({ timeout: T });
    await x.page.click("#btn-map-print-process");
    await wait(500);
    i1.after = await bar();
    i1.role = (readJson(ANNO).reference_maps || []).map((r) => r.pdd_role || "none");
    await x.page.keyboard.press("Control+z");
    await wait(500);
    i1.undone = !!(await bar());
  } catch (e) { i1.err = errText(e); }
  record("(i) a project with an edited As-Is map from an earlier version: the page says the PDD prints that map, it opens to be read (no palette), and Print the process map instead gives the PDD the process map again, the copy kept; Ctrl+Z takes it back",
    !i1.err && /PDD prints/.test(i1.bar || "") && i1.palette === 0 && i1.after === null && JSON.stringify(i1.role) === '["none"]' && i1.undone, JSON.stringify(i1));
  if (x) await x.close();

  // ---- (j) no transactions marked ----
  const j = {};
  try {
    x = await open(UNMARKED);
    await x.P.open();
    await wait(500);
    Object.assign(j, await x.page.evaluate(() => ({ text: (document.getElementById("map-message").textContent || "").replace(/\s+/g, " ").trim(),
      cta: !!document.querySelector('#map-message [data-map-cta="mark-runs"]'), map: document.getElementById("map-asis-canvas").getClientRects().length > 0,
      fork: { off: document.getElementById("btn-fork-refmap").disabled, title: document.getElementById("btn-fork-refmap").title } })));
    await shot(x.page, "locked");
    await x.page.evaluate(() => require("./views/timeline-pane.js").showTab("files"));
    await x.page.click('#map-message [data-map-cta="mark-runs"]');
    await wait(700);
    j.landed = await x.page.evaluate(() => require("./state.js").getLevel() === "flow" && document.querySelector('.anno-tab[data-anno="steps"]').classList.contains("active"));
  } catch (e) { j.err = errText(e); }
  if (x) await x.close();
  record("(j) no transactions marked: the page says so, how to mark them and shows no map; its button opens the Timeline with the pane's Steps tab; Draw the To-Be map is off and says why",
    !j.err && /^This recording has no transactions marked\./.test(j.text) && /Start a transaction here/.test(j.text) && j.cta && !j.map && j.fork.off && /mark the transactions first/.test(j.fork.title) && j.landed, JSON.stringify(j));

  // ---- (k) a failed transaction check, (l) one transaction ----
  const k = {}, l = {};
  try {
    x = await open(FAILED);
    k.overview = await x.page.evaluate(() => (document.getElementById("ov-summary").textContent || "").trim().slice(0, 400));
    await x.P.open(); await wait(500);
    k.text = await x.page.evaluate(() => (document.getElementById("map-message").textContent || "").replace(/\s+/g, " ").trim());
  } catch (e) { k.err = errText(e); }
  if (x) await x.close();
  record("(k) a failed transaction check: the page and the Overview say the check could not run, never that it was not analyzed",
    !k.err && /The transaction check could not run on this recording/.test(k.text) && /seeded by the e2e/.test(k.text) && !/not been analyzed/i.test(k.text) &&
      /The transaction check could not run on this recording/.test(k.overview), JSON.stringify(k));
  try {
    x = await open(ONE);
    await x.P.map();
    l.chips = await x.page.locator("#tx-chips").isVisible();
    l.m = shape(await x.P.drawing()); delete l.m.byId;
    l.line = await x.page.evaluate(() => (document.getElementById("process-line").textContent || "").replace(/\s+/g, " ").trim());
    await shot(x.page, "one");
  } catch (e) { l.err = errText(e); }
  if (x) await x.close();
  record("(l) one transaction: its map, every step on one line, and no chips to choose from",
    !l.err && !l.chips && l.m.names.length >= 2 && l.m.onLine.length === l.m.names.length && l.m.onePiece && /steps/.test(l.line), JSON.stringify(l));

  record("zero PAGE ERRORs", errs.length === 0, errs.slice(0, 5).join(" | "));
  for (const p of [DIR, UNMARKED, FAILED, ONE]) try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) { /* temp */ }
  const pass = results.filter((r) => r.ok).length;
  console.log("\n[process-e2e] " + pass + "/" + results.length + " checks passed, " + (results.length - pass) + " failed");
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error("[process-e2e] driver crash:", e && e.stack ? e.stack : e); process.exit(2); });
