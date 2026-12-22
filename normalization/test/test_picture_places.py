"""Where on a screenshot the work was (contract C32), and the part of it the
Word file shows."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from picture_places import picture_places  # noqa: E402

SCREEN = [0, 0, 2000, 1000]
FORM = "New order"


def _act(rect, press=None, title=FORM, kind="value_changed"):
    return {"type": "interaction", "data": {"kind": kind, "window_title": title, "rect": rect, "press": press}}


def _shot(path="s.jpg", **data):
    return {"type": "system", "data": {"kind": "screenshot", "path": path, "screen": SCREEN, **data}}


def _px(part):
    return [round(v * (2000 if i % 2 == 0 else 1000)) for i, v in enumerate(part)]


def test_the_part_holds_the_fields_and_the_button_and_marks_the_button():
    events = [_act([300, 200, 200, 30]), _act([310, 620, 80, 30], press=5, kind="invoked"),
              _shot(press=5, at=[310, 620, 80, 30], window=SCREEN)]
    place = picture_places(events)["s.jpg"]
    assert place["size"] == [2000, 1000]
    assert _px(place["mark"]) == [310, 620, 390, 650]
    left, top, right, bottom = _px(place["crop"])
    assert left <= 260 and top <= 160 and right >= 540 and bottom >= 690
    assert right - left >= 760 and bottom - top >= 460
    assert 1.25 <= (right - left) / (bottom - top) <= 2.1
    assert left >= 0 and top >= 0


def test_a_click_in_a_corner_stays_in_the_window():
    window = [1000, 100, 900, 800]
    events = [_act([1010, 110, 40, 20], press=5, kind="invoked"), _shot(press=5, at=[1010, 110, 40, 20], window=window)]
    left, top, right, bottom = _px(picture_places(events)["s.jpg"]["crop"])
    assert (left, top) == (1000, 100) and right <= 1900 and bottom <= 900


def test_only_the_work_since_the_last_button_on_that_screen_counts():
    first = [_act([1700, 900, 100, 30]), _act([10, 10, 40, 20], press=1, kind="invoked"),
             _shot("a.jpg", press=1, at=[10, 10, 40, 20], window=SCREEN)]
    other = [_act([1800, 20, 100, 30], title="Mail")]
    then = [_act([100, 100, 40, 20], press=2, kind="invoked"), _shot("b.jpg", press=2, at=[100, 100, 40, 20], window=SCREEN)]
    places = picture_places(first + other + then)
    # The first one's work reaches from corner to corner: shown whole, marked.
    assert "crop" not in places["a.jpg"] and _px(places["a.jpg"]["mark"]) == [10, 10, 50, 30]
    left, top, right, bottom = _px(places["b.jpg"]["crop"])
    assert right - left <= 1000 and bottom - top <= 500


def test_a_picture_written_before_its_click_counts_the_click_once():
    at = [1700, 900, 100, 30]
    events = [_shot("a.jpg", press=1, at=at, window=SCREEN), _act(at, press=1, kind="invoked"),
              _shot("b.jpg", press=2, at=[10, 10, 40, 20], window=SCREEN), _act([10, 10, 40, 20], press=2, kind="invoked")]
    left, _t, right, _b = _px(picture_places(events)["b.jpg"]["crop"])
    assert left == 0 and right < 1000


def test_a_picture_without_a_click_is_cut_to_a_window_that_is_part_of_the_screen():
    assert _px(picture_places([_shot(window=[200, 100, 1000, 700])])["s.jpg"]["crop"]) == [200, 100, 1200, 800]
    assert picture_places([_shot(window=[0, 0, 2000, 960])]) == {}


def test_a_recording_from_before_has_no_places():
    assert picture_places([{"type": "system", "data": {"kind": "screenshot", "path": "s.jpg"}}, _act(None)]) == {}


docx = pytest.mark.skipif(importlib.util.find_spec("docx") is None, reason="python-docx not installed")
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154"
    "789c63f8ffff3f0005fe02fe0def46b80000000049454e44ae426082")


@docx
def test_word_shows_the_part_and_marks_the_click(tmp_path):
    from docx import Document
    import word_picture

    (tmp_path / "s.png").write_bytes(PNG)
    doc = Document()
    place = {"size": [2000, 1000], "crop": [0.1, 0.2, 0.6, 0.7], "mark": [0.2, 0.6, 0.25, 0.65]}
    word_picture.add_part(doc, str(tmp_path / "s.png"), place, "Screenshot of step 3", 6.0, 4.2)
    word_picture.add_part(doc, str(tmp_path / "s.png"), {"size": [2000, 1000], "crop": [0, 0, 0.5, 1]}, "Another", 6.0, 4.2)
    doc.save(tmp_path / "out.docx")
    xml = Document(tmp_path / "out.docx").element.xml
    assert '<a:srcRect l="10000" t="20000" r="40000" b="30000"/>' in xml
    assert xml.count("<wps:wsp>") == 1 and xml.count("<mc:Fallback>") == 1
    assert 'descr="Screenshot of step 3"' in xml
    # 1000 by 500 px at 6 inches wide; the second, 1000 by 1000, by its height.
    assert f'<wp:extent cx="{6 * 914400}" cy="{3 * 914400}"/>' in xml
    assert f'<wp:extent cx="{round(4.2 * 914400)}" cy="{round(4.2 * 914400)}"/>' in xml


def test_the_mark_stays_inside_the_part():
    import word_picture

    x, y, w, h = word_picture._mark_box([0, 0, 0.02, 0.02], [0, 0, 0.5, 0.5], 1000000, 500000)
    assert x >= 0 and y >= 0 and x + w <= 1000000 and y + h <= 500000 and w > 0 and h > 0
