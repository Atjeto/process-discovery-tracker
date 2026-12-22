/*
 * picture-part.js: a screenshot shown by the part of it the work was in, the
 * click marked (contract C32, ADR-0034). The analysis decides the part
 * (normalization/picture_places.py, stats.json meta `pictures`), so the step
 * card, the Document and the Word file show the same one; the file is never
 * cut and opens whole.
 *
 * A place is { size: [width, height], crop?, mark? }, crop and mark as
 * fractions [left, top, right, bottom] of the picture. Pure: HTML text in the
 * boxes .pic-part and .pic-mark of styles.css.
 */

"use strict";

const { escapeAttr } = require("./dom.js");

const WHOLE = [0, 0, 1, 1];

function _four(v) {
  return Array.isArray(v) && v.length === 4 && v.every((x) => Number.isFinite(x)) && v[2] > v[0] && v[3] > v[1] ? v : null;
}

/* The place as it can be drawn, or null. */
function placeOf(place) {
  const size = place && Array.isArray(place.size) ? place.size : null;
  if (!size || !(size[0] > 0) || !(size[1] > 0)) return null;
  const crop = _four(place.crop), mark = _four(place.mark);
  return crop || mark ? { size, crop: crop || WHOLE, mark } : null;
}

const _pct = (v) => (Math.round(v * 10000) / 100) + "%";

/* The part's box as style values: its width as a share of a box `boxRatio`
   wide for its height (so all of it fits), the picture behind it, the mark. */
function layout(place, boxRatio) {
  const p = placeOf(place);
  if (!p) return null;
  const [l, t, r, b] = p.crop, w = r - l, h = b - t;
  const ratio = (p.size[0] * w) / (p.size[1] * h);
  const at = (m) => ({ left: _pct((m[0] - l) / w), top: _pct((m[1] - t) / h), width: _pct((m[2] - m[0]) / w), height: _pct((m[3] - m[1]) / h) });
  return { ratio: Math.round(ratio * 1000) / 1000, width: _pct(Math.min(1, ratio / boxRatio)), picture: at(WHOLE), mark: p.mark ? at(p.mark) : null };
}

const _style = (s) => Object.keys(s).map((k) => k + ":" + s[k]).join(";");

/* The part as HTML, or "" when the picture has no place (it is shown whole). */
function partHtml(place, src, alt, boxRatio) {
  const at = layout(place, boxRatio);
  if (!at) return "";
  return '<span class="pic-part" style="width:' + at.width + ";aspect-ratio:" + at.ratio + '"><img loading="lazy" src="' + escapeAttr(src) +
    '" alt="' + escapeAttr(alt) + '" style="' + _style(at.picture) + '">' +
    (at.mark ? '<span class="pic-mark" style="' + _style(at.mark) + '"></span>' : "") + "</span>";
}

module.exports = { placeOf, layout, partHtml };
