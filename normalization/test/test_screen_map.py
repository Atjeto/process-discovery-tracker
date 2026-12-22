"""Tests for the map of the Process page: its layout (screen_map) and the
drawing the viewer asks for after an edit (draw_map).

Run with: pytest normalization/test/test_screen_map.py
"""

from __future__ import annotations

import json
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))

import draw_map  # noqa: E402
import screen_map  # noqa: E402

BPMN = "{http://www.omg.org/spec/BPMN/20100524/MODEL}"
DI = "{http://www.omg.org/spec/BPMN/20100524/DI}"
DC = "{http://www.omg.org/spec/DD/20100524/DC}"
WP = "{http://www.omg.org/spec/DD/20100524/DI}waypoint"


def step(run, name, i, **extra):
    at = f"2026-05-18T0{run}:{i:02d}:00Z"
    return {"step_id": f"{run}-{name}", "case_id": f"T{run}", "name": name, "state": "edited",
            "time_range": {"start": at, "end": at}, **extra}


def project(*runs, **anno):
    """A project whose transactions did the named steps; a step may be a
    (name, fields) pair."""
    steps, rows = [], []
    for r, names in enumerate(runs, start=1):
        for i, n in enumerate(names):
            name, extra = n if isinstance(n, tuple) else (n, {})
            steps.append(step(r, name, i, **extra))
        rows.append({"case_id": f"T{r}", "start_ts": f"2026-05-18T0{r}:00:00Z",
                     "end_ts": f"2026-05-18T0{r}:59:00Z"})
    return {"annotations": {"steps": steps, **anno}, "case_stats": rows, "app_names": {},
            "manifest": {"session_id": "s"}}


class Drawn:
    """A map as it was drawn: its boxes by name, its flows by their ends."""

    def __init__(self, xml: bytes, plane: int = 0):
        root = ET.fromstring(xml)
        self.root = root
        self.xml = xml.decode("utf-8")
        by_id = {e.get("id"): e for e in root.iter() if e.get("id")}
        diagram = root.findall(f"{DI}BPMNDiagram")[plane]
        self.box, self.names, self.kind = {}, {}, {}
        for shape in diagram.iter(f"{DI}BPMNShape"):
            el = by_id[shape.get("bpmnElement")]
            b = shape.find(f"{DC}Bounds")
            self.box[el.get("id")] = tuple(int(float(b.get(k))) for k in ("x", "y", "width", "height"))
            self.kind[el.get("id")] = el.tag.replace(BPMN, "")
            self.names[el.get("name") or (el.findtext(f"{BPMN}text") or "")] = el.get("id")
        self.route = {}
        self.flows = {}
        for edge in diagram.iter(f"{DI}BPMNEdge"):
            el = by_id[edge.get("bpmnElement")]
            self.flows[el.get("id")] = el
            self.route[el.get("id")] = [(int(float(w.get("x"))), int(float(w.get("y")))) for w in edge.iter(WP)]

    def line(self, name):
        """The y of the middle of the box named so."""
        x, y, w, h = self.box[self.names[name]]
        return y + h // 2

    def out_of(self, nid):
        return [f for f in self.flows.values() if f.get("sourceRef") == nid]

    def count(self, kind):
        return sum(1 for k in self.kind.values() if k == kind)


def draw(tmp_path, proj):
    return Drawn(draw_map.draw(tmp_path, proj))


