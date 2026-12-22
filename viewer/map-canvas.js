"use strict";

/*
 * map-canvas.js: the drawing of the Process page (ADR-0031): the process map
 * (map-draw.js asks for it, normalization/draw_map.py writes it) drawn by
 * bpmn-js's navigated viewer: drag to pan, Ctrl and the wheel to zoom. The
 * map is the steps, so its boxes are worked on here:
 *   a click selects the box's step;
 *   a double-click renames it in place (a sub-process opens instead);
 *   a right-click opens the step's menu;
 * The box clicked is map-links.js elementAction; what is done is the page's
 * (configure).
 *
 * A step changed draws the map again (draw): the part of it on screen stays
 * where it was, and only a drawing that fits is fitted again. Contract C19: a
 * map with sub-processes has one plane per sub-process (map-planes.js);
 * showLevel shows the plane of the level the page is on.
 * select marks the selected step's box, light the way one transaction went
 * (map-path.js), the rest of the map stepping back.
 */

const Links = require("./map-links.js");
const Planes = require("./map-planes.js");
const { pathIds } = require("./map-path.js");
const { TextWrapModule } = require("./bpmn-text-wrap.js");

/* The bpmn-js navigated viewer. The page's global BpmnJS is the modeler (the
   To-Be editor); this is the viewer of the same bpmn-js version, loaded on
   first use. */
let _Viewer = null;
function _viewerClass() {
  if (!_Viewer) _Viewer = require("bpmn-js/dist/bpmn-navigated-viewer.production.min.js");
  return _Viewer;
}

/* The map's type, the app's own: normalization/screen_map.py leaves room for
   these sizes (NAME_PX, 12 px for everything outside a box). */
const FAMILY = '"Plus Jakarta Sans", "Segoe UI", sans-serif';
const TEXT = { defaultStyle: { fontFamily: FAMILY, fontSize: 13, lineHeight: 1.2 }, externalStyle: { fontFamily: FAMILY, fontSize: 12, lineHeight: 1.2 } };

/* Whether a flow was drawn from what the analyst set alone. */
function _untaken(el) {
  const bo = el.businessObject;
  return Links.is(el, "bpmn:SequenceFlow") && !!bo && !!bo.$attrs && bo.$attrs["pdt:taken"] === "false";
}

/* The id of the box a system or Done by label is joined to, else null. */
function _boxOf(el) {
  if (!Links.is(el, "bpmn:TextAnnotation")) return null;
  const bo = el.businessObject;
  const join = ((bo.$parent && bo.$parent.artifacts) || []).find((a) => a.targetRef === bo);
  return join && join.sourceRef ? join.sourceRef.id : null;
}

/* The words of a label in the middle of its place: bpmn-js writes an
   annotation from its left. */
function _centre(v, el) {
  const gfx = v.get("elementRegistry").getGraphics(el);
  const text = gfx && gfx.querySelector(".djs-visual text");
  if (!text) return;
  const box = text.getBBox();
  if (box.width) text.setAttribute("transform", "translate(" + (el.width / 2 - box.x - box.width / 2) + " 0)");
}

/* Mark what a click opens (a pointer), a flow no transaction took (dashed),
   and the system and Done by labels: plain words over and under their box,
   with no bracket. */
function _mark(v) {
  const canvas = v.get("canvas");
  for (const el of v.get("elementRegistry").getAll()) {
    if (Links.isSystemLabel(el)) {
      canvas.addMarker(el, "pdt-inert");
    } else if (_untaken(el)) canvas.addMarker(el, "pdt-untaken");
    else if (Links.elementAction(el)) canvas.addMarker(el, "pdt-link");
  }
}

/* An exclusive gateway whose diagram says nothing of its marker shows the
   marker, as the editor and the PDD's picture draw it (both are bpmn-js's
   modeler, which sets it on import; its viewer leaves the diamond empty). */
function _gatewayMarkers(v) {
  const reg = v.get("elementRegistry");
  const graphics = v.get("graphicsFactory");
  for (const el of reg.filter((e) => e.type === "bpmn:ExclusiveGateway")) {
    const di = el.di;
    if (!di || Object.prototype.hasOwnProperty.call(di, "isMarkerVisible")) continue;
    di.isMarkerVisible = true;
    const gfx = reg.getGraphics(el);
    if (gfx) graphics.update("shape", el, gfx);
  }
}

