/*
 * process-map.js: the map card of the Process page (ADR-0031). steps-view.js
 * says what to show (sync): the project, the level, the step selected and the
 * transaction lit, or a message where there is no map to draw. The map is
 * asked for from the steps as they are (map-draw.js) and drawn by
 * map-canvas.js, again only when it changed; a map being drawn again keeps
 * the one on screen until the new one is there. One that cannot be drawn says
 * why in the card, with the list of steps a click away.
 *
 * #map-asis-canvas carries data-state ("message", "drawing", "drawn",
 * "failed") for the page's styles and the smokes.
 */

"use strict";

const MapDraw = require("../map-draw.js");
const Canvas = require("../map-canvas.js");

const $ = (id) => document.getElementById(id);

const DRAWING = "Drawing the map...";
const FAILED = "The map could not be drawn: ";

let _want = null;     // what sync last asked for
let _drawn = null;    // { folder, xml }: the drawing on the canvas

function _state(name) {
  const host = $("map-asis-canvas");
  if (host) host.dataset.state = name;
}

/* A message in place of the map, or the map (null). */
function _message(html) {
  const el = $("map-message"), host = $("map-asis-canvas");
  if (el) { el.hidden = html == null; el.innerHTML = html == null ? "" : html; }
  if (host) host.hidden = html != null;
}

function _syncFit() {
  const b = $("btn-map-whole");
  if (!b) return;
  const small = !!_drawn && Canvas.small();
  b.hidden = !_drawn || (!small && !Canvas.cut());
  b.textContent = small ? "Make the names readable" : "Show the whole map";
  b.title = small ? "Show the map at its reading size again." : "Make the map small enough to see all of it.";
}

/* The marks of what is wanted now, on the map drawn. */
function _marks() {
  Canvas.showLevel(_want.path);
  Canvas.light(_want.trace);
  Canvas.select(_want.selected);
  _syncFit();
}

/* want: { session, path, selected (the box's name, or null), trace (the
   names of a transaction's steps, or null), message (HTML in place of the
   map, or null) }. */
function sync(want) {
  _want = want;
  const host = $("map-asis-canvas");
  if (!host) return;
  const folder = want.session.sessionFolder;
  if (_drawn && _drawn.folder !== folder) { Canvas.clear(); _drawn = null; }
  if (want.message != null) {
    _message(want.message);
    _state("message");
    _syncFit();
    return;
  }
  if (_drawn) { _message(null); if (host.clientWidth) _marks(); }
  else _message(DRAWING);
  _state("drawing");
  MapDraw.request(want.session).then((r) => _show(folder, r)).catch((e) => {
    console.error("[process-map] the map was not drawn:", e);
    if (_want && _want.session.sessionFolder === folder) _fail((e && e.message) || String(e));
  });
}

function _fail(why) {
  Canvas.clear();
  _drawn = null;
  _message("");
  $("map-message").textContent = FAILED + String(why).replace(/[.\s]+$/, "") + ". Show as a list has every step.";
  _state("failed");
  _syncFit();
}

async function _show(folder, r) {
  if (!r.current || !_want || _want.session.sessionFolder !== folder || _want.message != null) return;
  if (!r.ok) { _fail(r.error); return; }
  if (!r.xml) { _fail("no step is in a transaction"); return; }
  const host = $("map-asis-canvas");
  _message(null);
  // Drawn where it shows: a page not on screen draws it when it shows.
  if (!host.clientWidth) return;
  if (!_drawn || _drawn.xml !== r.xml || !Canvas.drawnIn(host)) {
    _drawn = { folder, xml: r.xml };
    if (!(await Canvas.draw(host, r.xml, _want.path))) return;
  }
  _marks();
  if (!MapDraw.busy()) _state("drawn");
}

/* All of the map, or back at its reading size with the selected box in view. */
function _resize() { const small = Canvas.small(); Canvas.fit(!small); if (small) _marks(); _syncFit(); }

/* The pointer on the step's card, under the selected box (its middle at `x`
   across the window; null: the box is not on screen, no pointer). */
function _pointAt(x) {
  const p = $("card-pointer"), card = p && p.parentElement;
  if (!p) return;
  p.hidden = x == null;
  if (x == null) return;
  const r = card.getBoundingClientRect();
  p.style.left = Math.min(Math.max(x - r.left, 14), Math.max(14, r.width - 14)) + "px";
}

/* Wire the card once: what the map's own clicks do (map-canvas configure). */
function init(handlers) {
  Canvas.configure(Object.assign({
    onView: _syncFit,
    onChosen: _pointAt,
    // The step under the map keeps more than half of the window.
    maxHeight: () => Math.round(window.innerHeight * 0.46),
  }, handlers));
  const b = $("btn-map-whole");
  if (b) b.addEventListener("click", _resize);
}

module.exports = { init, sync, clear: () => { Canvas.clear(); _drawn = null; } };
