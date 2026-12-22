"""The Document page and the Word file say the same (contract C30).

Both are written by pdd_export's section writers: into python-docx, and into
pdd_page.Page for the viewer. Here both are written from the same project and
read back as lines, in order; they must be equal. The one difference meant is
a place to write in: a gap Word prints as "[To be completed: ...]", and the
places Word leaves out while they are empty (a step's description, the
request, the exceptions field when a step has one)."""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
NORMALIZATION = HERE.parent
REPO = NORMALIZATION.parent
sys.path.insert(0, str(NORMALIZATION))

pytestmark = pytest.mark.skipif(importlib.util.find_spec("docx") is None, reason="python-docx not installed")

EXAMPLES = sorted((REPO / "sessions" / "example-aggregate").glob("sess-*"))
DEMO = REPO / "demo" / "Order to cash"
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154"
    "789c63f8ffff3f0005fe02fe0def46b80000000049454e44ae426082")


def _json(path):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def _project(folder):
    stats = _json(folder / "stats.json")
    return {"annotations": _json(folder / "annotations.json"), "manifest": _json(folder / "manifest.json"),
            "case_stats": stats.get("case_stats") or [], "app_names": (stats.get("meta") or {}).get("app_names")}


def _blocks(folder, project):
    import draw_page
    return draw_page.draw(folder, project)["blocks"]


def _page_lines(blocks):
    out = []
    for b in blocks:
        t = b["t"]
        if t == "title":
            out += [b["text"], "Process Definition Document"] if b["text"] else ["Process Definition Document"]
        elif t == "h" or t == "small":
            out.append(b["text"])
        elif t == "p":
            if b["style"] != "Subtitle":
                out.append("".join(r["text"] for r in b["runs"]))
        elif t in ("field", "desc"):
            lines = [x.rstrip() for x in b["text"].splitlines() if x.strip()]
            out += lines or ([f"[To be completed: {b['gap']}]"] if t == "field" else [])
        elif t == "kv":
            out += [f"{k} | {v}" for k, v, key in b["rows"] if v or not key]
        elif t == "table":
            out += [" | ".join(r) for r in [b["header"], *b["rows"]]]
        elif t == "attachments":
            out += [" | ".join(r) for r in [["Attachment", "File"], *b["rows"]]]
        elif t in ("map", "img"):
            out.append(f"<{b['alt']}>")
    return out


def _word_lines(path):
    from docx import Document
    from docx.table import Table
    doc = Document(str(path))
    out = []
    for item in doc.iter_inner_content():
        if isinstance(item, Table):
            out += [" | ".join(c.text for c in r.cells) for r in item.rows]
            continue
        pics = item._p.xpath(".//wp:docPr/@descr")
        out += [f"<{p}>" for p in pics] if pics else [item.text] if item.text else []
    return out


def _word(folder, project, tmp_path, maps):
    import pdd_export
    from draw_map import read_events, step_event_ids
    anno = project["annotations"]
    png = tmp_path / "m.png"
    png.write_bytes(PNG)
    manifest = tmp_path / "maps.json"
    manifest.write_text(json.dumps({"maps": [{"path": p, "png": str(png)} for p in maps]}), encoding="utf-8")
    out = tmp_path / "out.docx"
    pdd_export.write_pdd(
        out, session_folder=folder, annotations=anno, manifest=project["manifest"],
        stats={"case_stats": project["case_stats"], "meta": {"app_names": project["app_names"]}},
        events=read_events(folder, step_event_ids(anno.get("steps"), set())),
        map_images=manifest, map_file=False)
    return _word_lines(out)


def _same(folder, project, tmp_path):
    blocks = _blocks(folder, project)
    maps = [b["path"] for b in blocks if b["t"] == "map"]
    page, word = _page_lines(blocks), _word(folder, project, tmp_path, maps)
    assert page == word
    return blocks