const _text = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim();
const _isTask = (el) => Links.is(el, "bpmn:Task") || Links.is(el, "bpmn:SubProcess");

/* The smallest scale a map is first shown at: its names are read, at 12 px.
   A wider map starts at its left end and is dragged along. */
const READABLE_SCALE = 0.92;
const PAD = 16;

/* One canvas: the Process page has one, the notes box (views/notes-box.js) one
   of its own beside it. */
function createCanvas() {
  let _viewer = null;     // the navigated viewer on screen
  let _host = null;       // its host (#map-asis-canvas)
  let _observer = null;   // the host's size, so the canvas knows it
  let _edit = null;       // the name being typed on a box: { input, close(save) }
  let _views = new Map(); // per plane (its path): { box, all, small }, the view it was left at
  let _ready = false;     // a map is drawn (its import is done)
  let _main = null;       // the main map's root
  let _quiet = false;     // a plane this module shows: not the analyst's drill down
  let _want = { name: null, trace: null };   // what select and light asked for
  let _cfg = {};

  /* { onSelect(name, names), onOpen(name, names), onMenu(name, names, x, y),
     onRename(name, names, newName), canRename(),
     onChosen(x), mainName(), maxHeight(), readable(), whole() }: onChosen says
     where the middle of the selected box is across the window, null when it is
     not on screen; `names` are the names of the sub-processes
     around the box ([] on the main map). */
  function configure(cfg) { _cfg = cfg || {}; }

  function _tell(name, ...args) {
    if (typeof _cfg[name] !== "function") return undefined;
    try { return _cfg[name](...args); }
    catch (e) { console.error("[map-canvas] " + name + " failed:", e); return undefined; }
  }

  /* Where the selected box is, for the page to point at it: said as the marks
     are set and at every move of the map. */
  let _chosen = null;
  function _point() {
    if (!_cfg.onChosen) return;
    let x = null;
    if (_chosen && _viewer && _ready && _host && _host.clientWidth) {
      const vb = _viewer.get("canvas").viewbox(), at = (_chosen.x + _chosen.width / 2 - vb.x) * vb.scale;
      if (at >= 0 && at <= _host.clientWidth) x = _host.getBoundingClientRect().left + at;
    }
    _tell("onChosen", x);
  }

  /* ---- Clicks ---------------------------------------------------------------- */

  function _onClick(e) {
    const action = Links.elementAction(e && e.element);
    if (action) _tell("onSelect", action.name, action.path);
  }

  function _onDblClick(e) {
    const el = e && e.element;
    const action = Links.elementAction(el);
    if (!action) return;
    if (Links.is(el, "bpmn:SubProcess")) { _tell("onOpen", action.name, action.path); return; }
    if (_tell("canRename") !== false) _beginRename(el, action);
  }

  function _onContextMenu(e) {
    const action = Links.elementAction(e && e.element);
    const ev = e && e.originalEvent;
    if (!action || !ev) return;
    ev.preventDefault();
    _tell("onMenu", action.name, action.path, ev.clientX, ev.clientY);
  }

  /* The box's name typed on the box: Enter or leaving it saves, Escape leaves
     the name as it was, and so does moving the map. */
  function _beginRename(el, action) {
    _endRename(false);
    const box = _viewer.get("canvas").getAbsoluteBBox(el);
    const input = document.createElement("textarea");
    input.className = "map-name-input";
    input.value = action.name;
    input.rows = 2;
    input.setAttribute("aria-label", "Name of this step");
    input.style.left = box.x + "px";
    input.style.top = box.y + "px";
    input.style.width = Math.max(box.width, 110) + "px";
    input.style.height = Math.max(box.height, 48) + "px";
    let done = false;
    const close = (save) => {
      if (done) return;
      done = true;
      _edit = null;
      const v = input.value.replace(/\s+/g, " ").trim();
      input.remove();
      if (save && v && v !== action.name) _tell("onRename", action.name, action.path, v);
    };
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); close(true); }
      else if (e.key === "Escape") { e.preventDefault(); close(false); }
    });
    input.addEventListener("blur", () => close(true));
    _host.appendChild(input);
    _edit = { input, close };
    input.focus();
    input.select();
  }
  function _endRename(save) { if (_edit) _edit.close(save); }

  /* ---- The view ---------------------------------------------------------------- */

  /* Take the map down (another project, or no map to show). */
  function clear() {
    _endRename(false);
    if (_observer) { try { _observer.disconnect(); } catch (_) { /* gone */ } _observer = null; }
    if (_viewer) { try { _viewer.destroy(); } catch (_) { /* gone */ } _viewer = null; }
    if (_host) { delete _host.__bpmnViewer; _host.innerHTML = ""; _host.style.height = ""; }
    _host = null;
    _views = new Map();
    _ready = false;
    _main = null;
    _want = { name: null, trace: null };
  }

  /* Whether a map is drawn (or drawing) in `host`. */
  function drawnIn(host) {
    return !!(_viewer && _host && _host === host);
  }

  /* A canvas may show its map smaller than that (`readable`), and show all of
     it again whenever it fits (`whole`). */
  const _least = () => Number(_tell("readable")) || READABLE_SCALE;

  const _pathNow = () => Planes.pathOfRoot(_viewer.get("canvas").getRootElement());
  const _keyNow = () => JSON.stringify(_pathNow());

  /* The drawn part of the plane shown: { x, y, width, height }. */
  function _inner() {
    const i = _viewer.get("canvas").viewbox().inner;
    return i && i.width > 0 && i.height > 0 ? i : null;
  }

  /* Room under a map as wide as its canvas for bpmn-js's mark, which stands
     in the corner where the names of the last end are. */
  const _foot = (width) => (width + 2 * PAD > _host.clientWidth - 150 ? 28 : 0);

  /* The canvas as high as its map needs, within what the page gives it. */
  function _setHeight() {
    const inner = _inner();
    if (!inner || !_host.clientWidth) return;
    const scale = Math.max(_least(), Math.min(1, (_host.clientWidth - 2 * PAD) / inner.width));
    const max = Math.max(160, Number(_tell("maxHeight")) || 320);
    const h = Math.round(Math.min(max, Math.max(120, inner.height * scale + 2 * PAD + _foot(inner.width * scale))));
    if (_host.clientHeight !== h) {
      _host.style.height = h + "px";
      _viewer.get("canvas").resized();
    }
  }

  /* The plane on screen in view, never larger than drawn, its names readable;
     `whole` (Show the whole map) shows all of it, however small. */
  function fit(whole) {
    if (!_viewer || !_ready || !_host || !_host.clientWidth) return;
    const inner = _inner();
    if (!inner) return;
    const W = _host.clientWidth, H = _host.clientHeight;
    const all = Math.min(1, (W - 2 * PAD) / inner.width, (H - 2 * PAD) / inner.height);
    const scale = whole === true ? all : Math.max(_least(), all);
    const w = W / scale, h = H / scale, pad = PAD / scale;
    const spare = h - inner.height, foot = Math.max(0, Math.min(_foot(inner.width * scale) / scale, spare - 2 * pad));
    const canvas = _viewer.get("canvas");
    canvas.viewbox({
      x: inner.width + 2 * pad <= w ? inner.x - (w - inner.width) / 2 : inner.x - pad,
      y: inner.height + 2 * pad <= h ? inner.y - (spare - foot) / 2 : _startY(inner, h, pad),
      width: w, height: h,
    });
    _keepView();
  }

  /* The top of a view `h` high on a map taller than that: the usual way, the
     line the start is on, a little under the middle. */
  function _startY(inner, h, pad) {
    const start = _shown().find((el) => !el.labelTarget && Links.is(el, "bpmn:StartEvent"));
    const at = start ? start.y + start.height / 2 - h * 0.62 : inner.y;
    return Math.max(inner.y - pad, Math.min(at, inner.y + inner.height + pad - h));
  }

  /* Whether some of the plane shown is outside the canvas. */
  function cut() {
    if (!_viewer || !_ready) return false;
    const vb = _viewer.get("canvas").viewbox(), i = vb.inner;
    return !!i && i.width > 0 && (i.x < vb.x - 1 || i.y < vb.y - 1 || i.x + i.width > vb.x + vb.width + 1 || i.y + i.height > vb.y + vb.height + 1);
  }

  function _keepView() {
    const vb = _viewer.get("canvas").viewbox();
    _views.set(_keyNow(), { box: { x: vb.x, y: vb.y, width: vb.width, height: vb.height }, all: !cut(), small: vb.scale < _least() - 0.001 });
    _tell("onView");
    _point();
  }

  /* Whether all of the plane shown fits the canvas, its names readable. */
  function _fits() {
    const i = _inner();
    return !!i && Math.min((_host.clientWidth - 2 * PAD) / i.width, (_host.clientHeight - 2 * PAD) / i.height) >= _least();
  }

  /* The view a plane had, or a fitted one the first time. One that showed all
     of its map is fitted again, so a map that grew is still whole. */
  function _restoreView() {
    const v = _views.get(_keyNow());
    if (!v || v.all || (_tell("whole") && _fits())) { fit(!!v && v.small); return; }
    const scale = _host.clientWidth / v.box.width;
    _viewer.get("canvas").viewbox({ x: v.box.x, y: v.box.y, width: v.box.width, height: _host.clientHeight / (scale || 1) });
    _keepView();
  }

  function _resized() {
    if (!_viewer || !_ready || !_host || !_host.clientWidth) return;
    _viewer.get("canvas").resized();
    _setHeight();
    _restoreView();
  }

  /* The box in view: a selected box off the canvas is brought in, no further
     than needed. */
  function _reveal(el) {
    const canvas = _viewer.get("canvas"), vb = canvas.viewbox(), m = 24;
    let dx = 0, dy = 0;
    if (el.x - m < vb.x) dx = el.x - m - vb.x;
    else if (el.x + el.width + m > vb.x + vb.width) dx = el.x + el.width + m - vb.x - vb.width;
    if (el.y - m < vb.y) dy = el.y - m - vb.y;
    else if (el.y + el.height + m > vb.y + vb.height) dy = el.y + el.height + m - vb.y - vb.height;
    if (!dx && !dy) return;
    canvas.viewbox({ x: vb.x + dx, y: vb.y + dy, width: vb.width, height: vb.height });
    _keepView();
  }

  /* ---- The marks: the selected step, a transaction's way ----------------------- */

  /* The elements of the plane shown. */
  function _shown() {
    const canvas = _viewer.get("canvas"), root = canvas.getRootElement();
    return _viewer.get("elementRegistry").filter((el) => el !== root && canvas.findRoot(el) === root);
  }

  function _marks(reveal) {
    if (!_viewer || !_ready) return;
    const canvas = _viewer.get("canvas");
    const els = _shown();
    const set = (el, cls, on) => { if (canvas.hasMarker(el, cls) !== on) canvas[on ? "addMarker" : "removeMarker"](el, cls); };
    const name = _want.name == null ? null : _text(_want.name);
    let chosen = null;
    for (const el of els) {
      if (el.labelTarget || !_isTask(el)) continue;
      const on = name !== null && _text(el.businessObject.name) === name;
      if (on) chosen = el;
      set(el, "pdt-selected", on);
    }
    const trace = _want.trace;
    let lit = null;
    if (trace) {
      const kind = (el) => _isTask(el) ? "task" : Links.is(el, "bpmn:Gateway") ? "gateway"
        : Links.is(el, "bpmn:StartEvent") ? "start" : Links.is(el, "bpmn:EndEvent") ? "end" : null;
      const nodes = [], flows = [];
      for (const el of els) {
        if (el.labelTarget) continue;
        if (Links.is(el, "bpmn:SequenceFlow")) flows.push({ id: el.id, from: el.source.id, to: el.target.id });
        else if (kind(el)) nodes.push({ id: el.id, name: el.businessObject.name, kind: kind(el) });
      }
      lit = pathIds(nodes, flows, trace);
    }
    for (const el of els) {
      const of = el.labelTarget || el;
      if (Links.isSystemLabel(el)) _centre(_viewer, el);   // measured on the plane shown
      // A box's system and who does it go with the box.
      set(el, "pdt-dim", !!lit && !lit.has(_boxOf(of) || of.id));
    }
    if (chosen && reveal) _reveal(chosen);
    _chosen = chosen;
    _point();
  }

  /* Mark the box of the step named `name` (null: none) on the plane shown, and
     bring it into view. */
  function select(name) {
    const changed = _want.name !== name;
    _want.name = name;
    _marks(changed);
  }

  /* Light the way of a transaction (the names of its steps in order), or the
     whole map again (null). */
  function light(trace) {
    _want.trace = Array.isArray(trace) ? trace : null;
    _marks(false);
  }

  /* ---- The planes (C19) -------------------------------------------------------- */

  /* The root of the plane of the map at `path` ([] the main map), or null when
     the map drawn has none (map-planes.findPlane) or is not drawn yet. */
  function _rootFor(path) {
    if (!_viewer || !_ready) return null;
    if (!Array.isArray(path) || !path.length) return _main;
    const id = Planes.findPlane(_viewer.getDefinitions(), path);
    return id ? _viewer.get("canvas").findRoot(id + "_plane") || null : null;
  }

  /* Show the plane of the map at `path`, as it was left or fitted. False when
     the map drawn has no such plane. */
  function showLevel(path) {
    const root = _rootFor(path);
    if (!root) return false;
    const canvas = _viewer.get("canvas");
    if (canvas.getRootElement() !== root) {
      _endRename(false);
      _quiet = true;
      try { canvas.setRootElement(root); } finally { _quiet = false; }
      _setHeight();
      _restoreView();
      _marks(true);
    }
    return true;
  }

  /* The wheel moves along a map wider than the page, up and down one that is
     only higher, and leaves a map shown whole to the page's own scrolling. With
     Ctrl it zooms (bpmn-js). */
  function _onWheel(e, v) {
    if (e.ctrlKey || e.metaKey || !_ready) return;
    e.stopPropagation();
    const vb = v.get("canvas").viewbox(), i = vb.inner;
    const past = (from, size, start, length) => [from - start > 1, start + length - from - size > 1];
    const across = past(vb.x, vb.width, i.x, i.width), down = past(vb.y, vb.height, i.y, i.height);
    const dx = e.deltaX || (across[0] || across[1] ? e.deltaY : 0);
    const dy = e.deltaX || across[0] || across[1] ? 0 : e.deltaY;
    // At the end of the map the page scrolls on.
    if (!(dx < 0 ? across[0] : dx > 0 && across[1]) && !(dy < 0 ? down[0] : dy > 0 && down[1])) return;
    e.preventDefault();
    v.get("canvas").scroll({ dx: -dx, dy: -dy });
  }

  function _create(host) {
    clear();
    _host = host;
    host.innerHTML = "";
    const mount = document.createElement("div");
    mount.className = "map-asis-mount";
    host.appendChild(mount);
    // Lane FX3: names break between words (bpmn-text-wrap.js).
    const v = _viewer = new (_viewerClass())({ container: mount, additionalModules: [TextWrapModule], textRenderer: TEXT });
    v.on("element.click", _onClick);
    v.on("element.dblclick", _onDblClick);
    v.on("element.contextmenu", _onContextMenu);
    v.on("canvas.viewbox.changing", () => {
      if (!_quiet) _endRename(false);
      requestAnimationFrame(() => { if (_viewer === v) _point(); });   // the box as it is after the move
    });
    v.on("canvas.viewbox.changed", () => { if (_ready && !_quiet) _keepView(); });
    if (typeof ResizeObserver === "function") {
      let width = 0;
      // The height is this module's own: only a new width asks for a new view.
      _observer = new ResizeObserver(() => { if (_viewer === v && host.clientWidth !== width) { width = host.clientWidth; _resized(); } });
      _observer.observe(host);
    }
    mount.addEventListener("wheel", (e) => _onWheel(e, v), { capture: true, passive: false });
    host.__bpmnViewer = v;   // test handle, as the editor's host has
  }

  /* Draw `xml` into `host`, on the plane of the map at `path` when it has one
     (else its main map), the part on screen kept. Resolves true once drawn;
     false when a newer draw or a clear came first; throws when it could not be
     drawn. */
  let _turn = 0;
  async function draw(host, xml, path) {
    const turn = ++_turn;
    if (!drawnIn(host)) _create(host);
    const v = _viewer;
    _endRename(false);
    _ready = false;
    await v.importXML(xml);
    if (_viewer !== v || turn !== _turn) return false;
    _main = v.get("canvas").getRootElement();
    _gatewayMarkers(v);
    _mark(v);
    _ready = true;
    if (!(Array.isArray(path) && path.length && showLevel(path))) { _setHeight(); _restoreView(); _marks(true); }
    return true;
  }

  /* Whether the map is shown smaller than its names can be read. */
  function small() {
    return !!_viewer && _ready && _viewer.get("canvas").viewbox().scale < _least() - 0.001;
  }

  return { draw, clear, drawnIn, fit, cut, small, configure, showLevel, select, light };
}

module.exports = Object.assign(createCanvas(), { createCanvas });
