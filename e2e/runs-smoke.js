"use strict";
/*
 * Runs-and-steps e2e smoke (BA helper cycle, lane L7a; contracts C1 to C3;
 * C4's remembered step names left the app with contract C21).
 *
 * Launches the REAL viewer on a throwaway profile (launchViewer) against a
 * TEMP copy of the committed demo session sess-2026-0514-0900, re-analyzed
 * with the current pipeline (4 marked runs, 30 drafted steps), and pins the
 * verbs of the Steps level the way an analyst uses them. A person reads a
 * run as a transaction (AD-29): the Steps level's words are checked as it
 * shows them ("Transaction 1", the line that says how many steps are not
 * checked):
 *   - the runs list: 4 runs in time order, run 1 open with its drafted steps,
 *     each with its number in the PDD; no reference to choose, nothing to
 *     confirm (C28);
 *   - one step, one text (C28): a rename to another step's name makes the two
 *     one step, This is a different step... takes one time out, each with its
 *     Ctrl+Z;
 *   - names: a rename of a run-1 draft in the step pane (Enter saves it, no
 *     Save button) names the same-key drafts of the other runs at once (still
 *     drafts, name_source "remembered"; the run says in one line how many of
 *     its names are remembered names), and no store is written in the profile
 *     (contract C21); a rename in a row is saved; the row's rename suggests
 *     the names used in the project; Ctrl+Z of the rename gives the drafted
 *     names back, Ctrl+Y renames them again;
 *   - the draft-fix count (C3, pattern_run.draft_fixes in annotations.json;
 *     the list shows no live counter, P2.9): merge / split / add / hide each
 *     count on the pattern run, renames do not, and Ctrl+Z, Unhide and
 *     deleting an added step take a count back;
 *   - the keyboard: Up / Down / Enter on the open run, and no shortcut acting
 *     on a step the list does not show (RP-12);
 *   - Mark as checked and Mark all as checked: the states, the line and the
 *     chips, and the probe line in run 1's right-click menu, whose click puts
 *     it on the clipboard; opening runs 2 to 4 records them in
 *     annotations.opened_runs;
 *   - Re-analyze (Help, Troubleshooting: the one analysis by hand, AD-22; its
 *     confirm dialog answered and the run awaited, never assumed): the
 *     confirmed and edited steps survive with their names, and re-drafted
 *     steps carry the names given in the project (the project's own names;
 *     the viewer passes no --names);
 *   - item 8: a Start marker inserted from an activity band's menu lands at the
 *     clicked moment, and the Markers list shows the time since the recording
 *     started (the one clock).
 * Lane L12b adds:
 *   - a merge in the pattern run carries to the same consecutive drafts of
 *     runs 2 to 4 (draft_keys, the pattern step's name), the toast says so in
 *     one line, it is not counted, and ONE Ctrl+Z takes all of it back;
 *   - a draft hidden in the pattern run: the toast offers Hide in all runs,
 *     which hides the same drafts elsewhere (not counted; one Ctrl+Z);
 *   - the differences review against run 1 (the demo's
 *     own extra step in run 2 and skipped step in run 3, run 4 identical);
 *   - Mark as not checked (a step's right-click menu) and its Ctrl+Z;
 *   - a drafted step is hidden, never deleted (no Delete for it, the bulk
 *     button hides), and the hidden drafts survive the analysis;
 *   - a SECOND temp copy of the demo, SEEDED with an extra step and a skipped
 *     step in run 4, opened in the same viewer: its transactions are compared
 *     with its own first transaction only (saved processes, contract C5,
 *     left the app on 2026-09-24: a process is recorded once).
 * The divider between the transactions and the selected step: a mouse drag
 * moves it and is remembered, a double-click or Enter gives the usual widths
 * back, the keys and the step panel keep each pane at its minimum; where the
 * panes stack (a window 1100 px wide or less) there is none.
 *
 * Writes only into its temp copies and its throwaway profile. Exits 0 when
 * every check passed, 1 on a failed check, 2 when it could not run (no Python
 * with the pipeline dependencies, or no Electron).
 */

const path = require("path");
const fs = require("fs");
const os = require("os");
const { execFileSync } = require("child_process");
const { _electron: electron } = require("playwright-core");
const { launchViewer, logActionError } = require("./throwaway-profile.js");

const REPO = path.resolve(__dirname, "..");
const VIEWER = path.join(REPO, "viewer");
const SRC_SESSION = path.join(REPO, "sessions", "example-aggregate", "sess-2026-0514-0900");
const electronPath = require(path.join(VIEWER, "node_modules", "electron"));
const OUT = __dirname;
const T = 20000;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function record(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`[${ok ? " OK " : "FAIL"}] ${name}` + (detail ? "  -- " + detail : ""));
}
async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, name), fullPage: true })
    .catch((e) => console.log("shot fail", name, e.message));
}
// The first line for the result detail; the whole message (with Playwright's
// call log, which says why an action could not run) is printed above it.
const errText = (e) => { logActionError("runs-smoke", e); return String((e && e.message) || e).split("\n")[0]; };

/* The demo, copied to temp and analyzed with the current pipeline. A missing
   deps-bearing Python is a hard stop (exit 2): every check reads its output. */
function freshSession() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pdt-runs-"));
  for (const f of ["events.jsonl", "manifest.json", "annotations.json"]) {
    const s = path.join(SRC_SESSION, f);
    if (fs.existsSync(s)) fs.copyFileSync(s, path.join(tmp, f));
  }
  const bundled = path.join(VIEWER, "python", "python.exe");
  const pys = fs.existsSync(bundled) ? [bundled] : ["python", "python3"];
  for (const py of pys) {
    try {
      execFileSync(py, [path.join(REPO, "normalization", "normalize.py"), tmp, "--mine"], { cwd: REPO, stdio: "ignore" });
      return tmp;
    } catch (_) { /* try the next interpreter */ }
  }
  return null;
}

const SESSION = freshSession();
if (!SESSION) {
  console.log("[runs-e2e] FATAL: no Python with the pipeline dependencies to analyze the demo");
  process.exit(2);
}
const ANNO = path.join(SESSION, "annotations.json");
const STATS = path.join(SESSION, "stats.json");
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf-8"));
const _temps = [SESSION];

/* Poll the file on disk until `pred` holds (saves are asynchronous). Returns
   the last value read, whether or not it holds. */
async function waitDisk(p, pred, ms) {
  const deadline = Date.now() + (ms || T);
  let last = null;
  while (Date.now() < deadline) {
    try { last = readJson(p); if (pred(last)) return last; } catch (_) { /* mid-write: read again */ }
    await wait(150);
  }
  return last;
}

/* Run case ids in time order, from the analysis (the same order the view and
   meta.draft_summary use). */
function runIds(statsPath) {
  return (readJson(statsPath || STATS).case_stats || []).filter((c) => !c.parent_case_id)
    .sort((a, b) => Date.parse(a.start_ts) - Date.parse(b.start_ts) || (a.case_id < b.case_id ? -1 : 1))
    .map((c) => c.case_id);
}
const stepsOf = (anno, caseId) => (anno.steps || []).filter((s) => s.case_id === caseId)
  .sort((a, b) => a.time_range.start.localeCompare(b.time_range.start));

const KEY_SEARCH = "chrome|Salesforce - Account lookup|Button:search";
const KEY_OPEN = "chrome|Salesforce - Account lookup|Button:open-customer-record";
const KEY_SAVE_ORDER = "chrome|Salesforce - Order|Button:save-order";
const KEY_CHECK = "sapgui|va01|MenuItem:check-document";
const KEY_CREATE = "sapgui|va01|Button:create-sales-order";
const KEY_EXCEL = "excel|Excel - Order Tracking.xlsx|Button:save-workbook";
const KEY_OUTLOOK = "outlook|Outlook - Order confirmation|Button:send";
const KEY_NOTEPAD = "notepad|Notepad - Internal mappings.txt|(visit)";
const NAME_SEARCH = "Look up the customer";
// A window title's separator, built so the added lines hold no dash punctuation.
const TITLE_SEP = " " + String.fromCharCode(45) + " ";
const SEARCH_DRAFTED = "Search by Customer ID";
const NAME_EXCEL = "Update the order tracker";
const NAME_NOTEPAD = "Look up the plant code";
const MERGED = "va01: Check document + va01: Create sales order";
const isCarried = (s) => s.state === "edited" && !s.draft_key && s.name === MERGED &&
  JSON.stringify(s.draft_keys) === JSON.stringify([KEY_CHECK, KEY_CREATE]);

