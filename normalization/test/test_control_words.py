"""What was under each click (contract C32): the words an action is told in,
and what the drafting makes of them. The rules are pinned with the viewer's
by shared/control-words-golden.json. stdlib only."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE))

import control_words  # noqa: E402
from app_names import page_systems  # noqa: E402
from recorder_noise import placeholder  # noqa: E402
from step_suggest import auto_suggest_steps  # noqa: E402
from test_step_drafting import _ev, _ts  # noqa: E402

CASES = json.loads((HERE.parent.parent / "shared" / "control-words-golden.json").read_text(encoding="utf-8"))["cases"]


@pytest.mark.parametrize("case", CASES, ids=[c["why"] for c in CASES])
def test_the_shared_golden(case):
    data = case["data"]
    assert control_words.field_name(data) == case["field"]
    assert control_words.choice(data) == (tuple(case["choice"]) if case["choice"] else None)
    assert control_words.phrase(data) == case["phrase"]


def _drafts(events):
    return sorted(auto_suggest_steps(events, session_id="s1"), key=lambda s: s["time_range"]["start"])


def _status(row="SO-48213", press=1000, case="run-1", at=1.0, eid="a"):
    """A status changed in a grid: the cell, the choice in its list, Save."""
    return [
        _ev(eid + "1", at, "invoked", ct="DataItem", name="Open", column="Status", row=row, press=press, case=case),
        _ev(eid + "2", at + 1, "invoked", ct="ListItem", name="Done", chosen_for="Status", row=row, press=press + 1, case=case),
        _ev(eid + "3", at + 2, "invoked", ct="Button", aid="save", name="Save", press=press + 2, case=case),
    ]


def test_a_status_changed_in_a_grid_is_one_step_named_by_it():
    steps = _drafts(_status())
    assert [s["name"] for s in steps] == ["Enter Status"]
    assert steps[0]["description"] == 'Clicked Status (SO-48213). Chose "Done" for Status (SO-48213). Clicked Save.'


def test_an_entry_of_a_menu_a_field_opened_ends_no_step():
    events = [
        _ev("a", 1, "invoked", ct="MenuItem", name="Express", chosen_for="Priority", press=1),
        _ev("b", 2, "invoked", ct="Button", name="Save", press=2),
    ]
    assert [len(s["evidence"]["interaction_event_ids"]) for s in _drafts(events)] == [2]


def test_a_tile_the_user_clicked_ends_a_step_and_a_cell_does_not():
    tile = _ev("a", 1, "invoked", ct="Group", name="Orders", name_from="inside", press=1, seen_by="pointer")
    after = _ev("b", 2, "value_changed", name="Note", value="n")
    assert [s["name"] for s in _drafts([tile, after])] == ["CRM - Orders: Orders", "CRM - Orders"]
    # A recording from before says nothing about a press: it reads as it did.
    old = _ev("a", 1, "invoked", ct="Group", name="Orders")
    assert len(_drafts([old, after])) == 1
    cell = _ev("a", 1, "invoked", ct="Custom", name="Open", column="Status", row="SO-1", press=1)
    assert len(_drafts([cell, after])) == 1


def test_the_link_that_names_its_row_opens_a_record():
    link = _ev("a", 1, "invoked", ct="Hyperlink", name="Contoso Ltd", column="Customer", row="Contoso Ltd", press=1)
    step = _drafts([link])[0]
    assert step["name"] == "CRM - Orders: Open a record" and "Contoso" not in step["draft_key"]
    other = _ev("a", 1, "invoked", ct="Hyperlink", name="Edit", column="Actions", row="Contoso Ltd", press=1)
    step = _drafts([other])[0]
    assert step["name"] == "CRM - Orders: Edit"
    assert step["description"] == "Followed Edit (Contoso Ltd)."


def test_a_value_typed_into_a_cell_is_its_columns():
    events = [
        _ev("a", 1, "value_changed", ct="DataItem", name="C2", value="Done", column="Status", row="SO-1"),
        _ev("b", 2, "invoked", ct="Button", name="Save"),
    ]
    step = _drafts(events)[0]
    assert step["name"] == "Enter Status"
    assert step["description"] == 'Entered "Done" into Status (SO-1). Clicked Save.'


def _shot(sec, name, press=None):
    data = {"kind": "screenshot", "path": f"screenshots/{name}.jpg", "case_ids": ["run-1"]}
    if press is not None:
        data["press"] = press
    return {"event_id": name, "type": "system", "timestamp": _ts(sec), "session_id": "s1", "data": data}


def test_the_picture_of_the_click_that_ended_a_step_comes_first_in_it():
    # Save goes down at 3.0; the next step's first action comes at once.
    events = _status() + [_shot(1.5, "every5"), _shot(3.0, "save", 1002),
                          _ev("n", 3.0, "invoked", ct="Button", name="Close", press=1003), _shot(3.0, "close", 1003)]
    refs = [s["evidence"]["screenshot_refs"] for s in _drafts(events)]
    assert refs == [["screenshots/save.jpg", "screenshots/every5.jpg"], ["screenshots/close.jpg"]]


def test_a_picture_whose_click_is_in_no_step_goes_by_its_time():
    refs = [s["evidence"]["screenshot_refs"] for s in _drafts(_status() + [_shot(1.5, "lost", 77)])]
    assert refs == [["screenshots/lost.jpg"]]


def test_a_hint_read_back_as_the_value_is_no_value():
    ev = _ev("a", 1, "value_changed", name="Due date", hint="MM-DD-YYYY", value="MM-DD-YYYY", value_source="text_pattern")
    assert placeholder(ev) is True
    ev["data"]["value"] = "02-10-2026"
    assert placeholder(ev) is False


def test_a_page_is_named_by_the_address_its_own_events_carry():
    at = "https://acme.quickbase.com/nav/app/table"
    events = [_ev("a", 1, "invoked", ct="Button", name="Save", window="Work list - Google Chrome", proc="chrome.exe", url=at)]
    assert list(page_systems(events).values()) == ["Quickbase"]
