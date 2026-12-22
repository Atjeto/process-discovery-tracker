"""Lays out the map of the Process page, in one row (ADR-0031).

The map a page prints wraps into rows (mining._layout_full); the one on the
screen is read along: the usual way through the process is straight, what
happens only sometimes sits above it, an early end just under it and a loop
back under everything. A box has the system it is done in above it and who
does it below.

lay_out() is the layout alone, over ids and sizes; draw() writes it as the
BPMN diagram of one plane of the file (mining._Plane).
"""

from __future__ import annotations

import math
import xml.etree.ElementTree as ET
from typing import Any

import mining

# The canvas writes a box's name in 13 px and everything else in 12 px of the
# app's font (viewer/map-canvas.js), which runs wider than the Arial mining
# measures in.
NAME_PX = 13
FONT = 1.07
BOX_W = 124
BOX_H = 52
SUB_EXTRA = 12        # the + of a sub-process keeps clear of its name
GATEWAY = 36
EVENT = 36
GAP = 24              # between two columns
EVENT_GAP = 14        # beside an event with a name under it, which is wider
LABEL_W = 90          # bpmn-js wraps a name outside a shape here
LABEL_LINE = 14.4
SIDE_LABEL = 23       # a system over its box, or who does it under it: bpmn-js
SIDE_GAP = 1          # writes the 16 px line 7 px down
SIDE_PAD = mining._NOTE_PAD
LEVEL_GAP = 12        # between what two levels draw
LANE = 16             # between two lines between or under the levels
CORNER = 10           # a loop enters and leaves a box this far from its side
MARGIN = 20

Box = tuple[int, int, int, int]
Point = tuple[int, int]


def _px(text: str, size: int) -> float:
    return mining._text_px(text, size) * FONT


def label_size(text: str, wrap: int = LABEL_W) -> tuple[int, int]:
    """(width, height) of a name outside a shape, wrapped at `wrap` px."""
    lines = mining._wrap(text, wrap / FONT, 12)
    return min(wrap, math.ceil(max(lines) * FONT)), math.ceil(len(lines) * LABEL_LINE)


def box_size(name: str, sub_process: bool) -> tuple[int, int]:
    """A step's box, tall enough for its name."""
    lines = len(mining._wrap(name, (BOX_W - 14) / FONT, NAME_PX))
    return BOX_W, max(BOX_H, math.ceil(lines * NAME_PX * 1.2 + 14)) + (SUB_EXTRA if sub_process else 0)


def usual_way(nodes: set, start: Any, outs: dict[Any, list[tuple[Any, tuple]]]) -> list:
    """The way most transactions go from `start` through `nodes`: at each fork
    the flow that needs no condition, then the one most transactions took
    (the weight, (needs none, transactions)), then the shorter one. `outs`
    holds no loop."""
    length: dict[Any, int] = {}
    stack = [start]
    while stack:
        n = stack[-1]
        ahead = [t for t, _w in outs.get(n, []) if t in nodes]
        todo = [t for t in ahead if t not in length]
        if todo:
            stack += todo
            continue
        length[n] = 1 + min((length[t] for t in ahead), default=0)
        stack.pop()
    way, n = [start], start
    while True:
        ahead = [(w, -length[t], t) for t, w in outs.get(n, []) if t in nodes]
        if not ahead:
            return way
        n = max(ahead, key=lambda a: a[:2])[2]
        way.append(n)