def test_the_usual_way_is_straight_and_what_happens_sometimes_sits_above(tmp_path):
    m = draw(tmp_path, project(["Find", "Enter", "File"], ["Find", "Enter", "File"],
                               ["Find", "Create", "Enter", "File"]))
    assert m.line("Find") == m.line("Enter") == m.line("File")
    assert m.line("Create") < m.line("Find")
    # The gateways and both events are on the same line.
    level = [i for i, k in m.kind.items() if k in ("exclusiveGateway", "startEvent", "endEvent")]
    assert len(level) == 4
    assert {m.box[i][1] + m.box[i][3] // 2 for i in level} == {m.line("Find")}


def test_a_long_process_stays_in_one_row(tmp_path):
    names = [f"Step number {i} of a long process" for i in range(30)]
    m = draw(tmp_path, project(names))
    assert len({m.line(n) for n in names}) == 1
    xs = [m.box[m.names[n]][0] for n in names]
    assert xs == sorted(xs)


def test_a_condition_keeps_a_step_off_the_usual_way_however_often_it_was_done(tmp_path):
    ask = ("Ask", {"only_when": "a document is missing"})
    m = draw(tmp_path, project(["Open", ask, "Close"], ["Open", ask, "Close"], ["Open", "Close"]))
    assert m.line("Ask") < m.line("Open") == m.line("Close")
    names = [f.get("name") for f in m.flows.values() if f.get("name")]
    assert names == ["a document is missing"], "the usual way needs no name"


def test_a_way_without_a_condition_says_how_many_transactions_took_it(tmp_path):
    m = draw(tmp_path, project(["Open", "Close"], ["Open", "Close"], ["Open", "Call", "Close"]))
    assert [f.get("name") for f in m.flows.values() if f.get("name")] == ["1 of 3 transactions"]


def test_a_loop_goes_back_into_its_box_under_the_row_and_is_marked_not_taken(tmp_path):
    back = ("Check", {"links": [{"to": "1-Find", "when": "the wrong customer"}]})
    m = draw(tmp_path, project(["Find", back, "Save"]))
    loop = next(f for f in m.flows.values() if f.get("name") == "the wrong customer")
    assert loop.get("targetRef") == m.names["Find"], "no gateway before the box"
    points = m.route[loop.get("id")]
    lowest = max(y for _x, y in points)
    assert all(lowest > y + h for x, y, w, h in m.box.values())
    assert loop.get("{http://process-discovery-tracker/bpmn}taken") == "false"
    assert sum("taken" in k for f in m.flows.values() for k in f.keys()) == 1


def test_an_early_end_sits_under_the_usual_way_with_its_name_beside_it(tmp_path):
    check = ("Check", {"links": [{"to": "end", "when": "the policy has lapsed"}]})
    m = draw(tmp_path, project(["Open", check, "Pay"]))
    assert m.line("the policy has lapsed") > m.line("Check") == m.line("Pay")


def test_the_system_is_over_its_box_and_who_does_it_under_it(tmp_path):
    m = draw(tmp_path, project([("Find", {"system": "SAP", "done_by": "Clerk"}),
                                ("File", {"system": "SAP", "done_by": "Clerk"})]))
    x, y, w, h = m.box[m.names["Find"]]
    labels = [b for i, b in m.box.items() if m.kind[i] == "textAnnotation"]
    assert len(labels) == 4, "each box has its own, also when they are the same"
    mid = [b for b in labels if abs((b[0] + b[2] // 2) - (x + w // 2)) <= 1]
    assert sorted(b[1] < y for b in mid) == [False, True]


def test_notes_files_and_exceptions_are_left_to_the_step_under_the_map(tmp_path):
    proj = project([("Find", {"exceptions": [{"when": "the system is down", "then": "wait"}]})],
                   analyst_notes=[{"note_id": "n", "step_id": "1-Find", "text": "ask Ana"}],
                   attachments=[{"attachment_id": "a", "step_id": "1-Find", "name": "form.pdf",
                                 "path": "attachments/form.pdf"}])
    m = draw(tmp_path, proj)
    assert "ask Ana" not in m.xml and "form.pdf" not in m.xml and "system is down" not in m.xml


def test_no_line_runs_through_a_box_or_a_label_and_no_two_boxes_meet(tmp_path):
    import mining
    inspect = ("Inspect", {"only_when": "the estimate is over 5,000"})
    read = ("Read the report", {"only_when": "the estimate is over 5,000"})
    pay = ("Pay", {"links": [{"to": "1-Open", "when": "the amount is wrong"},
                             {"to": "end", "when": "nothing is owed"}]})
    m = draw(tmp_path, project(
        [("Open", {"system": "SAP", "done_by": "Clerk"}), "Estimate", inspect, read, pay, "File", "Close"],
        ["Open", "Estimate", "Pay", "Close"],
        ["Open", "Call", "Estimate", "Pay", "File", "Close"]))
    boxes = list(m.box.items())
    for k, (i, a) in enumerate(boxes):
        for j, b in boxes[k + 1:]:
            assert not mining._overlap(a, b), (i, j)
    for fid, pts in m.route.items():
        ends = {m.flows[fid].get("sourceRef"), m.flows[fid].get("targetRef")}
        for i, b in boxes:
            if i not in ends and m.kind[i] != "textAnnotation":
                assert not any(mining._hits(b, p, q) for p, q in zip(pts, pts[1:])), (fid, i)


def test_a_sub_process_has_a_plane_of_its_own_in_the_same_layout(tmp_path):
    subs = [step(1, n, i) for i, n in enumerate(["Type it", "Save it"])]
    m_bytes = draw_map.draw(tmp_path, project([("Enter", {"sub_steps": subs}), "File"]))
    main, sub = Drawn(m_bytes, 0), Drawn(m_bytes, 1)
    assert main.kind[main.names["Enter"]] == "subProcess"
    assert sub.line("Type it") == sub.line("Save it")


def test_a_name_with_no_clear_place_widens_its_gap():
    sizes = {k: (124, 52) for k in "ab"}
    sizes["g"] = (36, 36)
    order = {"a": sizes["a"], "g": sizes["g"], "b": sizes["b"]}
    labels = {k: (124, 23) for k in "ab"}
    name = "a condition of several words that needs its place"
    lay = screen_map.lay_out(order, [("f1", "a", "g", "", (1, 1)), ("f2", "g", "b", name, (0, 1))],
                             gateways={"g"}, above=labels, below=labels)
    box = lay.names["f2"]
    drawn = [*lay.pos.values(), *lay.above.values(), *lay.below.values()]
    import mining
    assert not any(mining._overlap(box, b) for b in drawn)


def test_every_box_is_tall_enough_for_its_name():
    short, long_ = "Save", "Compare the invoice with the order, the delivery note and the price list"
    assert screen_map.box_size(short, False) == (screen_map.BOX_W, screen_map.BOX_H)
    assert screen_map.box_size(long_, False)[1] > screen_map.BOX_H
    assert screen_map.box_size(short, True)[1] > screen_map.BOX_H


def test_draw_map_writes_the_map_to_its_output_and_nothing_to_the_folder(tmp_path):
    proj = project(["Find", "File"])
    run = subprocess.run([sys.executable, str(HERE / "draw_map.py"), str(tmp_path)],
                         input=json.dumps(proj).encode("utf-8"), capture_output=True, timeout=60)
    assert run.returncode == 0, run.stderr
    assert Drawn(run.stdout).count("task") == 2
    assert list(tmp_path.iterdir()) == []


def test_draw_map_with_no_step_in_a_transaction_writes_nothing(tmp_path):
    assert draw_map.draw(tmp_path, {"annotations": {"steps": []}, "manifest": {}}) == b""


def test_draw_map_says_why_it_failed(tmp_path):
    run = subprocess.run([sys.executable, str(HERE / "draw_map.py"), str(tmp_path)],
                         input=b"not json", capture_output=True, timeout=60)
    assert run.returncode == 1 and b"JSONDecodeError" in run.stderr


def test_only_the_interactions_the_steps_name_are_read(tmp_path):
    lines = [{"event_id": "e1", "type": "interaction", "data": {"n": 1}},
             {"event_id": "e2", "type": "interaction", "data": {"n": 2}},
             {"event_id": "e3", "type": "window", "data": {}}]
    (tmp_path / "events.jsonl").write_text("\n".join(map(json.dumps, lines)) + "\nnot json, an interaction\n",
                                           encoding="utf-8")
    assert draw_map.read_interactions(tmp_path, {"e2", "e3"}) == {"e2": {"n": 2}}


def test_a_step_done_outside_every_system_has_no_hand_over_its_name(tmp_path):
    m = draw(tmp_path, project([("Call", {"state": "manually_authored"}), ("File", {"system": "SAP"})]))
    assert m.count("task") == 2 and m.count("manualTask") == 0
