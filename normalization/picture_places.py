"""Where on a screenshot the work was (contract C32, ADR-0034).

The recorder takes a screenshot as a button goes down and writes with it the
part of the desktop in it (`screen`), the window clicked in (`window`) and the
place of the button (`at`), all in the screen's pixels. A whole screen printed
11 cm wide cannot be read, so the viewer and the PDD show the part the work
was in: the button, with the fields filled in before it on the same screen,
and enough around them to know the page; the button is marked.

One rule, run by the analysis and written to stats.json meta `pictures`, so
the step card, the Document and the Word file show the same part. The file
itself is never cut: it opens whole.

  {"<path>": {"size": [width, height], "crop": [left, top, right, bottom], "mark": [...]}}

the size in pixels, the others fractions of the picture, 0 to 1. A picture without a place in it is
cut to its window when the window is only a part of the screen; one that
would be shown whole has no `crop`, and a recording from before has nothing.
"""

from __future__ import annotations

from typing import Any

_PAD = 40               # pixels kept around the work
_MIN_W, _MIN_H = 760, 460   # less than this says too little of the page
_SHAPE = (1.25, 2.1)    # how wide a part may be against its height
_WHOLE = 0.92           # a part this large is the whole screen

Rect = tuple[float, float, float, float]    # left, top, right, bottom


def _rect(value: Any) -> Rect | None:
    """[x, y, width, height] as (left, top, right, bottom), or None."""
    if not (isinstance(value, (list, tuple)) and len(value) == 4
            and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in value)):
        return None
    x, y, w, h = value
    return (x, y, x + w, y + h) if w > 0 and h > 0 else None


def _common(a: Rect, b: Rect | None) -> Rect | None:
    if b is None:
        return None
    r = (max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3]))
    return r if r[2] > r[0] and r[3] > r[1] else None


def _around(rects: list[Rect]) -> Rect:
    return (min(r[0] for r in rects), min(r[1] for r in rects),
            max(r[2] for r in rects), max(r[3] for r in rects))


def _widen(lo: float, hi: float, size: float, least: float, most: float) -> tuple[float, float]:
    """The span lo..hi grown evenly to `size`, moved to stay in least..most."""
    size = min(max(size, hi - lo), most - least)
    lo = (lo + hi - size) / 2
    lo = min(max(lo, least), most - size)
    return lo, lo + size


def _part(work: Rect, frame: Rect) -> Rect:
    """The part of `frame` to show for the work done in `work`."""
    w, h = work[2] - work[0] + 2 * _PAD, work[3] - work[1] + 2 * _PAD
    w, h = max(w, _MIN_W), max(h, _MIN_H)
    w, h = max(w, h * _SHAPE[0]), max(h, w / _SHAPE[1])
    left, right = _widen(work[0], work[2], w, frame[0], frame[2])
    top, bottom = _widen(work[1], work[3], h, frame[1], frame[3])
    return left, top, right, bottom


def _fractions(r: Rect, screen: Rect) -> list[float]:
    w, h = screen[2] - screen[0], screen[3] - screen[1]
    return [round(v, 4) for v in ((r[0] - screen[0]) / w, (r[1] - screen[1]) / h,
                                  (r[2] - screen[0]) / w, (r[3] - screen[1]) / h)]


def _place(data: dict[str, Any], worked: list[Rect]) -> dict[str, Any] | None:
    screen = _rect(data.get("screen"))
    if screen is None:
        return None
    frame = _common(screen, _rect(data.get("window"))) or screen
    mark = _common(frame, _rect(data.get("at")))
    out: dict[str, Any] = {}
    shown = frame
    if mark is not None:
        work = [mark] + [r for r in (_common(frame, w) for w in worked) if r is not None]
        shown = _part(_around(work), frame)
        out["mark"] = _fractions(mark, screen)
    crop = _fractions(shown, screen)
    if (crop[2] - crop[0]) * (crop[3] - crop[1]) < _WHOLE:
        out["crop"] = crop
    if not out:
        return None
    return {"size": [round(screen[2] - screen[0]), round(screen[3] - screen[1])], **out}


def picture_places(events: list[dict[str, Any]] | None) -> dict[str, dict[str, Any]]:
    """{screenshot path: its place} for the screenshots of a recording that
    have one. The events in time order, as the pipeline holds them."""
    interactions = [e["data"] for e in events or []
                    if isinstance(e, dict) and e.get("type") == "interaction" and isinstance(e.get("data"), dict)]
    title_of = {d["press"]: d.get("window_title") for d in interactions if d.get("press") is not None}
    out: dict[str, dict[str, Any]] = {}
    since: list[tuple[Any, Rect]] = []      # the fields worked in since the last button
    taken: set[Any] = set()                 # the clicks that have their picture
    for ev in events or []:
        data = ev.get("data") if isinstance(ev, dict) else None
        if not isinstance(data, dict):
            continue
        if ev.get("type") == "interaction":
            rect = _rect(data.get("rect"))
            if rect is not None and data.get("kind") != "focus_changed" and data.get("press") not in taken:
                since.append((data.get("window_title"), rect))
            continue
        path = data.get("path")
        if data.get("kind") not in ("screenshot", "screenshot_manual") or not isinstance(path, str) or not path:
            continue
        press = data.get("press")
        title = title_of.get(press)
        place = _place(data, [r for t, r in since if press is not None and title is not None and t == title])
        if place:
            out[path] = place
        if press is not None:
            since = []
            taken.add(press)
    return out