(async () => {
  const RUNS = runIds();
  const pre = readJson(ANNO);
  const preOk = RUNS.length === 4 && !pre.pattern_run &&
    (pre.steps || []).length > 0 && pre.steps.every((s) => s.state === "auto_suggested" && s.draft_key) &&
    RUNS.map((r) => stepsOf(pre, r).length).join(",") === "7,10,6,7";
  record("precondition: the demo analyzes to 4 runs of drafted steps (7, 10, 6, 7) and no pattern run", preOk,
    "runs=" + RUNS.length + " steps per run=" + RUNS.map((r) => stepsOf(pre, r).length).join(","));
  if (!preOk) process.exit(1);

  let viewer;
  try {
    viewer = await launchViewer(electron, { executablePath: electronPath, args: [".", "--session=" + SESSION], cwd: VIEWER });
  } catch (e) {
    console.error("FATAL: could not launch viewer Electron:", e && e.stack ? e.stack : e);
    process.exit(2);
  }
  const { app, profileDir } = viewer;
  // Contract C21: the remembered step names left the app: no store is written.
  const STORE = path.join(profileDir, "pdt-library", "remembered-names.json");
  const page = await app.firstWindow();
  const pageErrors = [];
  page.on("console", (m) => { if (m.type() === "error") pageErrors.push(m.text()); });
  page.on("pageerror", (e) => pageErrors.push(String(e && e.message ? e.message : e)));
  // The window size is launchViewer's (1500x950, or PDT_E2E_WINDOW); no
  // emulated viewport, so the page is exactly what that window shows.
  await page.waitForSelector("#session-loaded", { state: "visible", timeout: T });
  await page.evaluate(() => { const d = document.getElementById("session-summary"); if (d) d.open = false; });
  await page.locator('.view-mode-btn[data-level="steps"]').click({ timeout: T });
  await page.waitForSelector("#step-list .run-group", { timeout: T });

  /* ---- page probes ------------------------------------------------------- */
  const runsState = () => page.evaluate(() => [...document.querySelectorAll("#step-list .run-group")].map((g) => ({
    caseId: g.dataset.caseId || null, group: g.dataset.group || null,
    open: g.classList.contains("open"), pattern: g.classList.contains("pattern"),
    title: ((g.querySelector(".run-title") || {}).textContent || "").trim(),
    fixes: ((g.querySelector(".run-fixes") || {}).textContent || "").trim(),
    namesNote: ((g.querySelector(".run-names-note") || {}).textContent || "").trim(),
    meta: ((g.querySelector(".run-meta") || {}).textContent || "").trim(),
    // 2.0.1: the differences are on the rows (a mark, a greyed Skipped row),
    // each with the line the PDD's 4.1 prints as its title.
    diffs: [...new Set([...g.querySelectorAll('.step-row:not(.step-ghost) .step-diff, .step-ghost[data-ghost="skipped"]')]
      .map((el) => (el.getAttribute("title") || "").trim()))].sort(),
    // The open transaction's acts: its buttons.
    acts: [...g.querySelectorAll(".run-actions > button, .run-row button[data-act]")].map((b) => b.dataset.act),
    showHidden: (() => { const cb = g.querySelector('[data-act="show-hidden"]'); return cb ? { checked: cb.checked, label: (cb.parentElement.textContent || "").trim() } : null; })(),
    rows: [...g.querySelectorAll(".step-row")].map((r) => ({
      id: r.dataset.stepId, state: r.dataset.state,
      num: ((r.querySelector(".step-num") || {}).textContent || "").trim(),
      name: ((r.querySelector(".step-name") || {}).textContent || "").trim(),
      chip: ((r.querySelector(".step-chip") || {}).textContent || "").trim(),
      tags: r.querySelectorAll(".step-remembered").length,
      selected: r.classList.contains("selected"),
    })),
  })));
  const group = async (caseId) => (await runsState()).find((g) => g.caseId === caseId) || null;
  // The line over the list while steps are not checked ("" when none is).
  const checkLine = () => page.evaluate(() => ((document.querySelector("#steps-check > span") || {}).textContent || "").trim());
  const waitLine = (want) => page.waitForFunction((w) => ((document.querySelector("#steps-check > span") || {}).textContent || "").trim() === w, want, { timeout: T });
  const groupSel = (caseId) => '#step-list .run-group[data-case-id="' + caseId + '"]';
  // The probe line lives in run 1's right-click menu once every step is checked
  // ("Copy: <line>"); "" when the run's menu offers none.
  const probeOf = async (caseId) => {
    await page.locator(groupSel(caseId) + " > .run-row").click({ button: "right", timeout: T });
    const item = page.locator('#run-ctx-menu [data-act="copy-probe"]');
    const shown = await item.waitFor({ state: "visible", timeout: 1500 }).then(() => true, () => false);
    const text = shown ? ((await item.textContent()) || "").trim().replace(/^Copy: /, "") : "";
    await page.keyboard.press("Escape");
    return text;
  };
  async function openRun(caseId) {
    const g = await group(caseId);
    if (g && g.open) return;
    await page.locator(groupSel(caseId) + " > .run-row").click({ timeout: T });
    await page.waitForFunction((sel) => { const g = document.querySelector(sel); return !!(g && g.classList.contains("open")); },
      groupSel(caseId), { timeout: T });
  }
  const rowByName = (caseId, name) => page.locator(groupSel(caseId) + " .step-row").filter({
    has: page.locator(".step-name", { hasText: new RegExp("^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$") }),
  });
  const rowById = (id) => page.locator('#step-list .step-row[data-step-id="' + id + '"]');
  // P2.9: the list shows no live fix counter; the count is the pattern run's
  // record in annotations.json (what the probe line reads once it is
  // confirmed). No record yet reads as zero fixes.
  const fixesOnDisk = () => {
    const pr = readJson(ANNO).pattern_run;
    return JSON.stringify((pr && pr.draft_fixes) || { merge: 0, split: 0, add: 0, drop: 0 });
  };
  const fx = (merge, split, add, drop) => JSON.stringify({ merge, split, add, drop });
  const waitFixes = async (want) => {
    const deadline = Date.now() + T;
    let got = null;
    while (Date.now() < deadline) {
      try { got = fixesOnDisk(); if (got === want) return; } catch (_) { /* mid-write: read again */ }
      await wait(150);
    }
    throw new Error("draft_fixes stayed " + got + ", expected " + want);
  };
  const waitRows = (caseId, n) => page.waitForFunction(([sel, k]) =>
    document.querySelectorAll(sel + " .step-row").length === k, [groupSel(caseId), n], { timeout: T });
  const toastText = () => page.$eval("#toast", (el) => ({ text: el.textContent || "", error: el.className.includes("error") }));
  // Wait until the toast shows `re` (a toast is transient: read it while it shows).
  const waitToast = (re) => page.waitForFunction((src) => {
    const el = document.getElementById("toast");
    return !!(el && el.classList.contains("show") && new RegExp(src).test(el.textContent || ""));
  }, re.source, { timeout: T });
  const metaDiffs = (meta) => (/ · (no differences|\d+ differences?)$/.exec(meta || "") || [])[1] || null;
  const FIX0 = fx(0, 0, 0, 0);
  const [R1, R2, R3, R4] = RUNS;

  // ---- 1. the runs list ----------------------------------------------------
  {
    const st = await runsState();
    const r1 = st[0] || {};
    // AD-29: the list's title and the one line under it say what a transaction is.
    const pane = await page.evaluate(() => ({
      title: ((document.querySelector("#session-layout-steps .editor-list-pane .editor-pane-title") || {}).textContent || "").replace(/\s+/g, " ").trim(),
      note: ((document.getElementById("runs-pane-note") || {}).textContent || "").trim(),
      line: ((document.querySelector("#steps-check > span") || {}).textContent || "").trim(),
      act: ((document.querySelector('#steps-check [data-act="check-all"]') || {}).textContent || "").trim(),
      old: document.querySelectorAll('.run-pattern-badge, .run-group .run-status, [data-act="confirm-run"], [data-act="reopen-run"]').length,
    }));
    const okPane = pane.title === "Transactions · 4" && pane.note === "" && pane.line === "8 steps, none checked yet" &&
      pane.act === "Mark all as checked" && pane.old === 0;
    record("AD-29 + C28: the Steps list is headed Transactions · 4; one line over it says 8 steps, none checked yet, with Mark all as checked; no reference badge, no status and no Confirm transaction anywhere",
      okPane, JSON.stringify(pane));
    const ok = st.length === 4 && st.map((g) => g.caseId).join() === RUNS.join() &&
      st.map((g) => g.title).join() === "Transaction 1,Transaction 2,Transaction 3,Transaction 4" &&
      r1.open && st.filter((g) => g.open).length === 1 &&
      r1.rows.length === 7 && r1.rows.every((r) => r.chip === "") &&
      r1.rows.map((r) => r.num).join() === "1,2,3,4,5,7,8" &&
      r1.fixes === "" && r1.acts.length === 0;
    record("Steps shows the 4 transactions in time order; transaction 1 open with its 7 drafted steps, each with its number in the PDD (6 is the step only transaction 2 did), no chip on a row while none is checked and no live fix counter", ok,
      JSON.stringify({ rows: r1.rows, acts: r1.acts, runs: st.map((g) => ({ t: g.title, open: g.open, rows: g.rows.length, fixes: g.fixes })) }));
    if (!ok) await shot(page, "fail-runs-list.png");
  }

  // ---- 2. a rename in a row of run 2 is saved --------------------------------
  {
    let err = null, toast = null;
    try {
      await openRun(R2);
      // By id: once the rename input opens, the name no longer matches.
      const row = rowById(await rowByName(R2, "Notepad - Internal mappings.txt").getAttribute("data-step-id", { timeout: T }));
      await row.locator(".step-name").dblclick({ timeout: T });
      const input = row.locator(".step-name-edit");
      await input.fill(NAME_NOTEPAD, { timeout: T });
      await input.press("Enter");
    } catch (e) { err = errText(e); }
    const disk = await waitDisk(ANNO, (a) => stepsOf(a, R2).some((s) => s.draft_key === KEY_NOTEPAD && s.name === NAME_NOTEPAD));
    const saved = stepsOf(disk, R2).find((s) => s.draft_key === KEY_NOTEPAD) || {};
    toast = await toastText().catch(() => null);
    const ok = !err && saved.name === NAME_NOTEPAD && saved.state === "edited" && !(toast && toast.error) && !fs.existsSync(STORE);
    record("a rename in a row of transaction 2 is saved (edited, its name), with no error and no remembered-names store in the profile (contract C21)",
      ok, JSON.stringify({ err, toast: toast && toast.text.slice(0, 160), saved: { name: saved.name, state: saved.state }, store: fs.existsSync(STORE) }));
    if (!ok) await shot(page, "fail-runs-row-rename.png");
  }

  // ---- 3. no reference to choose (C28) ----------------------------------------
  {
    let err = null, items = null;
    try {
      await openRun(R3);
      await page.locator(groupSel(R3) + " > .run-row").click({ button: "right", timeout: T });
      await wait(300);
      items = await page.$$eval("#run-ctx-menu > *", (els) => els.map((e) => (e.textContent || "").trim()));
      await page.keyboard.press("Escape");
    } catch (e) { err = errText(e); }
    record("C28: a transaction's right-click offers no Use as reference transaction, and nothing is written for looking",
      !err && Array.isArray(items) && items.length === 0 && !readJson(ANNO).pattern_run, JSON.stringify({ err, items }));
  }

  // ---- 4. rename a run-1 draft: named in runs 2 to 4 at once -----------------
  let searchIds = {};
  {
    let err = null;
    try {
      await openRun(R1);
      await rowByName(R1, "Search by Customer ID").click({ timeout: T });
      // No Save button: Enter saves the name.
      await page.locator("#step-name").fill(NAME_SEARCH, { timeout: T });
      await page.locator("#step-name").press("Enter");
      await page.waitForFunction((n) => [...document.querySelectorAll("#step-list .step-row .step-name")].some((e) => e.textContent.trim() === n),
        NAME_SEARCH, { timeout: T });
    } catch (e) { err = errText(e); }
    const disk = await waitDisk(ANNO, (a) => RUNS.slice(1).every((r) => stepsOf(a, r).some((s) => s.draft_key === KEY_SEARCH && s.name === NAME_SEARCH)));
    const per = RUNS.map((r) => stepsOf(disk, r).find((s) => s.draft_key === KEY_SEARCH) || {});
    searchIds = Object.fromEntries(RUNS.map((r, i) => [r, per[i].step_id]));
    const store = fs.existsSync(STORE);
    const ok = !err && per[0].name === NAME_SEARCH && per[0].state === "edited" &&
      per.slice(1).every((s) => s.name === NAME_SEARCH && s.state === "auto_suggested" && s.name_source === "remembered") &&
      store === false;
    record("renaming a run-1 draft names the same-key drafts of runs 2 to 4 at once (still drafts, name_source remembered); no store is written in the profile (contract C21)",
      ok, JSON.stringify({ err, per: per.map((s) => [s.state, s.name, s.name_source]), store }));

    // Lane FX2 (validation pass 3, F4): the rename's Ctrl+Z gives every
    // transaction its drafted name back, and Ctrl+Y renames them again.
    const und = {};
    const searchName = (a, r) => (stepsOf(a, r).find((s) => s.draft_key === KEY_SEARCH) || {}).name;
    try {
      await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
      await page.keyboard.press("Control+z");
      const a1 = await waitDisk(ANNO, (a) => RUNS.every((r) => searchName(a, r) !== NAME_SEARCH));
      und.undoneNames = RUNS.map((r) => searchName(a1, r));
      await page.keyboard.press("Control+y");
      const a2 = await waitDisk(ANNO, (a) => RUNS.every((r) => searchName(a, r) === NAME_SEARCH));
      und.redoneNames = RUNS.map((r) => searchName(a2, r));
      und.store = fs.existsSync(STORE);
    } catch (e) { und.err = errText(e); }
    record("lane FX2: Ctrl+Z of that rename gives every transaction its drafted name back; Ctrl+Y renames them again (no store, contract C21)",
      !und.err && und.undoneNames.every((n) => n && n !== NAME_SEARCH) &&
        und.redoneNames.every((n) => n === NAME_SEARCH) && und.store === false,
      JSON.stringify(und));

    await openRun(R2);
    const g2 = await group(R2);
    const row2 = g2.rows.find((r) => r.id === searchIds[R2]) || {};
    const ok2 = row2.name === NAME_SEARCH && row2.chip === "" && g2.rows.every((r) => r.tags === 0) && g2.namesNote === "";
    record("run 2 shows the new name on its draft right away (no chip, it matches its drafts; no tag on the row, and no line counting the names given for the analyst), without a re-analysis",
      ok2, JSON.stringify({ row2, namesNote: g2.namesNote }));
    if (!(ok && ok2)) await shot(page, "fail-runs-rename.png");

    // Item 6: a row's rename suggests the names used in the project, the
    // names given first; the step pane's name offers the library (C21), no
    // datalist.
    let sugg = null;
    try {
      const rid = await rowByName(R2, "Salesforce - Order: Save order").getAttribute("data-step-id", { timeout: T });
      await rowById(rid).click({ timeout: T });
      await page.waitForSelector("#step-name", { timeout: T });
      const paneList = await page.evaluate(() => document.getElementById("step-name").getAttribute("list"));
      await rowById(rid).locator(".step-name").dblclick({ timeout: T });
      await page.waitForSelector("#step-list .step-name-edit", { timeout: T });
      sugg = await page.evaluate(() => {
        const input = document.querySelector("#step-list .step-name-edit");
        const dl = document.getElementById(input.getAttribute("list") || "");
        return { list: input.getAttribute("list"), options: dl ? [...dl.querySelectorAll("option")].map((o) => o.value) : null };
      });
      sugg.paneList = paneList;
      await page.keyboard.press("Escape");
    } catch (e) { sugg = { err: errText(e) }; }
    const opts = (sugg && sugg.options) || [];
    const ok3 = !!(sugg && !sugg.err && sugg.paneList === null && opts.includes(NAME_SEARCH) && opts.includes(NAME_NOTEPAD) &&
      opts.includes("va01: Check document") && opts.indexOf(NAME_SEARCH) < opts.indexOf("va01: Check document"));
    record("item 6: a row's rename suggests the names used in the project, the names given before the drafted ones; the step pane's name has no such list (it offers the library, contract C21)",
      ok3, JSON.stringify(sugg && { list: sugg.list, paneList: sugg.paneList, first: opts.slice(0, 4), n: opts.length, err: sugg.err }));
  }

  // ---- 4b. one step, one text (contract C28, ADR-0030) --------------------------
  {
    const searches = (a) => RUNS.map((r) => stepsOf(a, r).find((s) => s.step_id === searchIds[r]) || {});
    const SAVE = "Salesforce - Order: Save order", OWN = "Look up the delivery address", TEXT = "Finds the customer by the number on the order.";
    const C = {};
    try {
      // A description written in transaction 2 is the step's everywhere.
      await openRun(R2);
      await rowById(searchIds[R2]).click({ timeout: T });
      await page.locator("#step-desc").fill(TEXT, { timeout: T });
      await page.locator("#step-desc").press("Tab");
      const d = await waitDisk(ANNO, (a) => searches(a).every((s) => s.description === TEXT));
      C.described = searches(d).map((s) => s.description === TEXT);
      C.entry = (d.process_steps || []).filter((e) => e.name === NAME_SEARCH).map((e) => e.description);
      await openRun(R1);
      await rowById(searchIds[R1]).click({ timeout: T });
      C.shown = await page.locator("#step-desc").inputValue({ timeout: T });
      C.entries = d.process_steps.length;
      // This is a different step...: one time leaves; the others stay.
      await openRun(R3);
      await rowById(searchIds[R3]).click({ button: "right", timeout: T });
      await page.locator("#step-ctx-menu div", { hasText: /^This is a different step…$/ }).click({ timeout: T });
      C.ask = ((await page.locator(".modal-prompt").textContent({ timeout: T })) || "").replace(/\s+/g, " ").trim();
      await page.locator(".modal-prompt .modal-input").fill(OWN, { timeout: T });
      await page.locator(".modal-prompt .modal-ok").click({ timeout: T });
      const own = await waitDisk(ANNO, (a) => searches(a)[2].name === OWN);
      C.own = { names: searches(own).map((s) => s.name), entries: own.process_steps.length,
        apart: searches(own)[2].process_step !== searches(own)[0].process_step };
      // Renamed back to the step's name, it is that step again.
      await rowById(searchIds[R3]).locator(".step-name").dblclick({ timeout: T });
      await page.locator("#step-list .step-name-edit").fill(NAME_SEARCH, { timeout: T });
      await page.locator("#step-list .step-name-edit").press("Enter");
      await waitToast(/is one step now/);
      C.joinToast = (await toastText()).text;
      const back = await waitDisk(ANNO, (a) => searches(a)[2].name === NAME_SEARCH && searches(a)[2].process_step === searches(a)[0].process_step);
      C.back = { same: new Set(searches(back).map((s) => s.process_step)).size === 1, entries: back.process_steps.length };
      // Two Ctrl+Z: the rename, then the step of its own.
      await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
      await page.keyboard.press("Control+z");
      await waitDisk(ANNO, (a) => searches(a)[2].name === OWN);
      await page.keyboard.press("Control+z");
      const z = await waitDisk(ANNO, (a) => searches(a)[2].name === NAME_SEARCH);
      C.undone = { same: new Set(searches(z).map((s) => s.process_step)).size === 1, state: searches(z)[2].state, entries: z.process_steps.length };
      // Two steps of one transaction given one name are one step, done twice.
      await openRun(R1);
      const saveId = await rowByName(R1, SAVE).getAttribute("data-step-id", { timeout: T });
      await rowById(saveId).locator(".step-name").dblclick({ timeout: T });
      await page.locator("#step-list .step-name-edit").fill(NAME_SEARCH, { timeout: T });
      await page.locator("#step-list .step-name-edit").press("Enter");
      const two = await waitDisk(ANNO, (a) => !a.steps.some((s) => s.name === SAVE));
      C.two = { named: two.steps.filter((s) => s.name === NAME_SEARCH).length, entries: two.process_steps.length };
      await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
      await page.keyboard.press("Control+z");
      const y = await waitDisk(ANNO, (a) => a.steps.filter((s) => s.name === SAVE).length === 4);
      C.apartAgain = { saves: y.steps.filter((s) => s.name === SAVE).length, entries: y.process_steps.length };
      // The description goes too, so the checks after this start as before.
      await page.keyboard.press("Control+z");
      await waitDisk(ANNO, (a) => searches(a).every((s) => s.description !== TEXT));
    } catch (e) { C.err = errText(e); }
    const okOne = !C.err && C.described.every(Boolean) && C.shown === TEXT && JSON.stringify(C.entry) === JSON.stringify([TEXT]) && C.entries === 8;
    record("C28: a description written on a step in transaction 2 is the step's in every transaction, stored once (process_steps: 8 for 30 times)",
      okOne, JSON.stringify({ err: C.err, described: C.described, shown: C.shown, entry: C.entry, entries: C.entries }));
    const okOwn = !C.err && /Here it is not “Look up/.test(C.ask || "") && C.own.names.join("|") === [NAME_SEARCH, NAME_SEARCH, OWN, NAME_SEARCH].join("|") &&
      C.own.apart && C.own.entries === 9 && /“Look up.*” is one step now, wherever it was done/.test(C.joinToast || "") &&
      C.back.same && C.back.entries === 8 && C.undone.same && C.undone.state === "auto_suggested" && C.undone.entries === 8;
    record("C28: This is a different step... asks its name and takes that one time out; renamed back it joins the step again, and the toast says so; Ctrl+Z undoes each",
      okOwn, JSON.stringify({ err: C.err, ask: C.ask, own: C.own, joinToast: C.joinToast, back: C.back, undone: C.undone }));
    record("C28: a step renamed to another step's name is that step, in every transaction (8 times it was done, 7 steps); Ctrl+Z parts them",
      !C.err && C.two.named === 8 && C.two.entries === 7 && C.apartAgain.saves === 4 && C.apartAgain.entries === 8,
      JSON.stringify({ err: C.err, two: C.two, again: C.apartAgain }));
    if (!(okOne && okOwn)) await shot(page, "fail-runs-one-step.png");
  }

  // ---- 5. the draft-fix counter (C3) ------------------------------------------
  {
    await openRun(R1);
    record("C3: renames are not counted (the pattern run's record still reads 0 fixes)", fixesOnDisk() === FIX0, fixesOnDisk());

    // Merge with next (right-click menu).
    let err = null, disk = null, mergeToast = null, menuItems = null;
    try {
      await rowByName(R1, "va01: Check document").click({ button: "right", timeout: T });
      await page.waitForSelector("#step-ctx-menu", { timeout: T });
      menuItems = await page.$$eval("#step-ctx-menu > div", (els) => els.map((d) => (d.textContent || "").trim()).filter(Boolean));
      await page.locator("#step-ctx-menu div", { hasText: /^Merge with next$/ }).click({ timeout: T });
      await waitToast(/Merged here and in/);
      mergeToast = (await toastText()).text;
      await waitRows(R1, 6);
      await waitFixes(fx(1, 0, 0, 0));
      disk = await waitDisk(ANNO, (a) => a.pattern_run && a.pattern_run.draft_fixes && a.pattern_run.draft_fixes.merge === 1);
    } catch (e) { err = errText(e); }
    const g = await group(R1);
    const merged = g.rows.find((r) => r.name === MERGED);
    const pr = disk && disk.pattern_run;
    const ok = !err && merged && merged.chip === "" && g.rows.filter((r) => r.chip === "Not checked").length === 4 && pr && pr.case_id === R1 && pr.confirmed_at === null &&
      pr.drafted_steps === 7 && JSON.stringify(pr.draft_fixes) === JSON.stringify({ merge: 1, split: 0, add: 0, drop: 0 });
    record("C3: Merge with next on the pattern run counts one merge (pattern_run written: run 1, drafted_steps 7)",
      ok, JSON.stringify({ err, merged, pattern_run: pr, fixes: g.fixes }));
    if (!ok) await shot(page, "fail-runs-merge.png");
    // L12b item 6: the step menu offers no automation-candidate flag (ADR-0027);
    // waste is its one flag, since C25 the step editor's No longer needed
    // (Mark as no longer needed), and its take-out item for a draft reads
    // Hide step.
    const okMenu = !!menuItems && !menuItems.some((t) => /automation|waste/i.test(t)) &&
      menuItems.includes("Mark as no longer needed") && menuItems.includes("Hide step") && menuItems.includes("Merge with next");
    record("L12b item 6: the step menu has no automation-candidate item; Mark as no longer needed (C25: the waste flag) is its one flag and a draft's take-out item reads Hide step",
      okMenu, JSON.stringify(menuItems));

    // L12b items 1 and 2: the merged step keeps its members' keys, and the merge
    // carries to runs 2 to 4 (run 2 does the pair twice), named like the pattern
    // step; the one-line toast says so; the carried merges are not counted.
    const carried = RUNS.map((r) => stepsOf(disk || { steps: [] }, r));
    const st = await runsState();
    const metaOf = (c) => (st.find((x) => x.caseId === c) || {}).meta || "";
    const leftover = carried.flat().filter((s) => s.draft_key === KEY_CHECK || s.draft_key === KEY_CREATE);
    const okCarry = !err && isCarried(carried[0].find((s) => s.name === MERGED) || {}) &&
      carried.map((l) => l.filter(isCarried).length).join() === "1,2,1,1" &&
      carried.map((l) => l.length).join() === "6,8,5,6" && leftover.length === 0 &&
      [R2, R3, R4].map(metaOf).map((m) => m.split(" · ")[0]).join() === "8 steps,5 steps,6 steps" &&
      mergeToast === "Merged here and in 3 other transactions. Ctrl+Z undoes it.";
    record("L12b items 1-2: the pattern merge keeps draft_keys and carries to the same drafts of runs 2 to 4 (run 2 twice), named like the pattern step, not counted; the toast says \"Merged here and in 3 other transactions\"",
      okCarry, JSON.stringify({ err, toast: mergeToast, carriedPerRun: carried.map((l) => l.filter(isCarried).length),
        stepsPerRun: carried.map((l) => l.length), leftover: leftover.length, metas: [R2, R3, R4].map(metaOf) }));
    if (!okCarry) await shot(page, "fail-runs-carry.png");

    // ONE Ctrl+Z takes the merge, its count and every carried merge back; Ctrl+Y
    // brings all of it back.
    let err2 = null, undone = null, redone = null;
    try {
      await page.keyboard.press("Control+z");
      await waitRows(R1, 7);
      await waitFixes(FIX0);
      undone = await waitDisk(ANNO, (a) => RUNS.map((r) => stepsOf(a, r).length).join() === "7,10,6,7");
      await page.keyboard.press("Control+y");
      await waitRows(R1, 6);
      await waitFixes(fx(1, 0, 0, 0));
      redone = await waitDisk(ANNO, (a) => RUNS.map((r) => stepsOf(a, r).length).join() === "6,8,5,6");
    } catch (e) { err2 = errText(e); }
    const undoneClean = !!undone && RUNS.map((r) => stepsOf(undone, r).length).join() === "7,10,6,7" &&
      undone.steps.every((s) => s.draft_key && !s.draft_keys) &&
      undone.steps.filter((s) => s.draft_key === KEY_CHECK || s.draft_key === KEY_CREATE).length === 10 &&
      undone.steps.filter((s) => s.draft_key === KEY_CHECK || s.draft_key === KEY_CREATE).every((s) => s.state === "auto_suggested");
    const redoneAll = !!redone && RUNS.map((r) => stepsOf(redone, r).filter(isCarried).length).join() === "1,2,1,1";
    record("C3 + L12b: ONE Ctrl+Z takes the merge, its count and the 4 carried merges back (every step a draft again); Ctrl+Y brings them all back",
      !err2 && undoneClean && redoneAll, err2 || JSON.stringify({ undoneClean, redoneAll }));

    // 2.0.1: S says where to split; the scissors after an action in the step
    // pane's Recorded actions split there (a split); Ctrl+Z takes it back.
    let err3 = null;
    try {
      await rowByName(R1, "Excel - Order Tracking.xlsx: Save workbook").click({ timeout: T });
      await page.keyboard.press("s");
      await page.waitForFunction(() => /Click the scissors after the action/.test((document.getElementById("toast") || {}).textContent || ""), null, { timeout: T });
      await page.locator("#step-recorded .si-split-btn").first().click({ timeout: T });
      await waitRows(R1, 7);
      await waitFixes(fx(1, 1, 0, 0));
      await page.keyboard.press("Control+z");
      await waitRows(R1, 6);
      await waitFixes(fx(1, 0, 0, 0));
    } catch (e) { err3 = errText(e); }
    record("C3 + 2.0.1: S says where to split; the scissors after an action split the selected step there and count a split; Ctrl+Z takes the split and its count back",
      !err3, err3 || "7 rows / split 1, then 6 rows / split 0");

    // Hide a draft (a drop), list it with Show hidden steps, Unhide (drop back).
    let err4 = null, hiddenRow = null;
    const hideAll = { offer: null, done: null, disk: null, fixes: null, undone: null };
    try {
      const outlook = rowByName(R1, "Outlook - Order confirmation: Send");
      const oid = await outlook.getAttribute("data-step-id");
      await outlook.click({ timeout: T });
      await page.locator("#btn-step-hide", { hasText: /^Hide step$/ }).click({ timeout: T });
      await waitRows(R1, 5);
      await waitFixes(fx(1, 0, 0, 1));
      // L12b item 2: the toast offers Hide in all transactions (runs 2 and 4
      // have this draft, run 3 does not); it hides them in one edit, not
      // counted, and one Ctrl+Z shows them again (the pattern hide stays).
      await waitToast(/Hide in all transactions/);
      hideAll.offer = (await toastText()).text;
      await page.locator('#toast [data-act="hide-all-runs"]').click({ timeout: T });
      await waitToast(/Hidden here and in/);
      hideAll.done = (await toastText()).text;
      hideAll.disk = await waitDisk(ANNO, (a) => [R2, R4].every((r) => stepsOf(a, r).some((s) => s.draft_key === KEY_OUTLOOK && s.state === "hidden")));
      hideAll.fixes = fixesOnDisk();
      await page.keyboard.press("Control+z");
      hideAll.undone = await waitDisk(ANNO, (a) => [R2, R4].every((r) => stepsOf(a, r).some((s) => s.draft_key === KEY_OUTLOOK && s.state === "auto_suggested")));
      await waitRows(R1, 5);
      const toggle = page.locator(groupSel(R1) + ' [data-act="show-hidden"]');
      await toggle.check({ timeout: T });
      await waitRows(R1, 6);
      hiddenRow = ((await group(R1)).rows.find((r) => r.id === oid)) || null;
      await rowById(oid).click({ timeout: T });
      await page.locator("#btn-step-hide", { hasText: "Unhide" }).click({ timeout: T });
      await waitFixes(fx(1, 0, 0, 0));
      await waitRows(R1, 6);
    } catch (e) { err4 = errText(e); }
    // With nothing hidden any more the switch is gone (no switch that does nothing).
    const noToggle = (await group(R1)).showHidden === null;
    const ok4 = !err4 && hiddenRow && hiddenRow.chip === "Hidden" && hiddenRow.state === "hidden" && noToggle;
    record("C3: hiding a draft counts a drop; Show hidden steps lists it with a Hidden chip; Unhide takes the drop back",
      ok4, err4 || JSON.stringify(hiddenRow));
    const outlookOf = (a, r) => stepsOf(a || { steps: [] }, r).filter((s) => s.draft_key === KEY_OUTLOOK);
    const okAll = !err4 && hideAll.offer === "Step hidden. 2 other transactions have the same drafted step.Hide in all transactions" &&
      hideAll.done === "Hidden here and in 2 other transactions. Ctrl+Z undoes it." &&
      [R2, R4].every((r) => outlookOf(hideAll.disk, r).length === 1 && outlookOf(hideAll.disk, r)[0].state === "hidden" &&
        outlookOf(hideAll.disk, r)[0]._prev_state === "auto_suggested") &&
      outlookOf(hideAll.disk, R3).length === 0 && outlookOf(hideAll.disk, R1)[0].state === "hidden" &&
      hideAll.fixes === fx(1, 0, 0, 1) &&
      [R2, R4].every((r) => outlookOf(hideAll.undone, r)[0].state === "auto_suggested") &&
      outlookOf(hideAll.undone, R1)[0].state === "hidden";
    record("L12b item 2: hiding a pattern draft offers Hide in all transactions in its toast; it hides runs 2 and 4's same draft (not counted), and one Ctrl+Z shows them again while the pattern hide stays",
      okAll, JSON.stringify({ err: err4, offer: hideAll.offer, done: hideAll.done, fixes: hideAll.fixes,
        hidden: [R2, R4].map((r) => (outlookOf(hideAll.disk, r)[0] || {}).state), undone: [R2, R4].map((r) => (outlookOf(hideAll.undone, r)[0] || {}).state) }));
    if (!okAll) await shot(page, "fail-runs-hide-all.png");

    // + Add step lands in the open run: an add; deleting it takes the add back.
    // C16: a step added by hand has no time; C22 (2.0.5): it comes right after
    // the selected step, placed there, not after every step with a time.
    let err5 = null, added = null, addedDisk = null;
    try {
      await rowById(searchIds[R1]).click({ timeout: T });
      await page.locator("#btn-add-manual-step").click({ timeout: T });
      await page.locator(".modal-prompt .modal-input").fill("Check the stock", { timeout: T });
      await page.locator(".modal-prompt .modal-ok").click({ timeout: T });
      await waitRows(R1, 7);
      await waitFixes(fx(1, 0, 1, 0));
      const g1 = await group(R1);
      added = { index: g1.rows.findIndex((r) => r.name === "Check the stock"), rows: g1.rows.length,
        after: g1.rows.findIndex((r) => r.id === searchIds[R1]),
        row: g1.rows.find((r) => r.name === "Check the stock") };
      addedDisk = (await waitDisk(ANNO, (a) => (a.steps || []).some((s) => s.name === "Check the stock")))
        .steps.find((s) => s.name === "Check the stock");
      await page.locator("#btn-step-delete").click({ timeout: T });
      await page.locator(".modal-confirm .modal-ok").click({ timeout: T });
      await waitRows(R1, 6);
      await waitFixes(fx(1, 0, 0, 0));
    } catch (e) { err5 = errText(e); }
    const ok5 = !err5 && added && added.after >= 0 && added.index === added.after + 1 && added.row.chip === "" && addedDisk &&
      addedDisk.case_id === R1 && addedDisk.state === "manually_authored" &&
      addedDisk.time_range === null && addedDisk.order === 1 && addedDisk.placed_after === searchIds[R1];
    record("C3 + C16 + C22: + Add step lands in the open run as a step without a time (checked, since the analyst wrote it: no chip; run 1, order 1), right after the selected step (placed after it), and counts an add; deleting it takes the add back",
      ok5, JSON.stringify({ err: err5, added, disk: addedDisk && { case_id: addedDisk.case_id, state: addedDisk.state,
        time_range: addedDisk.time_range, order: addedDisk.order, placed_after: addedDisk.placed_after } }));
    if (!(ok4 && ok5)) await shot(page, "fail-runs-fixes.png");
  }

  // ---- 6. the keyboard (item 9): only on what the list shows -----------------
  {
    let err = null, afterMove = null, renaming = null;
    try {
      const g = await group(R1);
      await rowById(g.rows[0].id).click({ timeout: T });
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      afterMove = (await group(R1)).rows.findIndex((r) => r.selected);
      await page.keyboard.press("Enter");
      await page.waitForSelector(groupSel(R1) + " .step-row.selected .step-name-edit", { timeout: T });
      renaming = await page.evaluate(() => document.activeElement && document.activeElement.className);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector(".step-name-edit"), null, { timeout: T });
    } catch (e) { err = errText(e); }
    record("item 9: Up / Down move the selection within the open run; Enter opens the rename of that row",
      !err && afterMove === 2 && renaming === "step-name-edit", JSON.stringify({ err, afterMove, renaming }));

    // A selection the list does not show (a run-3 step while run 1 is open).
    // Each key is checked on its own against the WHOLE run-3 steps: S then M
    // on the same step would split and merge back into the same id and name,
    // so a check of ids and names alone could not see either of them act.
    const run3 = () => JSON.stringify(stepsOf(readJson(ANNO), R3).map((s) =>
      [s.step_id, s.name, s.state, s.draft_key || null, s.time_range, (s.evidence || {}).interaction_event_ids]));
    const hidden3 = stepsOf(readJson(ANNO), R3)[2].step_id;
    await page.evaluate((sid) => {
      require("./state.js").setSelectedStepId(sid);
      require("./views/steps-view.js").renderStepsLevel();
    }, hidden3);
    const visibleRow = await page.$('#step-list .step-row[data-step-id="' + hidden3 + '"]');
    const before = run3();
    await page.keyboard.press("s");
    await wait(1000);
    const afterS = run3();
    await page.keyboard.press("m");
    await wait(1000);
    const afterM = run3();
    record("RP-12: S and M do nothing to a selected step the list does not show (run 3's step while run 1 is open)",
      visibleRow === null && before === afterS && before === afterM,
      "rowShown=" + !!visibleRow + " unchangedAfterS=" + (before === afterS) + " unchangedAfterM=" + (before === afterM));
    await page.evaluate(() => { require("./state.js").setSelectedStepId(null); require("./views/steps-view.js").renderStepsLevel(); });
  }

  // ---- 7. Mark as checked, Mark all as checked and the probe line --------------
  const PROBE = "Transaction 1: 7 drafted steps, 1 boundary fix (merge 1, split 0, add 0, hide 0)";
  {
    let err = null, probe = null, one = null;
    try {
      const before = await checkLine();
      const openId = await rowByName(R1, "Salesforce - Account lookup: Open customer record").getAttribute("data-step-id", { timeout: T });
      await rowById(openId).click({ timeout: T });
      const btn = page.locator("#btn-step-check");
      const label = ((await btn.textContent({ timeout: T })) || "").trim();
      await btn.click({ timeout: T });
      await waitLine("3 steps not checked");
      const g = await group(R1);
      one = { before, label, gone: await page.locator("#btn-step-check").count() === 0,
        chip: (g.rows.find((r) => r.id === openId) || {}).chip, left: g.rows.filter((r) => r.chip === "Not checked").length,
        record: (readJson(ANNO).pattern_run || {}).confirmed_at };
      // Show the next one: each step left in turn, then round to the first.
      one.next = [];
      for (let i = 0; i < 4; i++) {
        await page.locator('#steps-check [data-act="next-unchecked"]').click({ timeout: T });
        one.next.push(await page.evaluate(() => {
          const row = document.querySelector("#step-list .step-row.selected");
          return { id: row && row.dataset.stepId, shown: !!row && row.checkVisibility(), check: !!document.getElementById("btn-step-check") };
        }));
      }
      await page.locator('#steps-check [data-act="check-all"]').click({ timeout: T });
      await waitLine("");
      probe = await probeOf(R1);
    } catch (e) { err = errText(e); }
    const disk = await waitDisk(ANNO, (a) => a.pattern_run && a.pattern_run.confirmed_at);
    const r1 = stepsOf(disk, R1).filter((s) => s.state !== "hidden");
    const states = r1.map((s) => s.state).sort().join(",");
    const g = await group(R1);
    record("C28: Mark as checked beside a step's name checks it in every transaction: the line counts one less, its chip and the button go, the record stays open; Show the next one selects the three left in turn, then the first again",
      !err && one.before === "4 steps not checked" && one.label === "Mark as checked" && one.gone && one.chip === "" && one.left === 3 && one.record === null &&
        one.next.every((x) => x.shown && x.check) && new Set(one.next.map((x) => x.id)).size === 3 && one.next[3].id === one.next[0].id,
      JSON.stringify({ err, one }));
    const ok = !err && states === "confirmed,confirmed,confirmed,confirmed,edited,edited" &&
      probe === PROBE && !g.fixes && g.rows.length === 6 && g.rows.every((r) => r.chip === "") &&
      typeof disk.pattern_run.confirmed_at === "string" && !isNaN(Date.parse(disk.pattern_run.confirmed_at)) &&
      JSON.stringify(disk.pattern_run.draft_fixes) === JSON.stringify({ merge: 1, split: 0, add: 0, drop: 0 }) &&
      !(await group(R2)).rows.some((r) => r.state === "confirmed");
    record("C28: Mark all as checked checks the rest, takes the line and every chip away, and run 1's right-click menu holds the probe line \"" + PROBE + "\"",
      ok, JSON.stringify({ err, states, chips: g.rows.map((r) => r.chip), probe, pattern_run: disk.pattern_run }));
    if (!ok) await shot(page, "fail-runs-confirm.png");

    let clip = null;
    try {
      await page.locator(groupSel(R1) + " > .run-row").click({ button: "right", timeout: T });
      await page.locator('#run-ctx-menu [data-act="copy-probe"]').click({ timeout: T });
      await wait(300);
      clip = await app.evaluate(({ clipboard }) => clipboard.readText());
    } catch (e) { clip = "error: " + errText(e); }
    record("C3: the menu's probe line, clicked, puts the line on the clipboard", clip === PROBE, JSON.stringify(clip));
    await shot(page, "runs-smoke-confirmed.png");
  }

  // ---- 7b. L12b item 3: the differences review against the pattern run ------
  // The demo's own variants: run 2 visits Notepad (renamed in check 2) between
  // its two carried merges, run 3 never sends the confirmation, run 4 matches.
  // Lane FX1: run 2 does the merged step twice, so it reads Repeated in Steps
  // as in the PDD's 4.1, and the head counts it.
  {
    const WANT = {
      [R2]: ["Extra step: " + NAME_NOTEPAD + " (after " + MERGED + ").", "Repeated: " + MERGED + ", 2 times."],
      [R3]: ["Skipped: Outlook - Order confirmation: Send (step 7)."],
      [R4]: [],
    };
    let err = null;
    const seen = {}, acts = {};
    try {
      for (const r of [R2, R3, R4]) {
        await openRun(r);
        const g = await group(r);
        seen[r] = g.diffs;
        acts[r] = g.acts;
      }
    } catch (e) { err = errText(e); }
    const st = await runsState();
    const metas = RUNS.map((r) => metaDiffs((st.find((g) => g.caseId === r) || {}).meta));
    const ok = !err && [R2, R3, R4].every((r) => JSON.stringify(seen[r]) === JSON.stringify(WANT[r].slice().sort())) &&
      metas.join() === ",2 differences,1 difference,no differences";
    record("L12b item 3 (2.0.1: on the rows): each other transaction marks its differences from transaction 1 on its rows (2: an extra step and a repeated one, 3: a greyed skipped step, 4: none), each mark titled with the PDD's line, and its head counts them",
      ok, JSON.stringify({ err, seen: [R2, R3, R4].map((r) => seen[r]), metas }));
    if (!ok) await shot(page, "fail-runs-differences.png");
    // AD-28: opening another run is its
    // review, kept in annotations.opened_runs (the Overview's Other runs).
    const opened = await waitDisk(ANNO, (a) => [R2, R3, R4].every((r) => (a.opened_runs || []).includes(r)));
    const okNoConfirm = !err && [R2, R3, R4].every((r) => Array.isArray(acts[r]) && acts[r].length === 0) &&
      [R2, R3, R4].every((r) => (opened.opened_runs || []).includes(r)) && !(opened.opened_runs || []).includes(R1);
    record("AD-28: transactions 2 to 4 have nothing to confirm; opening each is recorded in annotations.opened_runs, never the first one",
      okNoConfirm, JSON.stringify({ acts: [R2, R3, R4].map((r) => acts[r]), opened: opened && opened.opened_runs }));
    await openRun(R2);
    await shot(page, "runs-smoke-differences.png");
  }

  // ---- 7c. Mark as not checked, the inverse of Mark as checked (C28) -------------
  {
    let err = null, disk = null, back = null, probeGone = null, probeBack = null, line = null, lineBack = null, chips = null, editedOffers = null;
    const itemsOf = async (id) => {
      await rowById(id).click({ button: "right", timeout: T });
      await page.waitForSelector("#step-ctx-menu", { timeout: T });
      return page.$$eval("#step-ctx-menu > div", (els) => els.map((d) => (d.textContent || "").trim()).filter(Boolean));
    };
    try {
      await openRun(R1);
      editedOffers = (await itemsOf(searchIds[R1])).filter((x) => /checked/.test(x));
      await page.keyboard.press("Escape");
      const id = await rowByName(R1, "Salesforce - Order: Save order").getAttribute("data-step-id", { timeout: T });
      await itemsOf(id);
      await page.locator("#step-ctx-menu div", { hasText: /^Mark as not checked$/ }).click({ timeout: T });
      disk = await waitDisk(ANNO, (a) => a.pattern_run && a.pattern_run.confirmed_at === null);
      await waitLine("1 step not checked");
      line = await checkLine();
      chips = (await group(R1)).rows.filter((r) => r.chip).map((r) => r.name + ":" + r.chip);
      probeGone = await probeOf(R1);
      await page.keyboard.press("Control+z");
      back = await waitDisk(ANNO, (a) => a.pattern_run && typeof a.pattern_run.confirmed_at === "string");
      await waitLine("");
      lineBack = await checkLine();
      probeBack = await probeOf(R1);
    } catch (e) { err = errText(e); }
    const states = (a) => stepsOf(a || { steps: [] }, R1).filter((s) => s.state !== "hidden").map((s) => s.state).sort().join(",");
    const ok = !err && states(disk) === "auto_suggested,confirmed,confirmed,confirmed,edited,edited" &&
      JSON.stringify(disk.pattern_run.draft_fixes) === JSON.stringify({ merge: 1, split: 0, add: 0, drop: 0 }) &&
      line === "1 step not checked" && JSON.stringify(chips) === JSON.stringify(["Salesforce - Order: Save order:Not checked"]) &&
      editedOffers.length === 0 && probeGone === "" &&
      states(back) === "confirmed,confirmed,confirmed,confirmed,edited,edited" && lineBack === "" && probeBack === PROBE;
    record("C28: Mark as not checked (the step menu; not on a step the analyst changed) takes the mark back: the line and its chip return, confirmed_at clears, the count is kept; Ctrl+Z marks it again",
      ok, JSON.stringify({ err, unmarked: states(disk), line, chips, editedOffers, probeGone, back: states(back), lineBack, probeBack }));
    if (!ok) await shot(page, "fail-runs-reopen.png");
  }

  // ---- 8. a rename in run 2 after checking: every time of the step has it --
  let excelIds = {};
  {
    let err = null;
    try {
      await openRun(R2);
      const row = rowById(await rowByName(R2, "Excel - Order Tracking.xlsx: Save workbook").getAttribute("data-step-id", { timeout: T }));
      await row.locator(".step-name").dblclick({ timeout: T });
      await row.locator(".step-name-edit").fill(NAME_EXCEL, { timeout: T });
      await row.locator(".step-name-edit").press("Enter");
    } catch (e) { err = errText(e); }
    const disk = await waitDisk(ANNO, (a) => [R3, R4].every((r) => stepsOf(a, r).some((s) => s.draft_key === KEY_EXCEL && s.name === NAME_EXCEL)));
    const per = RUNS.map((r) => stepsOf(disk, r).find((s) => s.draft_key === KEY_EXCEL) || {});
    excelIds = Object.fromEntries(RUNS.map((r, i) => [r, per[i].step_id]));
    const ok = !err && per[0].state === "confirmed" && per[0].name === NAME_EXCEL &&
      per[1].state === "edited" && per[1].name === NAME_EXCEL &&
      [per[2], per[3]].every((s) => s.state === "auto_suggested" && s.name === NAME_EXCEL && s.name_source === "remembered");
    record("C28: a rename in run 2 names the step in every transaction, the checked one of run 1 too (it stays checked)",
      ok, JSON.stringify({ err, per: per.map((s) => [s.state, s.name]) }));
  }

  // ---- 8b. L12b item 5: a drafted step is hidden, never deleted --------------
  // Run 4 (not the pattern, so no Hide in all runs offer): the step editor has
  // no Delete for a draft, its one take-out button reads Hide step; ticking two
  // drafts turns the toolbar's bulk button into Hide selected, which hides them.
  let hiddenIds = [];
  {
    let err = null, noDelete = null, bulkLabel = null, disk = null;
    try {
      await openRun(R4);
      const outlookRow = rowByName(R4, "Outlook - Order confirmation: Send");
      const oid = await outlookRow.getAttribute("data-step-id", { timeout: T });
      await outlookRow.click({ timeout: T });
      await page.waitForSelector("#btn-step-jump", { timeout: T });
      noDelete = await page.evaluate(() => { const b = document.getElementById("btn-step-delete"); return !b || b.hidden; });
      await page.locator("#btn-step-hide", { hasText: /^Hide step$/ }).click({ timeout: T });
      await waitRows(R4, 5);
      const openId = await rowByName(R4, "Salesforce - Account lookup: Open customer record").getAttribute("data-step-id", { timeout: T });
      const saveId = await rowByName(R4, "Salesforce - Order: Save order").getAttribute("data-step-id", { timeout: T });
      await rowById(openId).locator(".multi-check").click({ timeout: T });
      await rowById(saveId).locator(".multi-check").click({ timeout: T });
      bulkLabel = ((await page.locator("#btn-delete-selected-steps").textContent({ timeout: T })) || "").trim();
      await page.locator("#btn-delete-selected-steps").click({ timeout: T });
      await page.locator(".modal-confirm .modal-ok").click({ timeout: T });
      await waitRows(R4, 3);
      hiddenIds = [oid, openId, saveId];
      disk = await waitDisk(ANNO, (a) => hiddenIds.every((id) => (a.steps.find((s) => s.step_id === id) || {}).state === "hidden"));
    } catch (e) { err = errText(e); }
    const r4 = stepsOf(disk || { steps: [] }, R4);
    const ok = !err && noDelete && bulkLabel === "Hide selected" && r4.length === 6 &&
      hiddenIds.every((id) => { const s = r4.find((x) => x.step_id === id); return !!s && s.state === "hidden" && s._prev_state === "auto_suggested"; });
    record("L12b item 5: a drafted step has no Delete; Hide step and the bulk Hide selected hide drafts instead of deleting them (run 4 keeps its 6 steps, 3 hidden)",
      ok, JSON.stringify({ err, noDelete, bulkLabel, r4: r4.map((s) => s.state) }));
    if (!ok) await shot(page, "fail-runs-hide-not-delete.png");
  }

  // ---- 9. Re-analyze (Help, Troubleshooting): the confirm dialog answered, the run awaited
  {
    const before = readJson(STATS).meta.normalization_run_at;
    let err = null, dialogGone = false;
    try {
      await page.locator("#btn-help").click({ timeout: T });
      await page.locator('.help-nav-item[data-section="trouble"]').click({ timeout: T });
      await page.locator("#btn-help-reanalyze").click({ timeout: T });
      await page.waitForSelector(".modal-confirm", { state: "visible", timeout: T });
      await page.locator(".modal-confirm .modal-ok").click({ timeout: T });
      await page.waitForSelector(".modal-confirm", { state: "detached", timeout: T });
      dialogGone = true;
      await page.waitForFunction(() => /Steps and map updated/.test((document.getElementById("toast") || {}).textContent || ""),
        null, { timeout: 180000 });
    } catch (e) { err = errText(e); }
    const after = await waitDisk(STATS, (s) => s.meta && s.meta.normalization_run_at !== before, 5000);
    const ran = !!(after && after.meta && after.meta.normalization_run_at !== before);
    record("Re-analyze (Help, Troubleshooting): its confirm dialog is answered and closes, and the recording is really analyzed again (stats.json rewritten)",
      !err && dialogGone && ran, JSON.stringify({ err, dialogGone, before, after: after && after.meta && after.meta.normalization_run_at }));
    if (!ran) await shot(page, "fail-runs-analyze.png");

    const disk = readJson(ANNO);
    const r1 = stepsOf(disk, R1).filter((s) => s.state !== "hidden");
    const names1 = r1.map((s) => s.state + ":" + s.name);
    const want1 = [
      "edited:" + NAME_SEARCH,
      "confirmed:Salesforce - Account lookup: Open customer record",
      "confirmed:Salesforce - Order: Save order",
      "edited:va01: Check document + va01: Create sales order",
      "confirmed:" + NAME_EXCEL,
      "confirmed:Outlook - Order confirmation: Send",
    ];
    await waitLine("").catch(() => {});
    const line1 = await checkLine();
    const g1 = await group(R1);
    const probe1 = await probeOf(R1).catch((e) => "error: " + errText(e));
    const ok1 = JSON.stringify(names1) === JSON.stringify(want1) && g1 && line1 === "" && probe1 === PROBE &&
      disk.pattern_run && disk.pattern_run.confirmed_at;
    record("after Re-analyze: run 1's checked and edited steps survived with their names; no step is left to check, with the same probe line",
      ok1, JSON.stringify({ names1, line1, probe: probe1 }));

    const re = (r, key) => stepsOf(disk, r).find((s) => s.draft_key === key) || {};
    const redrafted = [re(R2, KEY_SEARCH), re(R3, KEY_SEARCH), re(R4, KEY_SEARCH), re(R3, KEY_EXCEL), re(R4, KEY_EXCEL)];
    const summary = ((readJson(STATS).meta || {}).draft_summary || {}).name_source || {};
    const ok2 = redrafted.every((s) => s.state === "auto_suggested" && s.name_source === "remembered") &&
      redrafted.slice(0, 3).every((s) => s.name === NAME_SEARCH) && redrafted.slice(3).every((s) => s.name === NAME_EXCEL) &&
      summary.remembered >= 5;
    record("after Re-analyze: re-drafted steps in runs 2 to 4 carry the names given in the project with name_source remembered (the project's own names; no --names)",
      ok2, JSON.stringify({ redrafted: redrafted.map((s) => [s.state, s.name, s.name_source]), draft_summary_name_source: summary }));

    const np = re(R2, KEY_NOTEPAD);
    record("after Re-analyze: the rename made in a row of transaction 2 survived (edited, its name)",
      np.state === "edited" && np.name === NAME_NOTEPAD, JSON.stringify([np.state, np.name]));
    if (!(ok1 && ok2)) await shot(page, "fail-runs-after-analyze.png");

    // L12b item 5: the hidden drafts survived, and Analyze drafted none of them
    // again next to them (a deleted draft would be back).
    const r4 = stepsOf(disk, R4);
    const sameKey = (k) => r4.filter((s) => s.draft_key === k).map((s) => s.state);
    const okHidden = hiddenIds.length === 3 && hiddenIds.every((id) => (r4.find((s) => s.step_id === id) || {}).state === "hidden") &&
      [KEY_OUTLOOK, KEY_OPEN, KEY_SAVE_ORDER].every((k) => JSON.stringify(sameKey(k)) === '["hidden"]');
    record("after Re-analyze (L12b item 5): the 3 hidden drafts of run 4 are still hidden and none of them was drafted again",
      okHidden, JSON.stringify({ outlook: sameKey(KEY_OUTLOOK), open: sameKey(KEY_OPEN), saveOrder: sameKey(KEY_SAVE_ORDER) }));

    // The carried merges (edited) survived too, and their drafts were not drafted again.
    const carriedAfter = RUNS.map((r) => stepsOf(disk, r).filter(isCarried).length).join();
    const redraftedPair = disk.steps.filter((s) => s.draft_key === KEY_CHECK || s.draft_key === KEY_CREATE).length;
    record("after Re-analyze (L12b item 2): the carried merges of runs 2 to 4 survived and their drafts were not drafted again",
      carriedAfter === "1,2,1,1" && redraftedPair === 0, JSON.stringify({ carriedAfter, redraftedPair }));
  }

  // ---- 10. item 8: marker at the clicked moment; the one clock in the Markers list --
  {
    let err = null, info = null, edit = null;
    const LABEL = "E2E clicked moment";
    try {
      await page.locator('.view-mode-btn[data-level="flow"]').click({ timeout: T });
      await page.waitForSelector("#timeline .tl-activity", { state: "visible", timeout: T });
      // The longest activity band (the i-th band is the i-th activity event),
      // at a point well inside it where the band itself is on top (an idle
      // band drawn over it would route the click to the background menu).
      info = await page.evaluate(() => {
        const evs = require("./state.js").getSession().events.filter((e) => e.type === "activity");
        const bands = [...document.querySelectorAll("#timeline .tl-activity")];
        let best = -1;
        evs.forEach((e, i) => { if (best < 0 || (e.data.duration_ms || 0) > (evs[best].data.duration_ms || 0)) best = i; });
        const b = bands[best];
        b.scrollIntoView({ block: "center", inline: "center" });
        const r = b.getBoundingClientRect();
        const y = r.top + r.height / 2;
        const frac = [0.75, 0.7, 0.8, 0.65, 0.85].find((f) => {
          const hit = document.elementFromPoint(r.left + f * r.width, y);
          return hit && hit.closest(".tl-activity") === b;
        });
        const x = r.left + (frac || 0.75) * r.width;
        // 2.0.3: a transaction starts at a step's start or at the playhead
        // within 8 px of the click (they snap): the moment a person sees
        // there, read off the screen.
        const steps = require("./state.js").getSession().annotations.steps || [];
        let near = null;
        for (const el of document.querySelectorAll("#timeline .tl-step-band[data-step-id]")) {
          const d = Math.abs(el.getBoundingClientRect().left - x);
          const s = steps.find((st) => st.step_id === el.dataset.stepId);
          if (d <= 8 && s && (!near || d < near.d)) near = { d, at: s.time_range.start };
        }
        const ph = document.getElementById("tl-playhead");
        if (ph && ph.style.display !== "none") {
          const d = Math.abs(ph.getBoundingClientRect().left - x);
          const sp = require("./views/flow-view-video.js").timelineSpan();
          if (d <= 8 && (!near || d < near.d)) near = { d, at: new Date(sp.startMs + (parseFloat(ph.style.left) / 100) * (sp.endMs - sp.startMs)).toISOString() };
        }
        return { i: best, bands: bands.length, events: evs.length, t0: evs[best].timestamp, dur: evs[best].data.duration_ms,
          frac: frac || null, x, y, w: r.width, snapTo: near ? near.at : null };
      });
      if (!info.frac) throw new Error("no point inside the band where the band is on top");
      await page.mouse.click(info.x, info.y, { button: "right" });
      await page.locator("#tl-ctx-menu div", { hasText: "Start a transaction here" }).click({ timeout: T });
      await page.locator(".modal-prompt .modal-input").fill(LABEL, { timeout: T });
      await page.locator(".modal-prompt .modal-ok").click({ timeout: T });
      const a = await waitDisk(ANNO, (x) => (x.marker_edits || []).some((e) => e && e.op === "insert" && e.label === LABEL));
      edit = (a.marker_edits || []).find((e) => e && e.op === "insert" && e.label === LABEL) || null;
    } catch (e) { err = errText(e); }
    const expected = info && info.snapTo ? Date.parse(info.snapTo) : info && info.frac ? Date.parse(info.t0) + info.frac * info.dur : NaN;
    const at = edit ? Date.parse(edit.timestamp) : NaN;
    const ok = !err && info && info.bands === info.events && info.dur >= 8000 &&
      Math.abs(at - expected) <= 1500 && at - Date.parse(info.t0) >= 3000;
    record("item 8: Start a transaction here, from an activity band's menu, lands its Start marker at the clicked moment (well inside the band), or at a step's start or the playhead within 8 px of it (2.0.3), not at the band start",
      ok, JSON.stringify({ err, band: info && { t0: info.t0, dur: info.dur, frac: info.frac, w: Math.round(info.w || 0) }, snapTo: info && info.snapTo, inserted: edit && edit.timestamp,
        expected: isFinite(expected) ? new Date(expected).toISOString() : null }));
    if (!ok) await shot(page, "fail-runs-marker-at-click.png");

    // Lane PANE: the Markers tab is gone; each transaction's header in the
    // pane's Steps tab (which the insert opened) shows when it starts, on the
    // clock the timeline axis shows.
    let rows = null;
    try {
      await page.waitForSelector('#tp-steps .tp-tx-head input[data-side="start"]', { timeout: T });
      rows = await page.evaluate(() => {
        const s = require("./state.js").getSession();
        const view = require("./marker-edits.js").sessionMarkerView(s);
        const runs = require("./runs-model.js").buildRuns(s.stats, s.annotations.steps).runs;
        const TE = require("./time-edits.js");
        return [...document.querySelectorAll("#tp-steps .tp-tx-head[data-case-id]")].map((h) => {
          const run = runs.find((r) => r.caseId === h.dataset.caseId);
          const sides = run ? TE.runSides(run, view) : {};
          return { ts: sides.start ? sides.start.timestamp : null,
            shown: ((h.querySelector('input[data-side="start"]') || {}).value || "").trim(), tab: document.getElementById("tp-tab-steps").getAttribute("aria-selected") };
        });
      });
    } catch (e) { rows = [{ err: errText(e) }]; }
    // V2 item 6: the one clock, the time since the recording started (m:ss).
    const origin = Date.parse(readJson(path.join(SESSION, "manifest.json")).started_at);
    const since = (iso) => { const t = Math.floor((Date.parse(iso) - origin) / 1000); return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0"); };
    const bad = (rows || []).filter((r) => r.err || !r.ts || !(r.shown === since(r.ts) || r.shown.startsWith(since(r.ts) + ".")) || r.tab !== "true");
    const ok2 = rows && rows.length >= 4 && bad.length === 0;
    record("item 8 + V2 item 6, lane PANE: the transactions' headers in the pane's Steps tab (opened by the insert) show when each starts as the time since the recording started (the timeline's clock), never a time of day",
      ok2, "rows=" + (rows || []).length + " mismatched=" + JSON.stringify(bad.slice(0, 3)));
  }

  // ---- 11. L12b item 3: a second session of the same process ---------------
  // A second temp copy of the demo, analyzed afresh (all drafts, no pattern run
  // confirmed) and SEEDED in run 4 with a step added by hand where the
  // "Save order" draft was (removed): an extra step and a skipped step the demo
  // does not have. Opened in the same viewer, its transactions are compared
  // with its own reference transaction, never with another project: saved
  // processes (contract C5) left the app on 2026-09-24 (a process is recorded
  // once), and nothing names one. Opening it changes no file.
  {
    let err = null, S2 = null, before = null, st = null, seen = {}, shown = null;
    try {
      S2 = freshSession();
      if (!S2) throw new Error("the second copy could not be analyzed");
      _temps.push(S2);
      const A2 = path.join(S2, "annotations.json");
      const runs2 = runIds(path.join(S2, "stats.json"));
      if (runs2.join() !== RUNS.join()) throw new Error("the second copy's runs differ: " + runs2.join());
      const anno2 = readJson(A2);
      const gone = anno2.steps.find((s) => s.case_id === R4 && s.draft_key === KEY_SAVE_ORDER);
      anno2.steps = anno2.steps.filter((s) => s !== gone);
      anno2.steps.push({ step_id: "e2e-added-call", session_id: gone.session_id, case_id: R4, name: "Call the customer",
        description: "", time_range: gone.time_range, evidence: { interaction_event_ids: [], screenshot_refs: [], video_timecode_range: null, manual_notes: "" },
        state: "manually_authored", canonical_step_id: null, flags: { waste: false }, phase_id: null });
      fs.writeFileSync(A2, JSON.stringify(anno2, null, 2));
      before = fs.readFileSync(A2, "utf-8");
      await page.evaluate((f) => require("./views/flow-view.js").loadSessionIntoView(f), S2);
      await page.locator('.view-mode-btn[data-level="steps"]').click({ timeout: T });
      await page.waitForFunction((n) => document.querySelectorAll("#step-list .run-group").length === n, RUNS.length, { timeout: T });
      for (const r of [R2, R3, R4]) { await openRun(r); seen[r] = (await group(r)).diffs; }
      st = await runsState();
      shown = await page.evaluate(() => ({
        text: (document.getElementById("step-list").textContent || "").includes("saved process"),
        acts: document.querySelectorAll('[data-act="save-process"], [data-act="stop-comparing"], [data-act="forget-process"]').length,
      }));
    } catch (e) { err = errText(e); }
    const metas = (x) => RUNS.map((r) => metaDiffs(((x || []).find((g) => g.caseId === r) || {}).meta));
    const WANT = {
      [R2]: ["Extra step: Notepad - Internal mappings.txt (after va01: Create sales order).",
        "Repeated: va01: Check document, 2 times.", "Repeated: va01: Create sales order, 2 times."],
      [R3]: ["Skipped: Outlook - Order confirmation: Send (step 9)."],
      [R4]: ["Extra step: Call the customer (after Salesforce - Account lookup: Open customer record).",
        "Skipped: Salesforce - Order: Save order (step 4)."],
    };
    const ok = !err && [R2, R3, R4].every((r) => JSON.stringify(seen[r]) === JSON.stringify(WANT[r].slice().sort())) &&
      metas(st).join() === ",3 differences,1 difference,2 differences" &&
      shown && !shown.text && shown.acts === 0 &&
      fs.readFileSync(path.join(S2, "annotations.json"), "utf-8") === before;
    record("L12b item 3 (C5 removed): a second copy of the demo (seeded with an extra and a skipped step) compares its transactions with its own first transaction, names no saved process and offers no act for one; opening it changes no file",
      ok, JSON.stringify({ err, seen: [R2, R3, R4].map((r) => seen[r]), metas: metas(st), shown }));
    if (!ok) await shot(page, "fail-runs-second-session.png");
  }

  // ---- 12. the divider between the transactions and the selected step -------
  // Side by side (a window wider than 1100 px): a mouse drag moves the
  // boundary, is remembered and leaves the focus where it was; a double-click
  // gives the usual widths back; with the focus, End, Left, Home and Enter
  // (which does not rename the selected step); the step panel opening squeezes
  // the panes, never below their minimums. Stacked (1100 px or less): no
  // divider, and a share does not apply. A run checks what its window allows
  // (the launch line says the size it really ran at).
  {
    const geo = () => page.evaluate(() => {
      const split = document.querySelector("#session-layout-steps .editor-split");
      const h = document.getElementById("steps-splitter");
      const cs = getComputedStyle(split);
      const w = (el) => (el ? Math.round(el.getBoundingClientRect().width * 10) / 10 : null);
      return {
        win: window.innerWidth, total: split.clientWidth,
        list: w(document.getElementById("steps-list-pane")), detail: w(split.querySelector(".editor-detail-pane")),
        shown: !!h && h.getClientRects().length > 0,
        minList: parseFloat(cs.getPropertyValue("--split-min-list")), minDetail: parseFloat(cs.getPropertyValue("--split-min-detail")),
        aria: h && { now: Number(h.getAttribute("aria-valuenow")), min: Number(h.getAttribute("aria-valuemin")), max: Number(h.getAttribute("aria-valuemax")) },
        stored: localStorage.getItem("pdt.stepsSplit"),
        panel: !document.getElementById("step-panel").hidden,
        focus: document.activeElement ? document.activeElement.id || document.activeElement.tagName : null,
        renaming: !!document.querySelector(".step-name-edit"),
      };
    });
    const near = (a, b, tol) => typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= (tol == null ? 2 : tol);
    const pct = (g) => Math.round((g.list / g.total) * 100);
    let err = null, g0 = null;
    try {
      await page.locator('.view-mode-btn[data-level="steps"]').click({ timeout: T });
      await page.waitForSelector("#step-list .run-group.open .step-row", { timeout: T });
      // A selected step (so Enter would rename it), with the step panel closed:
      // the panes get the whole width.
      await page.locator("#step-list .run-group.open .step-row").first().click({ timeout: T });
      await page.waitForSelector("#step-name", { timeout: T });
      await page.evaluate(() => require("./views/step-panel.js").close());
      await page.waitForFunction(() => document.getElementById("step-panel").hidden, null, { timeout: T });
      // Two frames: the layout and the divider's values follow the panel.
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      g0 = await geo();
    } catch (e) { err = errText(e); }
    const at = (g) => g && { total: g.total, list: g.list, detail: g.detail, aria: g.aria, stored: g.stored, panel: g.panel, focus: g.focus };
    if (!g0) {
      record("Steps divider: the Steps level shows a selected step with the step panel closed", false, err);
    } else if (g0.win > 1100) {
      // A mouse drag and a double-click.
      let dragged = null, reset = null, errDrag = null;
      try {
        if (!g0.shown || g0.stored !== null) throw new Error("the divider is not at the usual widths: " + JSON.stringify(at(g0)));
        // The middle of the divider's part in view (the level may scroll).
        const box = await page.locator("#steps-splitter").boundingBox();
        const inView = Math.min(box.height, (await page.evaluate(() => window.innerHeight)) - box.y);
        const x = box.x + box.width / 2, y = box.y + inView / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 150, y, { steps: 5 });
        await page.mouse.up();
        dragged = await geo();
        await page.mouse.dblclick(x + 150, y);
        await page.waitForFunction(() => localStorage.getItem("pdt.stepsSplit") === null, null, { timeout: T });
        reset = await geo();
      } catch (e) { errDrag = errText(e); }
      const okDrag = !errDrag && !!dragged && near(dragged.list - g0.list, 150) && near(g0.detail - dragged.detail, 150) &&
        near(Number(dragged.stored), dragged.list / dragged.total, 0.002) && near(dragged.aria.now, pct(dragged), 1) &&
        dragged.focus !== "steps-splitter" &&
        !!reset && near(reset.list, g0.list, 1) && near(reset.detail, g0.detail, 1) && reset.aria.now === g0.aria.now;
      record("Steps divider (a " + g0.win + " px window): dragging it 150 px right widens the transactions by 150 px and narrows the selected step as much, remembered on this computer (pdt.stepsSplit), the focus left where it was; a double-click gives the usual widths back",
        okDrag, JSON.stringify({ err: errDrag, before: at(g0), dragged: at(dragged), reset: at(reset) }));
      if (!okDrag) await shot(page, "fail-runs-divider-drag.png");

      // The keys, with the focus on the divider.
      let k = null, errKeys = null;
      try {
        const step = await page.evaluate(() => require("./pane-splitter.js").KEY_STEP_PX);
        k = { step };
        await page.focus("#steps-splitter");
        await page.keyboard.press("End"); k.end = await geo();
        await page.keyboard.press("ArrowLeft"); k.left = await geo();
        await page.keyboard.press("Home"); k.home = await geo();
        await page.keyboard.press("Enter"); k.enter = await geo();
      } catch (e) { errKeys = errText(e); }
      const okKeys = !errKeys && !!k && !!k.enter &&
        near(k.end.detail, g0.minDetail, 1) && k.end.aria.now === k.end.aria.max &&
        near(k.left.list, k.end.list - k.step, 1) &&
        // 2.0.1: the step pane lists its recorded actions, so at its
        // minimum width its text wraps taller and the level may scroll: the
        // share is kept, so the list ends within a scrollbar of its minimum.
        near(k.home.list, g0.minList, 1 + Math.abs(k.home.total - k.end.total)) && k.home.aria.now === k.home.aria.min &&
        near(k.enter.list, g0.list, 1) && k.enter.stored === null && k.enter.focus === "steps-splitter" && !k.enter.renaming;
      record("Steps divider, keys: End gives the selected step its minimum (" + g0.minDetail + " px), Left moves the edge back a small step, Home gives the transactions their minimum (" + g0.minList + " px), each end read by aria-valuenow; Enter gives the usual widths back and does not rename the selected step",
        okKeys, JSON.stringify({ err: errKeys, step: k && k.step, end: k && at(k.end), left: k && at(k.left), home: k && at(k.home),
          enter: k && k.enter && Object.assign(at(k.enter), { renaming: k.enter.renaming }) }));
      if (!okKeys) await shot(page, "fail-runs-divider-keys.png");

      // The step panel opening beside a divider at its right end (another row
      // selected: the panel follows the selection). Plan D2: below 1440 px
      // the selection opens no panel, and the panes keep the whole width.
      let wide = null, squeezed = null, errPanel = null;
      const stands = await page.evaluate(() => require("./views/step-panel.js").standsBeside(window.innerWidth));
      const divider = (g) => g.total - g.list - g.detail;
      try {
        await page.focus("#steps-splitter");
        await page.keyboard.press("End");
        wide = await geo();
        await page.locator("#step-list .run-group.open .step-row:not(.selected)").first().click({ timeout: T });
        if (stands) await page.waitForFunction(() => !document.getElementById("step-panel").hidden, null, { timeout: T });
        else await wait(600);
        // Two frames: the layout and the divider's values follow the panel.
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        squeezed = await geo();
        await page.focus("#steps-splitter");
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => localStorage.getItem("pdt.stepsSplit") === null, null, { timeout: T });
      } catch (e) { errPanel = errText(e); }
      const okPanel = !errPanel && !!squeezed && (stands
        ? squeezed.panel && squeezed.total < wide.total &&
          near(squeezed.detail, g0.minDetail, 1) && squeezed.list >= g0.minList - 1 &&
          near(divider(squeezed), divider(g0), 1) && squeezed.aria.now === squeezed.aria.max
        // No third column: the panes keep the level's width (a scrollbar of
        // the level, there or gone with the row's shorter step, aside).
        : !squeezed.panel && Math.abs(squeezed.total - wide.total) <= 20 && near(squeezed.detail, wide.detail, 1) &&
          near(squeezed.list + squeezed.detail, wide.list + wide.detail, 1 + Math.abs(squeezed.total - wide.total)));
      record(stands
        ? "Steps divider: the step panel opening beside it squeezes the panes, never below their minimums (the selected step keeps " + g0.minDetail + " px)"
        : "Steps divider, plan D2 (a " + g0.win + " px window, under 1440 px): another row selected opens no step panel, and the panes keep the whole width",
      okPanel, JSON.stringify({ err: errPanel, stands, wide: at(wide), squeezed: at(squeezed) }));
      if (!okPanel) await shot(page, "fail-runs-divider-panel.png");
    } else {
      // Stacked: each pane takes the whole width; a share set on the split
      // (what a remembered one does) changes nothing.
      let g1 = null, errStacked = null;
      try {
        await page.evaluate(() => document.querySelector("#session-layout-steps .editor-split").style.setProperty("--split-share", "0.8"));
        g1 = await geo();
        await page.evaluate(() => document.querySelector("#session-layout-steps .editor-split").style.removeProperty("--split-share"));
      } catch (e) { errStacked = errText(e); }
      const full = (g) => !!g && near(g.list, g.total, 1) && near(g.detail, g.total, 1);
      const ok = !errStacked && !g0.shown && full(g0) && !!g1 && !g1.shown && full(g1);
      record("Steps divider (a " + g0.win + " px window, the panes stacked): no divider, each pane as wide as the level, and a remembered share does not apply",
        ok, JSON.stringify({ err: errStacked, stacked: at(g0), shown: g0.shown, withShare: at(g1) }));
      if (!ok) await shot(page, "fail-runs-divider-stacked.png");
      // Lane FX3 (validation pass 3, F24): stacked, the two panes share the
      // window's height, so the pane of the step a click selects is on
      // screen (its name at least) beside the row clicked, the level not
      // scrolled; at 1024 px it once sat below the fold.
      let fold = null, errFold = null;
      try {
        await page.locator("#step-list .run-group.open .step-row").nth(1).click({ timeout: T });
        await page.waitForSelector("#step-name", { timeout: T });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        fold = await page.evaluate(() => {
          const H = window.innerHeight;
          const box = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; };
          return { H, name: box(document.getElementById("step-name")), row: box(document.querySelector("#step-list .step-row.selected")),
            scrolled: document.getElementById("view-session").scrollTop };
        });
      } catch (e) { errFold = errText(e); }
      const okFold = !errFold && !!fold && fold.name[0] >= 0 && fold.name[1] <= fold.H && fold.row[0] >= 0 && fold.row[1] <= fold.H && fold.scrolled === 0;
      record("lane FX3: stacked (a " + g0.win + " px window), the selected step's pane is on screen beside the row clicked, the level not scrolled",
        okFold, JSON.stringify({ err: errFold, fold }));
      if (!okFold) await shot(page, "fail-runs-stacked-fold.png");
    }
  }

  // ---- 13. Lane PANE: the Timeline's pane in a recording ----------------------
  // The second copy (four transactions, all drafts): the pane's Steps tab
  // groups the steps under each transaction's header (the reference first,
  // with Reference, its times typed as Steps types them, Rename and Delete
  // transaction, each with its tooltip) and offers Confirm transaction; a
  // drafted step opened from its band says in which other transactions it
  // happens, Go there opens it there; Rename makes the name a field (Escape
  // leaves it as it was, Enter saves it as a marker change, which applies by
  // itself a moment later, D4); Delete transaction asks first, and Cancel
  // changes nothing.
  {
    let err = null;
    const P = {};
    try {
      const A2 = path.join(await page.evaluate(() => require("./state.js").getSession().sessionFolder), "annotations.json");
      await page.locator('.view-mode-btn[data-level="flow"]').click({ timeout: T });
      await page.locator("#tp-tab-steps").click({ timeout: T });
      if (await page.locator("#tp-steps .tp-back").count()) await page.locator("#tp-steps .tp-back").click({ timeout: T });
      const heads = () => page.evaluate(() => [...document.querySelectorAll("#tp-steps .tp-tx-head[data-case-id]")].map((h) => ({
        caseId: h.dataset.caseId, name: (h.querySelector(".tp-tx-name") || {}).textContent || "",
        ref: !!h.querySelector(".run-pattern-badge"), start: !!h.querySelector('input.time-field[data-side="start"]'),
        end: !!h.querySelector('input.time-field[data-side="end"]'),
        rename: (h.querySelector(".tp-tx-rename") || {}).title || null, del: (h.querySelector(".tp-tx-delete") || {}).title || null,
        rows: h.parentElement.querySelectorAll(".tp-row").length })));
      P.heads = await heads();
      P.tools = await page.evaluate(() => [...document.querySelectorAll("#tp-steps .tp-tools button")].map((b) => b.textContent.trim() + "|" + b.title));
      // A drafted step of the reference transaction, opened from its band.
      const draft = await page.evaluate((r1) => (require("./state.js").getSession().annotations.steps.find((s) => s.case_id === r1 && s.state === "auto_suggested") || {}).step_id, R1);
      await page.evaluate((id) => document.querySelector('#timeline .tl-step-band[data-step-id="' + id + '"]')
        .dispatchEvent(new MouseEvent("click", { bubbles: true })), draft);
      await page.waitForFunction((id) => (document.getElementById("tp-editor") || { dataset: {} }).dataset.stepId === id, draft, { timeout: T });
      P.also = await page.evaluate(() => ({ lead: ((document.querySelector("#tp-editor .tp-also .step-lead") || {}).textContent || ""),
        lines: [...document.querySelectorAll("#tp-editor .tp-also li")].map((li) => li.querySelector("span").textContent),
        go: [...document.querySelectorAll("#tp-editor .tp-go")].map((b) => b.textContent + "|" + b.title + "|" + b.dataset.go),
        under: !!document.querySelector("#tp-editor #step-facts + .tp-also") }));
      const target = P.target = (P.also.go[0] || "").split("|")[2];
      await page.locator("#tp-editor .tp-go").first().click({ timeout: T });
      await page.waitForFunction((id) => (document.getElementById("tp-editor") || { dataset: {} }).dataset.stepId === id, target, { timeout: T });
      P.went = await page.evaluate(() => ({ sel: require("./state.js").getSelectedStepId(),
        caseId: (require("./state.js").getSession().annotations.steps.find((s) => s.step_id === require("./state.js").getSelectedStepId()) || {}).case_id }));
      await page.locator("#tp-steps .tp-back").click({ timeout: T });
      // Rename the second transaction: Escape first, then Enter.
      const r2 = page.locator('#tp-steps .tp-tx-head[data-case-id="' + R2 + '"]');
      await r2.locator(".tp-tx-rename").click({ timeout: T });
      await page.waitForFunction(() => (document.activeElement || {}).className === "tp-tx-input", null, { timeout: T });
      await page.keyboard.type(" changed");
      await page.keyboard.press("Escape");
      await wait(300);
      P.escaped = { field: await page.locator("#tp-steps .tp-tx-input").count(), edits: (readJson(A2).marker_edits || []).length };
      await r2.locator(".tp-tx-rename").click({ timeout: T });
      await page.keyboard.press("Control+a");
      await page.keyboard.type("Order 20000");
      await page.keyboard.press("Enter");
      const edit = await waitDisk(A2, (x) => (x.marker_edits || []).some((e) => e && e.field === "label" && e.value === "Order 20000"));
      P.renamed = { onDisk: !!edit, asked: false, button: await page.evaluate(() => !!document.getElementById("btn-update-steps") ||
        /Apply/.test((document.getElementById("session-pills") || {}).textContent || "")) };
      await page.waitForFunction((r) => /Order 20000/.test((document.querySelector('#tp-steps .tp-tx-head[data-case-id="' + r + '"] .tp-tx-name') || {}).textContent || ""), R2, { timeout: T });
      P.renamed.name = await r2.locator(".tp-tx-name").textContent();
      // D4: the rename applies by itself, with no click and no question.
      P.renamed.ran = await page.waitForSelector("#run-status", { timeout: T }).then(() => true, () => false);
      await page.waitForFunction(() => {
        const s = require("./state.js").getSession(), ME = require("./marker-edits.js");
        return !document.getElementById("run-status") && !require("./views/flow-view.js").analysisBusy() &&
          ME.pendingEditCount(s.annotations.marker_edits, ME.lastAnalysisMs(s)) === 0;
      }, null, { timeout: 120000 });
      P.renamed.asked = !!(await page.$(".modal-confirm"));
      P.renamed.analyzed = await page.evaluate((r) => ((require("./state.js").getSession().stats.case_stats || []).find((c) => c.case_id === r) || {}).label || null, R2);
      P.renamed.after = await page.locator('#tp-steps .tp-tx-head[data-case-id="' + R2 + '"] .tp-tx-name').textContent({ timeout: T });
      // Delete transaction asks first; Cancel changes nothing.
      const n0 = (readJson(A2).marker_edits || []).length;
      await page.locator('#tp-steps .tp-tx-head[data-case-id="' + R4 + '"] .tp-tx-delete').click({ timeout: T });
      await page.waitForSelector(".modal-confirm", { timeout: T });
      P.ask = ((await page.locator(".modal-confirm").textContent()) || "").replace(/\s+/g, " ").trim();
      await page.locator(".modal-confirm .modal-cancel").click({ timeout: T });
      await wait(300);
      P.cancelled = (readJson(A2).marker_edits || []).length === n0;
    } catch (e) { err = errText(e); }
    const H = P.heads || [];
    record("lane PANE item 5: in a recording the pane's Steps tab groups the steps under each transaction's header, the first one first, each with its Starts at and Ends at fields, Rename (\"Changes the name of this transaction.\") and Delete transaction, and Mark all as checked above the list",
      !err && H.length === RUNS.length && H[0].caseId === R1 && H.every((h) => !h.ref) && H.every((h) => h.start && h.end && h.rows > 0) &&
        H.every((h) => h.rename === "Changes the name of this transaction." &&
          h.del === "Deletes this transaction: its stretch is no longer one of its own. Ctrl+Z brings it back.") &&
        P.tools.some((t) => t.startsWith("Mark all as checked|")) && P.tools[0].startsWith("Paste notes...|"),
      JSON.stringify({ err, heads: H, tools: P.tools }));
    record("lane PANE item 3: a drafted step opened from its band says, under its line of facts, Also happens in, a line per other transaction (\"Transaction 2 (...) at m:ss\") with Go there; Go there opens that one in place",
      !err && !!P.also && P.also.lead === "Also happens in" && P.also.under && P.also.lines.length >= 1 &&
        P.also.lines.every((l) => /^Transaction \d+( \(.+\))? at \d+:\d{2}$/.test(l)) &&
        P.also.go.every((g) => g.startsWith("Go there|Opens this step in that transaction.|")) &&
        !!P.went && P.went.sel === P.target && P.went.caseId !== R1,
      JSON.stringify({ err, also: P.also, went: P.went }));
    record("lane PANE item 5, D4: Rename makes the name a field; Escape leaves it as it was (no change saved); Enter saves the new name as a marker change, the header shows it, no Apply button, and a moment later it applies by itself with no question (the analysis has the name); Delete transaction asks first and Cancel changes nothing",
      !err && !!P.escaped && P.escaped.field === 0 && P.renamed && P.renamed.onDisk && P.renamed.button === false &&
        /Order 20000/.test(P.renamed.name || "") && P.renamed.ran && !P.renamed.asked && P.renamed.analyzed === "Order 20000" &&
        /Order 20000/.test(P.renamed.after || "") &&
        /Delete transaction\?/.test(P.ask || "") && !/Apply/.test(P.ask || "") && P.cancelled,
      JSON.stringify({ err, escaped: P.escaped, renamed: P.renamed, ask: P.ask, cancelled: P.cancelled }));
  }

  record("zero PAGE ERRORs", pageErrors.length === 0,
    pageErrors.length ? pageErrors.length + " error(s): " + pageErrors.slice(0, 5).join(" | ") : "");
  if (pageErrors.length) await shot(page, "fail-runs-page-errors.png");

  await viewer.close();
  for (const dir of _temps) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* temp */ }
  }
  const pass = results.filter((r) => r.ok).length;
  const fail = results.length - pass;
  console.log("\n[runs-e2e] " + pass + "/" + results.length + " checks passed, " + fail + " failed");
  if (fail) {
    console.log("[runs-e2e] FAILURES:");
    for (const r of results) if (!r.ok) console.log("   - " + r.name + ": " + (r.detail || ""));
  }
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("[runs-e2e] driver crash:", e && e.stack ? e.stack : e); process.exit(2); });