def levels(ids: list[str], flows: list[tuple[str, str, tuple]], rank: dict[str, int],
           ends: set[str]) -> dict[str, int]:
    """{node: level}. The usual way is level 0. Each part off it goes on the
    lowest level above that is free over the columns it spans, the shortest
    parts lowest, laid out by the same rule (its own usual way first). An
    early end (in `ends`) of a step on the usual way goes under it."""
    forward = set(mining._forward_edges(ids, [(s, t) for s, t, _w in flows]))
    outs: dict[str, list[tuple[str, tuple]]] = {}
    ins: dict[str, list[str]] = {}
    for s, t, w in flows:
        if (s, t) in forward:
            outs.setdefault(s, []).append((t, w))
            ins.setdefault(t, []).append(s)

    def place(nodes: list[str], main: bool) -> tuple[dict[str, int], int]:
        inside = set(nodes)
        entries = [n for n in nodes if not any(p in inside for p in ins.get(n, []))] or nodes[:1]
        level = {n: 0 for n in usual_way(inside, min(entries, key=lambda n: rank[n]), outs)}
        if main:
            below: list[tuple[int, int, int]] = []
            for n in nodes:
                before = ins.get(n, [])
                if n in ends and n not in level and before and all(level.get(p) == 0 for p in before):
                    a, b, k = min(rank[p] for p in before), rank[n] + 1, 1
                    while any(lv == k and a < q and p < b for lv, p, q in below):
                        k += 1
                    below.append((k, a, b))
                    level[n] = -k
        rest = [n for n in nodes if n not in level]
        parts: list[list[str]] = []
        seen: set[str] = set()
        for n in rest:
            if n in seen:
                continue
            part, stack = {n}, [n]
            seen.add(n)
            while stack:
                u = stack.pop()
                for v in [t for t, _w in outs.get(u, [])] + ins.get(u, []):
                    if v in inside and v not in level and v not in seen:
                        seen.add(v)
                        part.add(v)
                        stack.append(v)
            parts.append([m for m in rest if m in part])

        def span(part: list[str]) -> tuple[int, int]:
            own = [rank[n] for n in part]
            before = [rank[p] for n in part for p in ins.get(n, [])]
            after = [rank[t] for n in part for t, _w in outs.get(n, [])]
            return min(before + own), max(after + [r + 1 for r in own])

        taken: list[tuple[int, int, int]] = []     # (level, from, to)
        height = 1
        for part in sorted(parts, key=lambda p: (span(p)[1] - span(p)[0], span(p)[0])):
            own, h = place(part, False)
            a, b = span(part)
            base = 1
            while any(base <= lv < base + h and a < q and p < b for lv, p, q in taken):
                base += 1
            taken += [(base + k, a, b) for k in range(h)]
            height = max(height, base + h)
            for n, lv in own.items():
                level[n] = base + lv
        return level, height

    return place(list(ids), True)[0] if ids else {}


class Layout:
    """Where everything is drawn: `pos` the shapes, `above` and `below` the
    labels over and under them, `routes` the flows' bends, `names` the flows'
    names."""

    def __init__(self) -> None:
        self.pos: dict[str, Box] = {}
        self.above: dict[str, Box] = {}
        self.below: dict[str, Box] = {}
        self.routes: dict[str, list[Point]] = {}
        self.names: dict[str, Box] = {}


def lay_out(sizes: dict[str, tuple[int, int]], flows: list[tuple[str, str, str, str, tuple]], *,
            gateways: set[str] = frozenset(), ends: set[str] = frozenset(),
            above: dict[str, tuple[int, int]] | None = None,
            below: dict[str, tuple[int, int]] | None = None) -> Layout:
    """Lay out the nodes of `sizes` (id: (width, height), in the order of the
    process) and their `flows`, (id, from, to, name, weight): usual_way reads
    the weight. `above` and `below` are the sizes of the labels over and under
    a node."""
    above, below = above or {}, below or {}
    ids = list(sizes)
    rank = mining._ranks(ids, [(s, t) for _f, s, t, _n, _w in flows])
    level = levels(ids, [(s, t, w) for _f, s, t, _n, w in flows], rank, set(ends))
    # An early end under the usual way has its name beside it.
    beside = {n for n in ids if level[n] < 0 and n in below}
    column: dict[int, list[str]] = {}
    for n in ids:
        column.setdefault(rank[n], []).append(n)
    wide = {r: max(max(sizes[n][0], above.get(n, (0, 0))[0], 0 if n in beside else below.get(n, (0, 0))[0])
                   for n in ns) for r, ns in column.items()}
    # A column of one event, its name wider than it: the lines have room there.
    slim = {r for r, ns in column.items() if all(wide[r] > sizes[n][0] for n in ns) and ns[0] not in above}
    gaps = {r: EVENT_GAP if r in slim or nxt in slim else GAP
            for r, nxt in zip(sorted(column), sorted(column)[1:] + [None])}

    # A flow that cannot go straight takes a lane between two levels or under
    # them all; the levels part for it, which moves every line, so the flows
    # are routed again until the lanes suffice. A name with no clear place
    # widens the gap its flow starts in.
    lanes: dict[int, int] = {}
    widened: set[int] = set()
    while True:
        left: dict[int, int] = {}
        right: dict[int, int] = {}
        x = MARGIN
        for r in sorted(column):
            left[r], right[r] = x, x + wide[r]
            x += wide[r] + gaps[r]
        for _ in range(12):
            lay, gap_y = _place(ids, sizes, level, rank, left, right, above, below, beside, lanes)
            needed = _route(lay, flows, rank, level, left, right, gaps, set(gateways), gap_y)
            if all(lanes.get(g, 0) >= n for g, n in needed.items()):
                break
            lanes = {g: max(lanes.get(g, 0), needed.get(g, 0)) for g in set(lanes) | set(needed)}
        rooms = {rank[s]: label_size(name)[0] + 12 for fid, s, _t, name, _w in flows
                 if fid in _name(lay, flows) and rank[s] not in widened}
        if not rooms:
            return lay
        widened |= set(rooms)
        gaps.update({r: max(gaps[r], w) for r, w in rooms.items()})