@pytest.mark.parametrize("folder", [*EXAMPLES, DEMO], ids=lambda p: p.name)
def test_the_page_says_what_the_word_file_says(folder, tmp_path):
    blocks = _same(folder, _project(folder), tmp_path)
    assert blocks[0]["t"] == "title"


def test_every_document_field_is_a_place_on_the_page(tmp_path):
    project = _project(DEMO)
    fields = ["title", "request", "purpose", "scope", "trigger", "result", "contacts", "business_rules",
              "exceptions", "effort", "improvement", "notes"]
    for document in ({}, {k: f"Text of {k}\n\nand more" for k in fields}):
        project["annotations"]["document"] = document
        blocks = _same(DEMO, project, tmp_path)
        places = {b["key"]: b["text"] for b in blocks if b["t"] == "field"}
        places["title"] = blocks[0]["text"]
        places.update({key: v for b in blocks if b["t"] == "kv" for _k, v, key in b["rows"] if key})
        # Notes is a section only once it is written.
        assert set(places) == set(fields) - (set() if document else {"notes"})
        # The request the capture app recorded prints until one is written.
        expected = {k: document.get(k, "") for k in places}
        expected["request"] = document.get("request") or "Order entry at the sales desk (REQ-2026-101)"
        assert places == expected


def test_a_step_without_a_description_has_its_place_and_says_which_step(tmp_path):
    project = _project(DEMO)
    steps, left = [], list(project["annotations"]["steps"])
    while left:
        steps.append(left.pop())
        left += steps[-1].get("sub_steps") or []
    for st in steps:
        st["description"] = ""
        st.pop("library_activity", None)   # its description would print instead
    blocks = _same(DEMO, project, tmp_path)
    places = [b for b in blocks if b["t"] == "desc"]
    assert places and all(p["text"] == "" and p["own"] is False for p in places)
    ids = {st["step_id"] for st in steps}
    assert all(p["step"] in ids for p in places)
    headings = [b for b in blocks if b["t"] == "h" and b["level"] == 3]
    assert [h["step"] for h in headings] == [p["step"] for p in places]
    # Nothing after the steps is still counted to the last one.
    assert not any(b.get("step") for b in blocks[max(blocks.index(p) for p in places):] if b["t"] == "h")


def test_a_project_from_nothing_has_its_page(tmp_path):
    folder = tmp_path / "blank"
    folder.mkdir()
    project = {"annotations": {"steps": []}, "manifest": {"source": "blank"}, "app_names": None,
               "case_stats": [{"case_id": "all", "implicit": True, "start_ts": None, "end_ts": None}]}
    blocks = _same(folder, project, tmp_path)
    assert not any(b["t"] == "map" for b in blocks)


def test_the_program_prints_the_page_and_the_map_and_says_why_it_failed():
    run = lambda text: subprocess.run([sys.executable, str(NORMALIZATION / "draw_page.py"), str(DEMO)],
                                      input=text.encode("utf-8"), capture_output=True)
    done = run(json.dumps(_project(DEMO)))
    assert done.returncode == 0, done.stderr
    page = json.loads(done.stdout.decode("utf-8"))
    assert page["blocks"] and "<bpmn:process" in page["map"]
    failed = run("not json")
    assert failed.returncode == 1 and b"JSONDecodeError" in failed.stderr and not failed.stdout


def test_an_edited_map_chosen_for_the_document_is_named(tmp_path):
    project = _project(DEMO)
    import draw_page
    # A hand-off opened to read is its version, as its Word file says.
    versioned = draw_page.draw(DEMO, {**project, "handoff": 1})["blocks"]
    said = [row[1] for b in versioned if b["t"] == "kv" for row in b["rows"] if row[0] == "Version"]
    assert said and said[0].startswith("Version 1, handed off ")
    page = draw_page.draw(DEMO, {**project, "as_is": True, "to_be": True})
    which = [b["which"] for b in page["blocks"] if b["t"] == "map"]
    assert which[0] == "as_is" and which[-1] == "to_be"
