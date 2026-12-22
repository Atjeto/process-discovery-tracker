"use strict";
/*
 * process-page.js: how the smokes work the Process page (ADR-0031): its
 * transactions are chips, its steps the boxes of the map or, with Show as a
 * list, rows, and what a step's own menu does is under Change this step.
 *
 *   const P = require("./process-page.js").on(page);
 *   await P.list("first");            the rows of the first transaction
 *   await P.select(stepId);           its row clicked
 *   await P.change("Hide step");      from Change this step's menu
 *   await P.map(); await P.boxes();   the map, drawn, and its boxes
 */

const T = 20000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function on(page) {
  const LIST = "#step-list";
  const rowOf = (id) => LIST + ' .step-row[data-step-id="' + id + '"]';

  async function open() {
    const at = await page.evaluate(() => require("./state.js").getLevel());
    if (at !== "steps") { await page.locator('.view-mode-btn[data-level="steps"]').click({ timeout: T }); await wait(200); }
  }

  /* The rows or the map; a page that can only show its rows keeps them. */
  async function view(name) {
    const b = page.locator("#btn-process-view");
    if (await b.isHidden()) return;
    if (((await b.getAttribute("aria-pressed")) === "true") !== (name === "list")) { await b.click({ timeout: T }); await wait(150); }
  }

  /* `which`: "all", "outside", "first", a transaction's number or its case id.
     With one block there are no chips and nothing to choose. */
  async function chip(which) {
    const key = await page.evaluate((w) => {
      const all = [...document.querySelectorAll("#tx-chips .tx-chip")];
      if (document.getElementById("tx-chips").hidden || !all.length) return null;
      const runs = all.filter((c) => c.dataset.caseId);
      const hit = w === "all" ? all.find((c) => c.dataset.block === "all:")
        : w === "outside" ? all.find((c) => !c.dataset.caseId && c.dataset.block !== "all:")
          : w === "first" ? runs[0]
            : typeof w === "number" ? runs[w - 1] : runs.find((c) => c.dataset.caseId === w);
      return hit ? hit.dataset.block : undefined;
    }, which);
    if (key === null) return;
    if (key === undefined) throw new Error("no chip on the Process page: " + which);
    const c = page.locator('#tx-chips .tx-chip[data-block="' + key + '"]');
    if ((await c.getAttribute("aria-pressed")) !== "true") { await c.click({ timeout: T }); await wait(150); }
  }

  async function list(which) { await open(); await view("list"); if (which != null) await chip(which); }

  async function select(id) {
    await page.locator(rowOf(id) + " .step-name").click({ timeout: T });
    await wait(200);
  }

  const menuItems = () => page.evaluate(() => [...document.querySelectorAll("#step-ctx-menu > div")].map((d) => d.textContent.trim()).filter(Boolean));
  async function pick(label) {
    const n = (await menuItems()).indexOf(label);
    if (n < 0) throw new Error("not in the step's menu: " + label + " (" + (await menuItems()).join(", ") + ")");
    await page.locator("#step-ctx-menu > div", { hasText: label }).first().click({ timeout: T });
    await wait(200);
  }
  /* The selected step's Change this step menu: its items, or one of them. */
  async function changes() {
    await page.locator("#step-detail #btn-step-change").click({ timeout: T });
    await page.waitForSelector("#step-ctx-menu", { timeout: T });
    return menuItems();
  }
  async function change(label) { await changes(); await pick(label); }

  const rows = () => page.evaluate(() => [...document.querySelectorAll("#step-list .step-row[data-step-id]")].map((r) => ({
    id: r.dataset.stepId, name: (r.querySelector(".step-name") || {}).textContent, text: (r.textContent || "").replace(/\s+/g, " ").trim(),
    time: ((r.querySelector(".step-time") || {}).textContent || "").trim() })));

  /* The map shows and is the one the steps draw now. */
  async function drawn() {
    await page.waitForFunction(() => {
      const c = document.getElementById("map-asis-canvas");
      return c && c.dataset.state === "drawn" && c.__bpmnViewer && !require("./map-draw.js").busy();
    }, null, { timeout: 60000 });
    await wait(200);
    await page.waitForFunction(() => document.getElementById("map-asis-canvas").dataset.state === "drawn" && !require("./map-draw.js").busy(), null, { timeout: 60000 });
  }
  async function map(which) { await open(); await view("map"); if (which != null) await chip(which); await drawn(); }

  /* What the map holds, from the drawing itself: its elements of the plane
     shown, each { id, type, name, x, y, w, h }, and its flows. */
  const drawing = () => page.evaluate(() => {
    const v = document.getElementById("map-asis-canvas").__bpmnViewer;
    const root = v.get("canvas").getRootElement();
    const all = v.get("elementRegistry").filter((e) => e.businessObject && e.type !== "label" && e !== root && v.get("canvas").findRoot(e) === root);
    const nm = (e) => String(e.businessObject.name || e.businessObject.text || "").replace(/\s+/g, " ").trim();
    return {
      nodes: all.filter((e) => !e.waypoints).map((e) => ({ id: e.id, type: e.businessObject.$type.replace("bpmn:", ""), name: nm(e), x: e.x, y: e.y, w: e.width, h: e.height })),
      flows: all.filter((e) => e.waypoints && e.source && e.target).map((e) => ({ id: e.id, from: e.source.id, to: e.target.id, name: nm(e), points: e.waypoints.map((p) => [p.x, p.y]) })),
    };
  });
  const STEP = new Set(["Task", "ManualTask", "UserTask", "SubProcess"]);
  const boxes = async () => (await drawing()).nodes.filter((n) => STEP.has(n.type));

  /* The middle of a box on the screen, brought into view. */
  async function boxAt(name) {
    const p = await page.evaluate((nm) => {
      const host = document.getElementById("map-asis-canvas"), v = host.__bpmnViewer, canvas = v.get("canvas");
      const root = canvas.getRootElement();
      const e = v.get("elementRegistry").filter((x) => x.businessObject && !x.waypoints && x.type !== "label" && canvas.findRoot(x) === root &&
        String(x.businessObject.name || "").replace(/\s+/g, " ").trim() === nm)[0];
      if (!e) return null;
      canvas.scrollToElement(e, 30);
      const r = v.get("elementRegistry").getGraphics(e).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, name);
    if (!p) throw new Error("no box on the map: " + name + " (" + (await boxes()).map((b) => b.name).join(", ") + ")");
    return p;
  }
  async function clickBox(name, opts) {
    const p = await boxAt(name);
    if (opts && opts.double) await page.mouse.dblclick(p.x, p.y); else await page.mouse.click(p.x, p.y, opts || {});
    await wait(300);
  }

  return { open, view, chip, list, select, rowOf, rows, menuItems, pick, changes, change, map, drawn, drawing, boxes, boxAt, clickBox };
}

module.exports = { on };