def _place(ids, sizes, level, rank, left, right, above, below, beside, lanes) -> tuple[Layout, dict[int, int]]:
    """The shapes and their labels, and {level: the y of the first lane under
    it}."""
    lay = Layout()
    gap_y: dict[int, int] = {}
    y = MARGIN
    for lv in sorted(set(level.values()), reverse=True):
        nodes = [n for n in ids if level[n] == lv]
        up = max(sizes[n][1] // 2 + (above[n][1] + SIDE_GAP if n in above else 0) for n in nodes)
        down = max(sizes[n][1] // 2 + (below[n][1] + SIDE_GAP if n in below and n not in beside else 0)
                   for n in nodes)
        line = y + up
        if lv < 0:
            # An early end goes up as far as what stands over it allows.
            line = _under(lay, nodes, sizes, rank, left, right, below, up)
        for n in nodes:
            w, h = sizes[n]
            cx = (left[rank[n]] + right[rank[n]]) // 2
            top = line - h // 2
            lay.pos[n] = (cx - w // 2, top, w, h)
            if n in above:
                aw, ah = above[n]
                lay.above[n] = (cx - aw // 2, top - SIDE_GAP - ah, aw, ah)
            if n in below:
                bw, bh = below[n]
                lay.below[n] = ((cx + w // 2 + 6, line - bh // 2, bw, bh) if n in beside
                                else (cx - bw // 2, top + h + SIDE_GAP, bw, bh))
        y = max(y, line + down + LEVEL_GAP)
        gap_y[lv] = y
        y += lanes.get(lv, 0) * LANE
    return lay, gap_y


def _under(lay: Layout, nodes, sizes, rank, left, right, below, up) -> int:
    """The highest line for the early ends `nodes`: clear of the shapes and
    labels already placed over them, from the split they leave to the end of
    their names."""
    floor = 0
    for n in nodes:
        a = left[rank[n]] - GAP - GATEWAY // 2
        b = right[rank[n]] + 6 + below.get(n, (0, 0))[0]
        floor = max([floor] + [y + h for x, y, w, h in
                               [*lay.pos.values(), *lay.above.values(), *lay.below.values()]
                               if x < b and a < x + w])
    return floor + LEVEL_GAP + up


def _route(lay: Layout, flows, rank, level, left, right, gaps, gateways, gap_y) -> dict[int, int]:
    """Bend every flow (lay.routes). Returns {level: how many lanes under it
    are used}."""
    # The words alone, without the room bpmn-js keeps beside them.
    labels = [(x + SIDE_PAD, y, w - 2 * SIDE_PAD, h)
              for x, y, w, h in [*lay.above.values(), *lay.below.values()]]
    before = {b: gaps[a] for a, b in zip(sorted(left), sorted(left)[1:])}
    lowest = min(level.values())
    drawn: list[tuple[int, int, int]] = []            # (y, from x, to x) of the level stretches
    used: dict[int, list[tuple[int, int, int]]] = {}   # level: (lane, from x, to x)

    def hits(points: list[Point], ends: tuple[str, str]) -> int:
        boxes = [b for n, b in lay.pos.items() if n not in ends]
        return sum(mining._hits(b, p, q) for p, q in zip(points, points[1:]) for b in boxes + labels)

    def free(points: list[Point], ends: tuple[str, str]) -> bool:
        if hits(points, ends):
            return False
        return not any(y1 == y2 == y and min(x1, x2) < b - 1 and a + 1 < max(x1, x2)
                       for (x1, y1), (x2, y2) in zip(points, points[1:]) for y, a, b in drawn)

    def keep(fid: str, points: list[Point]) -> None:
        points = [p for i, p in enumerate(points) if i == 0 or p != points[i - 1]]
        lay.routes[fid] = points
        drawn.extend((y1, min(x1, x2), max(x1, x2))
                     for (x1, y1), (x2, y2) in zip(points, points[1:]) if y1 == y2)

    def order(f):
        _fid, s, t, _name, _w = f
        straight = level[s] == level[t] == 0 and rank[t] > rank[s]
        return (rank[t] <= rank[s], not straight, abs(rank[t] - rank[s]), rank[s], f[0])

    for fid, s, t, _name, _w in sorted(flows, key=order):
        sx, sy, sw, sh = lay.pos[s]
        tx, ty, tw, th = lay.pos[t]
        scx, scy, tcx, tcy = sx + sw // 2, sy + sh // 2, tx + tw // 2, ty + th // 2
        out_x = right[rank[s]] + gaps[rank[s]] - GAP // 2
        in_x = left[rank[t]] - min(GAP, before.get(rank[t], GAP)) // 2
        ahead = rank[t] > rank[s]
        options: list[list[Point]] = []
        if ahead and scy == tcy:
            options.append([(sx + sw, scy), (tx, tcy)])
        elif ahead:
            up = tcy < scy
            if s in gateways:
                options.append([(scx, sy if up else sy + sh), (scx, tcy), (tx, tcy)])
            if t in gateways:
                options.append([(sx + sw, scy), (tcx, scy), (tcx, ty + th if up else ty)])
            options += [[(sx + sw, scy), (x, scy), (x, tcy), (tx, tcy)] for x in (out_x, in_x)]
        points = next((p for p in options if free(p, (s, t))), None)
        if points:
            keep(fid, points)
            continue
        # A lane: a way ahead between its levels first, a loop under them all.
        a, b = min(scx, tcx), max(scx, tcx)
        between = ([lv for lv in sorted(gap_y) if lv >= min(level[s], level[t]) and lv > 0]
                   if ahead else [])
        best: tuple[int, int, int, list[Point]] | None = None
        for g in between + [lowest]:
            n = 0
            while any(k == n and a < q and p < b for k, p, q in used.get(g, [])):
                n += 1
            cy = gap_y[g] + n * LANE
            down_s, down_t = cy > scy, cy > tcy
            leaves = [[(sx + sw, scy), (out_x, scy), (out_x, cy)]]
            enters = [[(in_x, cy), (in_x, tcy), (tx, tcy)]]
            if s in gateways:
                leaves.insert(0, [(scx, sy + sh if down_s else sy), (scx, cy)])
            elif down_s:
                leaves.insert(0, [(sx + sw - CORNER, sy + sh), (sx + sw - CORNER, cy)])
            if t in gateways:
                enters.insert(0, [(tcx, cy), (tcx, ty + th if down_t else ty)])
            elif down_t:
                enters.insert(0, [(tx + CORNER, cy), (tx + CORNER, ty + th)])
            leave = min(leaves, key=lambda p: hits(p, (s, t)))
            enter = min(enters, key=lambda p: hits(p, (s, t)))
            cost = hits(leave + enter, (s, t))
            if best is None or cost < best[0]:
                best = (cost, g, n, leave + enter)
            if not cost:
                break
        _cost, g, n, points = best
        used.setdefault(g, []).append((n, a, b))
        keep(fid, points)
    return {g: max(k for k, _p, _q in lines) + 1 for g, lines in used.items()}


def _name(lay: Layout, flows) -> set[str]:
    """Place the flows' names: left of the corner a branch turns at, over the
    split a level one leaves, else beside its line where nothing is drawn
    (mining._spots). Returns the flows whose name found no clear place."""
    lay.names.clear()
    crowded: set[str] = set()
    boxes = list(lay.pos.values()) + list(lay.above.values()) + list(lay.below.values())
    stretches = [p for pts in lay.routes.values() for p in zip(pts, pts[1:])]
    for fid, s, _t, name, _w in flows:
        if not name:
            continue
        w, h = label_size(name)
        points = lay.routes[fid]
        spots: list[Point] = []
        if len(points) > 2:
            (x1, y1), (x2, y2) = points[0], points[1]
            if x1 == x2:       # it leaves up or down
                near = y2 - h // 2 if y2 < y1 else y2 - h - 4
                spots += [(x1 - 8 - w, near), (x1 - 8 - w, y2 - h - 4), (x1 + 8, y2 + 5),
                          (x1 + 8, y2 - h - 5), (x1 + 8, y1 + (6 if y2 > y1 else -6 - h))]
        else:
            x, y, sw, sh = lay.pos[s]
            spots.append((x + sw // 2 - w // 2, y + sh // 2 - BOX_H // 2 - h - 4))
        spots += mining._spots(points, w, h, points[1][1] > points[0][1])
        best, fewest = None, None
        for x, y in spots:
            touched = mining._touches((x, y, w, h), 2, boxes, list(lay.names.values()), stretches)
            if fewest is None or touched < fewest:
                best, fewest = (x, y, w, h), touched
                if not touched:
                    break
        lay.names[fid] = best
        if fewest:
            crowded.add(fid)
    return crowded


def draw(plane: "mining._Plane", defs: Any, element: str) -> None:
    """Lay out `plane` (mining._Plane, its elements already written) and add
    its BPMNDiagram to `defs`, drawing `element`."""
    names = {plane.node_id[id(n)]: (n.get_name() or "") for n in plane.nodes}
    sizes: dict[str, tuple[int, int]] = {}
    above: dict[str, tuple[int, int]] = {}
    below: dict[str, tuple[int, int]] = {}
    gateways: set[str] = set()
    ends: set[str] = set()
    for nid, cls in plane.node_cls.items():
        if "Gateway" in cls:
            sizes[nid] = (GATEWAY, GATEWAY)
            gateways.add(nid)
        elif "Event" in cls:
            sizes[nid] = (EVENT, EVENT)
            if "End" in cls:
                ends.add(nid)
            if names[nid]:
                below[nid] = label_size(names[nid])
        else:
            sizes[nid] = box_size(names[nid], nid in plane.collapsed)
    for texts, into in ((plane.system_text, above), (plane.done_by_text, below)):
        for nid, text in texts.items():
            into[nid] = (math.ceil(_px(text, NAME_PX)) + 2 * SIDE_PAD, SIDE_LABEL)
    flows = [(fid, s, t, name, plane.flow_weight[fid]) for fid, s, t, name in plane.flow_records]
    lay = lay_out(sizes, flows, gateways=gateways, ends=ends, above=above, below=below)

    di = mining._BPMNDI_NS
    diagram = ET.SubElement(defs, f"{{{di}}}BPMNDiagram", {"id": plane._pid("BPMNDiagram_1")})
    root = ET.SubElement(diagram, f"{{{di}}}BPMNPlane",
                         {"id": plane._pid("BPMNPlane_1"), "bpmnElement": element})

    def shape(raw: str, box: Box, **attrs: str) -> Any:
        el = ET.SubElement(root, f"{{{di}}}BPMNShape",
                           {"id": plane._pid(f"Shape_{raw}"), "bpmnElement": plane._pid(raw), **attrs})
        mining._bounds(el, box)
        return el

    def edge(raw: str, points: list[Point]) -> Any:
        el = ET.SubElement(root, f"{{{di}}}BPMNEdge",
                           {"id": plane._pid(f"Edge_{raw}"), "bpmnElement": plane._pid(raw)})
        mining._waypoints_of(el, points)
        return el

    for nid, box in lay.pos.items():
        el = shape(nid, box, **({"isExpanded": "false"} if nid in plane.collapsed else {}))
        if nid in lay.below and "Event" in plane.node_cls[nid]:
            mining._bounds(ET.SubElement(el, f"{{{di}}}BPMNLabel"), lay.below[nid])
    for nid, raw in plane.system_ids.items():
        shape(raw, lay.above[nid])
    for nid, raw in plane.done_by_ids.items():
        shape(raw, lay.below[nid])
    for fid, _s, _t, name in plane.flow_records:
        el = edge(fid, lay.routes[fid])
        if name:
            mining._bounds(ET.SubElement(el, f"{{{di}}}BPMNLabel"), lay.names[fid])
