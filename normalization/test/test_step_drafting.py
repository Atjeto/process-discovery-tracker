"""The drafting rule (contract C1) and the session's own names (C4).

A drafted step is a stretch of consecutive interactions on one screen within a
run. It ends at a commit interaction (inclusive), at the first interaction on
a different screen (exclusive), or at the end of the run. Every draft carries
`draft_key`, `name_source` and `end_reason`; names and keys never carry a
typed value. stdlib only, so this module runs under a bare pytest too.

Run with:
    pytest normalization/test/test_step_drafting.py
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from step_suggest import (  # noqa: E402
    _merge_steps, auto_suggest_steps, draft_summary,
)

T0 = datetime(2026, 9, 23, 9, 0, 0, tzinfo=timezone.utc)


def _ts(sec: float) -> str:
    return (T0 + timedelta(seconds=sec)).isoformat().replace("+00:00", "Z")


def _ev(eid, sec, kind, *, ct="Edit", aid="", name="", cls="",
        window="CRM - Orders", proc="crm.exe", value=None, case="run-1", **extra):
    """One interaction event. `case=None` puts it outside any run."""
    data = {"kind": kind, "control_type": ct, "automation_id": aid,
            "name": name, "class_name": cls, "window_title": window,
            "process_name": proc, "case_ids": [case] if case else []}
    if value is not None:
        data["value"] = value
    data.update(extra)
    return {"event_id": eid, "type": "interaction", "timestamp": _ts(sec),
            "session_id": "s1", "data": data}


def _ids(step):
    return step["evidence"]["interaction_event_ids"]


def _by_start(steps):
    return sorted(steps, key=lambda s: s["time_range"]["start"])


# --- (a) commit, (b) screen change, (c) run end ------------------------------

def test_a_commit_ends_its_step_and_belongs_to_it():
    events = [
        _ev("e1", 1, "value_changed", aid="customer", name="Customer", value="C-1"),
        _ev("e2", 2, "invoked", ct="Button", aid="find", name="Find"),
        _ev("e3", 3, "value_changed", aid="note", name="Note", value="n"),
        _ev("e4", 4, "invoked", ct="MenuItem", aid="save", name="Save"),
    ]
    steps = _by_start(auto_suggest_steps(events, session_id="s1"))
    assert [_ids(s) for s in steps] == [["e1", "e2"], ["e3", "e4"]]
    assert [s["end_reason"] for s in steps] == ["commit", "commit"]


def test_every_commit_control_type_ends_a_step():
    for i, ct in enumerate(("Button", "SplitButton", "MenuItem", "Hyperlink")):
        events = [
            _ev("a", 1, "value_changed", aid="f", name="Field", value="x"),
            _ev("b", 2, "invoked", ct=ct, aid=f"c{i}", name="Go"),
            _ev("c", 3, "value_changed", aid="f", name="Field", value="y"),
        ]
        steps = _by_start(auto_suggest_steps(events))
        assert [_ids(s) for s in steps] == [["a", "b"], ["c"]], ct


def test_a_screen_change_ends_the_step_before_the_new_screen():
    events = [
        _ev("e1", 1, "value_changed", aid="a", name="A", value="1"),
        _ev("e2", 2, "selection_changed", ct="ComboBox", aid="b", name="B"),
        _ev("e3", 3, "value_changed", aid="c", name="C", value="2",
            window="CRM - Customers"),
        _ev("e4", 4, "value_changed", aid="d", name="D", value="3",
            window="CRM - Customers"),
    ]
    steps = _by_start(auto_suggest_steps(events))
    assert [_ids(s) for s in steps] == [["e1", "e2"], ["e3", "e4"]]
    assert [s["end_reason"] for s in steps] == ["screen_change", "run_end"]


def test_a_screen_belongs_to_its_app():
    """The same window title in another process is another screen."""
    events = [
        _ev("e1", 1, "value_changed", aid="a", name="A", value="1", proc="crm.exe"),
        _ev("e2", 2, "value_changed", aid="b", name="B", value="2", proc="erp.exe"),
    ]
    steps = _by_start(auto_suggest_steps(events))
    assert [_ids(s) for s in steps] == [["e1"], ["e2"]]


def test_the_end_of_the_run_closes_the_last_step():
    events = [
        _ev("e1", 1, "value_changed", aid="a", name="A", value="1"),
        _ev("e2", 2, "invoked", ct="ListItem", aid="row", name="Row"),
    ]
    steps = auto_suggest_steps(events)
    assert [_ids(s) for s in steps] == [["e1", "e2"]]
    assert steps[0]["end_reason"] == "run_end"


def test_a_draft_says_why_it_ended_in_its_end_reason_only():
    """The end_reason says why the rule ended a draft; the viewer words it
    (step-facts.js endsAt). The sentence the pipeline once wrote beside it
    (suggestion_reason) had no reader and is no longer written (lane FX1)."""
    events = [
        _ev("e1", 1, "value_changed", aid="a", name="A", value="1"),
        _ev("e2", 2, "invoked", ct="Button", aid="find", name="Find"),
        _ev("e3", 3, "value_changed", aid="a", name="A", value="2"),
        _ev("e4", 4, "value_changed", aid="b", name="B", value="3", window="CRM - Home"),
        _ev("o1", 5, "value_changed", aid="c", name="C", value="4", case=None),
    ]
    drafts = auto_suggest_steps(events)
    reasons = {tuple(_ids(s)): s["end_reason"] for s in drafts}
    assert reasons == {("e1", "e2"): "commit", ("e3",): "screen_change",
                       ("e4",): "run_end", ("o1",): "run_end"}
    assert not any("suggestion_reason" in s for s in drafts)


def test_a_single_interaction_is_a_step_and_nothing_is_dropped():
    """The old min-size rule is gone: every filtered interaction lands in
    exactly one draft."""
    events = [
        _ev("e1", 1, "invoked", ct="Button", aid="ok", name="OK"),
        _ev("e2", 2, "focus_changed", aid="x", name="X", window="CRM - Home"),
        _ev("e3", 3, "value_changed", aid="y", name="Y", value="v"),
    ]
    steps = auto_suggest_steps(events)
    landed = sorted(eid for s in steps for eid in _ids(s))
    assert landed == ["e1", "e2", "e3"]
    assert len(steps) == 3


# --- the vocab completion flag and the substring guard ----------------------

def test_the_vocab_completion_flag_ends_a_step_on_any_control():
    """`vocab_semantics.completion: true` ends the step even on a control that
    is not a commit type (here a typed field). Control: the same events
    without the flag stay one step."""
    flagged = [
        _ev("e1", 1, "value_changed", aid="amount", name="Amount", value="10",
            vocab_semantics={"completion": True}),
        _ev("e2", 2, "value_changed", aid="note", name="Note", value="n"),
    ]
    steps = _by_start(auto_suggest_steps(flagged))
    assert [_ids(s) for s in steps] == [["e1"], ["e2"]]
    assert steps[0]["end_reason"] == "commit"
    plain = [dict(e, data={k: v for k, v in e["data"].items()
                           if k != "vocab_semantics"}) for e in flagged]
    assert [_ids(s) for s in auto_suggest_steps(plain)] == [["e1", "e2"]]


def test_only_the_boolean_completion_flag_counts():
    for truthy in ("true", 1, "yes"):
        events = [
            _ev("e1", 1, "invoked", ct="Custom", aid="post", name="Post",
                vocab_semantics={"completion": truthy}),
            _ev("e2", 2, "value_changed", aid="n", name="N", value="v"),
        ]
        assert [_ids(s) for s in auto_suggest_steps(events)] == [["e1", "e2"]], truthy


def test_a_completion_word_inside_a_name_does_not_end_a_step():
    """The old rule matched words inside names, so "Lookup" and "Booking"
    ("ok") or "Save as draft" ended a step. Only the control type and the
    boolean flag count now; none of these is a commit-type control."""
    events = [
        _ev("e1", 1, "invoked", ct="ListItem", aid="l", name="Lookup"),
        _ev("e2", 2, "invoked", ct="TreeItem", aid="b", name="Booking"),
        _ev("e3", 3, "invoked", ct="Custom", aid="d", name="Save as draft",
            meaningful_name="Submit and close"),
        _ev("e4", 4, "selection_changed", ct="TabItem", aid="t", name="Done"),
        _ev("e5", 5, "toggle_changed", ct="CheckBox", aid="c", name="OK to send"),
        _ev("e6", 6, "value_changed", aid="s", name="Search", value="x"),
    ]
    steps = auto_suggest_steps(events)
    assert [_ids(s) for s in steps] == [["e1", "e2", "e3", "e4", "e5", "e6"]]
    assert steps[0]["end_reason"] == "run_end"


# --- runs and out-of-run interactions ---------------------------------------

def test_interactions_outside_any_run_are_drafted_with_case_id_none():
    events = [
        _ev("o1", 1, "value_changed", aid="a", name="A", value="1", case=None),
        _ev("o2", 2, "invoked", ct="Button", aid="go", name="Go", case=None),
        _ev("r1", 3, "value_changed", aid="a", name="A", value="2", case="run-1"),
        _ev("o3", 4, "value_changed", aid="a", name="A", value="3", case=None),
    ]
    steps = auto_suggest_steps(events)
    by_case = {}
    for s in steps:
        by_case.setdefault(s["case_id"], []).append(_ids(s))
    assert by_case == {None: [["o1", "o2"], ["o3"]], "run-1": [["r1"]]}
    out_of_run_end = [s for s in steps if s["case_id"] is None and _ids(s) == ["o3"]]
    assert out_of_run_end[0]["end_reason"] == "run_end"


def test_a_nested_run_is_drafted_under_its_outermost_run():
    events = [_ev("e1", 1, "value_changed", aid="a", name="A", value="1",
                  case=None, case_ids=["inner", "outer"])]
    assert auto_suggest_steps(events)[0]["case_id"] == "outer"


# --- draft_key, default names, name_source ----------------------------------

def test_draft_key_and_default_name_of_a_commit_step():
    events = [
        _ev("e1", 1, "value_changed", aid="c", name="Customer", value="C-1",
            window="Order #10900 - CRM", proc="CRM.EXE"),
        _ev("e2", 2, "invoked", ct="Button", aid="find-btn", name="Find",
            window="Order #10900 - CRM", proc="CRM.EXE"),
    ]
    step = auto_suggest_steps(events)[0]
    # app lowercased and .exe stripped; screen value-free; commit = type:aid
    assert step["draft_key"] == "crm|Order - CRM|Button:find-btn"
    assert step["name"] == "Search by Customer"
    assert step["name_source"] == "draft"
    assert step["state"] == "auto_suggested"


def test_draft_key_of_a_visit_step():
    events = [_ev("e1", 1, "value_changed", aid="c", name="Customer", value="x")]
    step = auto_suggest_steps(events)[0]
    assert step["draft_key"] == "crm|CRM - Orders|(visit)"
    assert step["name"] == "CRM - Orders"


def test_commit_identity_falls_back_from_automation_id_to_name_to_class_name():
    def key_of(**fields):
        ev = _ev("e1", 1, "invoked", ct="Button", **fields)
        return auto_suggest_steps([ev])[0]["draft_key"]
    assert key_of(aid="save-btn", name="Save", cls="btn") == "crm|CRM - Orders|Button:save-btn"
    assert key_of(aid="", name="Save", cls="btn") == "crm|CRM - Orders|Button:Save"
    assert key_of(aid="", name="", cls="btn-primary") == "crm|CRM - Orders|Button:btn-primary"
    # Lane LF-PIPE (#2): a click without identity ends no step as a commit
    # named after nothing; its step is a visit of its screen.
    assert key_of(aid="", name="", cls="") == "crm|CRM - Orders|(visit)"


def test_the_vocab_screen_id_and_meaningful_name_win():
    events = [_ev("e1", 1, "invoked", ct="Button", aid="b1", name="Btn1",
                  window="SAP Easy Access (VA01)", proc="saplogon.exe",
                  screen_id="va01", meaningful_name="Create sales order")]
    step = auto_suggest_steps(events)[0]
    assert step["draft_key"] == "saplogon|va01|Button:b1"
    assert step["name"] == "va01: Create sales order"


def test_a_record_value_in_the_commit_control_stays_out_of_the_name_and_key():
    """A commit control identified by a record value (a list link whose text
    is the incident number, an automation_id with the record in it) used to
    put the value into the draft name and the draft_key, so every run got a
    key of its own. The shared screen-label value rules now strip it, and a
    rung that is nothing but a value falls through to the next rung: two runs
    that open different records share one key and one value-free name, "Open
    a record" for a link named by the record's number alone (lane LF-PIPE)."""
    window = "Incidents | ServiceNow"
    screen_key = "chrome|Incidents | ServiceNow|"
    variants = {
        "the link text is the record": (
            {"aid": "", "name": "INC0010010"}, {"aid": "", "name": "INC0010011"},
            screen_key + "Hyperlink:?", window + ": Open a record", "?"),
        "the link name embeds the record": (
            {"aid": "", "name": "Open record: INC0010010"},
            {"aid": "", "name": "Open record: INC0010011"},
            screen_key + "Hyperlink:Open record", window + ": Open record", "name"),
        "the automation_id embeds the record": (
            {"aid": "incident-INC0010010", "name": "INC0010010"},
            {"aid": "incident-INC0010011", "name": "INC0010011"},
            screen_key + "Hyperlink:incident", window + ": Open a record", "automation_id"),
        "all-value rungs fall through to the class name": (
            {"aid": "INC0010010", "name": "INC0010010", "cls": "linked formlink"},
            {"aid": "INC0010011", "name": "INC0010011", "cls": "linked formlink"},
            screen_key + "Hyperlink:linked formlink", window + ": Open a record", "class_name"),
    }
    for label, (first, second, key, name, rung) in variants.items():
        events = [
            _ev("a1", 1, "value_changed", aid="q", name="Search", value="printer",
                window=window, proc="chrome.exe", case="run-1"),
            _ev("a2", 2, "invoked", ct="Hyperlink", window=window, proc="chrome.exe",
                case="run-1", **first),
            _ev("b1", 11, "value_changed", aid="q", name="Search", value="scanner",
                window=window, proc="chrome.exe", case="run-2"),
            _ev("b2", 12, "invoked", ct="Hyperlink", window=window, proc="chrome.exe",
                case="run-2", **second),
        ]
        drafts = auto_suggest_steps(events)
        merged = _merge_steps([], drafts)
        assert [d["case_id"] for d in merged] == ["run-1", "run-2"], label
        assert [d["draft_key"] for d in merged] == [key, key], label
        assert [d["name"] for d in merged] == [name, name], label
        for d in merged:
            for field in ("name", "draft_key", "process_label"):
                assert "INC00100" not in d[field], (label, field)
        by_id = {e["event_id"]: e for e in events}
        identity = draft_summary(drafts, {}, by_id)["commit_identity"]
        assert identity[rung] == 2, (label, identity)


def test_names_keys_and_reasons_never_carry_a_typed_value():
    """The old names embedded the value ("Find - <value>", "Enter <value> in
    Customer"). The typed value below reaches the step (its description
    narrates it, so the fixture is not vacuous) but never a name, a key or a
    process label."""
    secret = "Quux-4711-ZEBRA-typed"
    events = [
        _ev("e1", 1, "value_changed", aid="customer", name="Customer", value=secret),
        _ev("e2", 2, "invoked", ct="Button", aid="find", name="Find"),
        _ev("e3", 3, "value_changed", aid="note", name="Note", value=secret),
        _ev("e4", 4, "value_changed", aid="x", name="X", value=secret,
            window="CRM - Customers"),
    ]
    steps = _merge_steps([], auto_suggest_steps(events))
    assert len(steps) == 3
    assert any(secret in s["description"] for s in steps)
    for s in steps:
        for field in ("name", "draft_key", "process_label"):
            assert secret not in s[field], f"typed value leaked into {field}"


def test_a_session_name_replaces_the_default_and_sets_name_source():
    events = [
        _ev("e1", 1, "value_changed", aid="customer", name="Customer", value="C-1"),
        _ev("e2", 2, "invoked", ct="Button", aid="find", name="Find"),
        _ev("e3", 3, "value_changed", aid="note", name="Note", value="n"),
    ]
    named = {"crm|CRM - Orders|Button:find": "Look up the customer"}
    steps = _by_start(auto_suggest_steps(events, session_names=named))
    assert [s["name"] for s in steps] == ["Look up the customer", "CRM - Orders"]
    assert [s["name_source"] for s in steps] == ["remembered", "draft"]
    assert steps[0]["draft_key"] == "crm|CRM - Orders|Button:find"


def test_a_step_with_a_draft_key_is_its_own_process_label_in_every_state():
    """The rule-based strip would cut "Salesforce - Order: Save order" at its
    " - " to "Salesforce". A step that carries a draft_key is its own label in
    every state: a draft, a confirmed draft, an edited draft whose name is
    still the drafted one (it used to get "Salesforce", so it split from its
    identical drafts in the step map and the repeat counts), an edited draft
    the analyst renamed (the analyst's name for that key, C4) and a hidden
    draft. A step without a draft_key keeps the rule-based strip."""
    events = [_ev("e1", 1, "invoked", ct="Button", aid="save", name="Save order",
                  window="Salesforce - Order #10900", proc="chrome.exe")]
    draft = _merge_steps([], auto_suggest_steps(events))[0]
    assert draft["name"] == "Salesforce - Order: Save order"
    assert draft["process_label"] == "Salesforce - Order: Save order"
    kept = [
        dict(draft, step_id="confirmed", state="confirmed"),
        dict(draft, step_id="edited", state="edited"),     # only the description changed
        dict(draft, step_id="renamed", state="edited", name="Save the order - ORD-1"),
        dict(draft, step_id="hidden", state="hidden"),
        {"step_id": "manual", "state": "manually_authored",
         "name": "Save the order - ORD-1"},                  # no draft_key
    ]
    labels = {s["step_id"]: s["process_label"] for s in _merge_steps(kept, [])}
    assert labels == {
        "confirmed": "Salesforce - Order: Save order",
        "edited": "Salesforce - Order: Save order",
        "renamed": "Save the order - ORD-1",
        "hidden": "Salesforce - Order: Save order",
        "manual": "Save the order",
    }


def test_every_screenshot_goes_to_the_step_that_holds_it_else_the_step_it_precedes():
    """Lane LF-PIPE (#10): a screenshot goes to the step whose time range
    holds it; one taken between steps (a transaction's first screenshot
    comes a moment before its first action; the SME's own, taken by hand)
    to the step it precedes; one taken after every step to the last."""
    def shot(eid, sec, path, kind="screenshot"):
        return {"event_id": eid, "type": "system", "timestamp": _ts(sec),
                "data": {"kind": kind, "path": path}}
    events = [
        shot("s0", 0.5, "screenshots/before.jpg"),
        _ev("e1", 1, "value_changed", aid="a", name="A", value="1"),
        shot("s1", 1.5, "screenshots/inside.jpg"),
        _ev("e2", 2, "invoked", ct="Button", aid="go", name="Go"),
        shot("s2", 2.0, "screenshots/at-end.jpg"),
        shot("s3", 2.5, "screenshots/by-hand.jpg", kind="screenshot_manual"),
        _ev("e3", 3, "value_changed", aid="a", name="A", value="2"),
        shot("s4", 9.0, "screenshots/after.jpg"),
    ]
    steps = _by_start(auto_suggest_steps(events))
    assert steps[0]["evidence"]["screenshot_refs"] == [
        "screenshots/before.jpg", "screenshots/inside.jpg", "screenshots/at-end.jpg"]
    assert steps[1]["evidence"]["screenshot_refs"] == [
        "screenshots/by-hand.jpg", "screenshots/after.jpg"]
    # A screenshot inside a stretch left out of the analysis goes to none.
    left_out = [{"start": _ts(0.4), "end": _ts(0.6)}]
    steps = _by_start(auto_suggest_steps(events, excluded_ranges=left_out))
    assert "screenshots/before.jpg" not in steps[0]["evidence"]["screenshot_refs"]


# --- re-analysis: preserved one-interaction steps are not re-drafted ---------

def test_a_hidden_one_interaction_step_is_not_re_drafted():
    """A zero-length draft (one interaction) used to escape the overlap drop,
    so re-analysis put a fresh draft back next to the step the analyst hid
    or confirmed."""
    events = [
        _ev("e1", 1, "value_changed", aid="a", name="A", value="1"),
        _ev("e2", 2, "invoked", ct="Button", aid="find", name="Find"),
        _ev("e3", 3, "invoked", ct="Button", aid="save", name="Save"),
    ]
    first = _merge_steps([], auto_suggest_steps(events))
    save = next(s for s in first if _ids(s) == ["e3"])
    save["state"] = "hidden"
    again = _merge_steps(first, auto_suggest_steps(events))
    covering_e3 = [s for s in again if "e3" in _ids(s)]
    assert [s["state"] for s in covering_e3] == ["hidden"]
    assert len(again) == 2


def test_a_one_interaction_draft_touching_an_analyst_step_boundary_is_kept():
    """Only the analyst step's own interactions (or its interior) suppress a
    zero-length draft; a draft on the boundary timestamp with another
    interaction is a different step."""
    events = [
        _ev("e1", 1, "value_changed", aid="a", name="A", value="1"),
        _ev("e2", 2, "invoked", ct="MenuItem", aid="check", name="Check"),
        _ev("e3", 2, "invoked", ct="Button", aid="create", name="Create"),
    ]
    first = _merge_steps([], auto_suggest_steps(events))
    check = next(s for s in first if _ids(s) == ["e1", "e2"])
    check["state"] = "confirmed"
    again = _merge_steps(first, auto_suggest_steps(events))
    create = [s for s in again if _ids(s) == ["e3"]]
    assert len(create) == 1 and create[0]["state"] == "auto_suggested"
    assert len(again) == 2


# --- draft_summary: numbers only ---------------------------------------------

def test_draft_summary_is_numbers_only_in_run_order():
    events = [
        _ev("b1", 20, "value_changed", aid="a", name="Alpha field", value="VALUE-9", case="run-b"),
        _ev("b2", 21, "invoked", ct="Button", aid="", name="Send it", case="run-b"),
        _ev("a1", 1, "value_changed", aid="a", name="Alpha field", value="VALUE-9", case="run-a"),
        _ev("a2", 2, "invoked", ct="Button", aid="go", name="Go", case="run-a"),
        _ev("a3", 3, "invoked", ct="Hyperlink", aid="", name="", cls="lnk", case="run-a"),
        _ev("a4", 4, "value_changed", aid="n", name="N", value="x", case="run-a",
            window="CRM - Customers"),
        # A button named by nothing but a record number: a commit whose
        # value-free identity is "?" (a click with no identity at all ends
        # no step, lane LF-PIPE).
        _ev("o1", 30, "invoked", ct="Button", aid="", name="INC0010010", case=None),
    ]
    cases = {
        "run-b": {"case_id": "run-b", "parent_case_id": None, "start_ts": _ts(19)},
        "run-a": {"case_id": "run-a", "parent_case_id": None, "start_ts": _ts(0)},
        "child": {"case_id": "child", "parent_case_id": "run-a", "start_ts": _ts(1)},
        "run-c": {"case_id": "run-c", "parent_case_id": None, "start_ts": _ts(40)},
    }
    drafts = auto_suggest_steps(events, session_names={
        "crm|CRM - Orders|Button:go": "Go on"})
    by_id = {e["event_id"]: e for e in events}
    summary = draft_summary(drafts, cases, by_id)
    assert summary == {
        "runs": 3,
        "steps_per_run": [3, 1, 0],
        "out_of_run_steps": 1,
        "end_reason": {"commit": 4, "screen_change": 0, "run_end": 1},
        "name_source": {"remembered": 1, "draft": 4},
        "commit_identity": {"automation_id": 1, "name": 1, "class_name": 1, "?": 1},
    }

    def leaves(x):
        if isinstance(x, dict):
            for v in x.values():
                yield from leaves(v)
        elif isinstance(x, list):
            for v in x:
                yield from leaves(v)
        else:
            yield x
    assert all(type(v) is int for v in leaves(summary))
    text = json.dumps(summary)
    for word in ("Alpha", "VALUE-9", "Send", "Go on", "CRM", "run-a"):
        assert word not in text


def test_a_step_with_nothing_to_narrate_says_actions_and_the_old_wording_still_reads_as_drafted():
    """Lane LUX-P: the narration speaks of actions, not interactions; a
    description stored in the older wording is still recognised as the
    drafting's, so a document never prints it as the analyst's text."""
    from step_suggest import _default_step_description, is_drafted_description
    focus = [_ev("e1", 1, "focus_changed", aid="a", name="A"),
             _ev("e2", 2, "focus_changed", aid="b", name="B")]
    assert _default_step_description(focus) == "2 actions with no recorded detail."
    assert is_drafted_description("2 actions with no recorded detail.", focus)
    assert is_drafted_description("2 interactions with no recorded detail.", focus)
    assert is_drafted_description("1 interaction with no recorded detail.", focus)
    assert not is_drafted_description("Checked the order by phone.", focus)


# --- contract C17: the flow the analyst sets on steps survives re-analysis ----

def test_the_flow_set_on_a_step_survives_re_analysis_in_every_state():
    """`only_when` and `links` round-trip on every analyst state, and a draft
    the flow was set on (left auto_suggested) is kept as `edited`, so the
    flow is never drafted away; a draft with a blank flow stays a draft."""
    events = [
        _ev("e1", 1, "value_changed", aid="a", name="A", value="1"),
        _ev("e2", 2, "invoked", ct="Button", aid="find", name="Find"),
        _ev("e3", 3, "invoked", ct="Button", aid="save", name="Save"),
        _ev("e4", 4, "invoked", ct="Button", aid="send", name="Send"),
        _ev("e5", 5, "invoked", ct="Button", aid="close", name="Close"),
        _ev("e6", 6, "invoked", ct="Button", aid="print", name="Print"),
    ]
    first = _merge_steps([], auto_suggest_steps(events))
    assert len(first) == 5
    states = ["auto_suggested", "confirmed", "edited", "hidden"]
    for step, state in zip(first, states):
        step["state"] = state
        step["only_when"] = f"condition {state}"
        step["links"] = [{"to": "end", "when": f"link {state}"}]
    blank = first[4]
    blank["only_when"], blank["links"] = "  ", []
    manual = {"step_id": "m1", "case_id": "run-1", "state": "manually_authored",
              "name": "Phone the customer", "time_range": None, "order": 1,
              "evidence": {"interaction_event_ids": [], "screenshot_refs": []},
              "only_when": "the customer is new",
              "links": [{"to": first[0]["step_id"], "when": "nobody answers"}]}
    again = _merge_steps(first + [manual], auto_suggest_steps(events))
    by_id = {s["step_id"]: s for s in again}
    for step, state in zip(first, states):
        kept = by_id[step["step_id"]]
        assert kept["only_when"] == f"condition {state}"
        assert kept["links"] == [{"to": "end", "when": f"link {state}"}]
        assert kept["state"] == ("edited" if state == "auto_suggested" else state)
    assert by_id["m1"]["only_when"] == "the customer is new"
    assert by_id["m1"]["links"] == [{"to": first[0]["step_id"], "when": "nobody answers"}]
    # The draft kept as edited is not drafted again beside itself; the
    # draft with a blank flow is drafted again, as every draft is.
    assert [s["state"] for s in again if "e1" in _ids(s)] == ["edited"]
    redrafted = [s for s in again if _ids(s) == ["e6"]]
    assert len(redrafted) == 1 and redrafted[0]["state"] == "auto_suggested"
    assert "only_when" not in redrafted[0] and "links" not in redrafted[0]


# --- lane LF-PIPE (#8): a screen whose title carries a value ------------------

_DASH = " " + chr(45) + " "


def test_screens_that_end_at_one_commit_in_different_transactions_are_one_screen():
    """#8 (rec01: "New order for Contoso Ltd", "... Northwind Traders", "...
    Tailspin Toys"; the customer's name is in the order form's title, so
    three identical orders read as three paths). Screens that drafts of
    different transactions end at the same commit of one app on, and that
    no transaction visits two of, are one screen: the words their titles
    share, an ellipsis where the value was, the browser's name gone. A
    visit of such a screen takes it too."""
    def order(case, sec, customer):
        title = "New order for " + customer + _DASH + "Order Desk" + _DASH + "Google Chrome"
        return [
            _ev(case + "q", sec, "value_changed", aid="ord-qty", name="Quantity", value="2",
                window=title, proc="chrome.exe", case=case),
            _ev(case + "s", sec + 1, "invoked", ct="Button", aid="btn-save-order", name="Save order",
                window=title, proc="chrome.exe", case=case),
        ]
    events = (order("run-1", 1, "Contoso Ltd") + order("run-2", 11, "Northwind Traders")
              + order("run-3", 21, "Tailspin Toys"))
    # run-2 also typed on its order form after saving: a visit of the screen.
    events.append(_ev("late", 13, "value_changed", aid="ord-date", name="Delivery date",
                      value="06.10.2026", window="New order for Northwind Traders" + _DASH
                      + "Order Desk" + _DASH + "Google Chrome", proc="chrome.exe", case="run-2"))
    drafts = _by_start(auto_suggest_steps(events))
    screen = "New order for \u2026" + _DASH + "Order Desk"
    assert {d["draft_key"] for d in drafts if d["end_reason"] == "commit"} == {
        "chrome|" + screen + "|Button:btn-save-order"}
    assert {d["name"] for d in drafts} == {screen + ": Save order", screen}
    assert not any("Contoso" in d["name"] or "Chrome" in d["name"] for d in drafts)


def test_screens_one_transaction_visits_both_stay_two_screens():
    """#8: the rule never joins two screens one transaction was on, even
    when they end at the same commit (a New and an Edit form sharing their
    Save button)."""
    new = "New customer" + _DASH + "CRM"
    edit = "Edit customer" + _DASH + "CRM"
    events = [
        _ev("a1", 1, "invoked", ct="Button", aid="save", name="Save", window=new, case="run-1"),
        _ev("a2", 2, "invoked", ct="Button", aid="save", name="Save", window=edit, case="run-1"),
        _ev("b1", 11, "invoked", ct="Button", aid="save", name="Save", window=new, case="run-2"),
    ]
    names = sorted(d["name"] for d in auto_suggest_steps(events))
    assert names == ["Edit customer" + _DASH + "CRM: Save", "New customer" + _DASH + "CRM: Save",
                     "New customer" + _DASH + "CRM: Save"]


def test_the_value_at_an_end_of_a_title_goes_with_its_separator():
    """#8: a record's name as the first segment (Salesforce's "<record> |
    Account | Salesforce") or a document's name before the program
    (Word's "<file> | Word") goes whole; a value at the end with no
    separator before it keeps its ellipsis."""
    from step_suggest import _common_screen
    assert _common_screen(["Contoso Ltd | Account | Salesforce",
                           "Fabrikam | Account | Salesforce"]) == "Account | Salesforce"
    assert _common_screen(["letter-novak.docx" + _DASH + "Word",
                           "letter-horvat.docx" + _DASH + "Word"]) == "Word"
    assert _common_screen(["Invoice for Contoso", "Invoice for Fabrikam"]) == "Invoice for \u2026"
    assert _common_screen(["Orders", "Orders" + _DASH + "Archive"]) == ""
    assert _common_screen(["Accounts", "Contacts"]) == ""


# --- lane LF-PIPE: a link named by the record it opens --------------------------

_QUEUE = "Ticket queue" + _DASH + "Service Desk" + _DASH + "Google Chrome"


def _open_ticket(case, sec, subject, number):
    """rec09 _seq 44 to 53 (rec11 _seq 22 to 29 the same): search the queue,
    open a ticket by its link, set its state, Update."""
    ticket = number + _DASH + "Service Desk" + _DASH + "Google Chrome"
    web = {"proc": "chrome.exe", "case": case}
    return [
        _ev(case + "q", sec, "value_changed", aid="q-search", name="Search tickets",
            value="VPN", window=_QUEUE, **web),
        _ev(case + "s", sec + 1, "invoked", ct="Button", aid="btn-q-search", name="Search",
            window=_QUEUE, **web),
        _ev(case + "l", sec + 2, "invoked", ct="Hyperlink", name=number + " " + subject,
            window=_QUEUE, **web),
        _ev(case + "t", sec + 4, "value_changed", ct="ComboBox", aid="tk-state", name="State",
            value="Resolved", window=ticket, **web),
        _ev(case + "u", sec + 10, "invoked", ct="Button", aid="btn-update", name="Update",
            window=ticket, **web),
    ]


def _opened(drafts):
    """The drafts that end on a ticket's link."""
    return [d for d in _by_start(drafts) if _ids(d)[-1].endswith("l")]


def test_links_named_by_the_records_they_open_are_one_commit():
    """Lane LF-PIPE (rec09 _seq 46 "INC0012304 VPN drops every hour (In
    progress)", rec11 _seq 24 "INC0012310 New starter needs a laptop (New)":
    the ticket's subject named the step, "Ticket queue: VPN drops every
    hour", and each transaction's step was a step of its own). Links on one
    screen whose names differ between transactions and that open one screen
    are one commit: named by the words their names share, else "Open a
    record", in the name and in the draft_key."""
    queue = "Ticket queue" + _DASH + "Service Desk"
    events = (_open_ticket("run-1", 1, "VPN drops every hour (In progress)", "INC0012304")
              + _open_ticket("run-2", 21, "New starter needs a laptop (New)", "INC0012310"))
    drafts = auto_suggest_steps(events)
    assert [d["draft_key"] for d in _opened(drafts)] == [
        "chrome|" + queue + "|Hyperlink:Open a record"] * 2
    assert [d["name"] for d in _opened(drafts)] == [queue + ": Open a record"] * 2
    assert not any("VPN" in d["name"] or "laptop" in d["name"] for d in drafts)
    shared = (_open_ticket("run-1", 1, "VPN drops every hour (In progress)", "INC0012304")
              + _open_ticket("run-2", 21, "VPN drops at login (In progress)", "INC0012305"))
    assert {d["name"] for d in _opened(auto_suggest_steps(shared))} == {
        queue + ": VPN drops \u2026 (In progress)"}


def test_a_link_one_transaction_opened_and_links_to_other_screens_keep_their_names():
    """Lane LF-PIPE: rec09 as recorded (one transaction opened a ticket by its
    link) keeps the link's name, as do links that lead to different screens
    (a menu's Reports and Settings) and a link with an automation id."""
    queue = "Ticket queue" + _DASH + "Service Desk"
    one = _open_ticket("run-1", 1, "VPN drops every hour (In progress)", "INC0012304")
    assert [d["name"] for d in _opened(auto_suggest_steps(one))] == [
        queue + ": VPN drops every hour (In progress)"]
    home = "Home" + _DASH + "Intranet"
    menu = [
        _ev("r", 1, "invoked", ct="Hyperlink", name="Reports", window=home, case="run-1"),
        _ev("r2", 2, "value_changed", aid="period", name="Period", value="Q3",
            window="Reports" + _DASH + "Intranet", case="run-1"),
        _ev("s", 11, "invoked", ct="Hyperlink", name="Settings", window=home, case="run-2"),
        _ev("s2", 12, "value_changed", aid="theme", name="Theme", value="Dark",
            window="Settings" + _DASH + "Intranet", case="run-2"),
        _ev("p", 21, "invoked", ct="Hyperlink", aid="lnk-help", name="Help desk",
            window=home, case="run-3"),
        _ev("p2", 22, "value_changed", aid="topic", name="Topic", value="VPN",
            window="Reports" + _DASH + "Intranet", case="run-3"),
    ]
    assert sorted(d["draft_key"] for d in auto_suggest_steps(menu) if d["end_reason"] == "commit") == [
        "crm|" + home + "|Hyperlink:Reports", "crm|" + home + "|Hyperlink:Settings",
        "crm|" + home + "|Hyperlink:lnk-help"]


# --- a draft named by the work done in it ------------------------------------

def _saved(eid, sec, fields, button="Save", *, case="run-1", proc="crm.exe", window="CRM - Orders", **btn):
    """Fields filled in, then a button: [(name, value)] as Edit changes."""
    events = [_ev(f"{eid}-{n}", sec + n, "value_changed", aid=f"f{n}", name=name, value=value,
                  case=case, proc=proc, window=window) for n, (name, value) in enumerate(fields)]
    return events + [_ev(f"{eid}-b", sec + len(fields), "invoked", ct="Button", name=button,
                         case=case, proc=proc, window=window, **btn)]


def _names(events):
    return [s["name"] for s in auto_suggest_steps(events)]


def test_a_button_that_only_says_save_gives_the_name_to_the_fields():
    assert _names(_saved("a", 0, [("Status", "Open"), ("MM-DD-YYYY", "12-31-2026")])) == ["Enter Status and date"]
    assert _names(_saved("a", 0, [("A", "1"), ("B", "2"), ("C", "3"), ("D", "4")])) == ["Enter A, B and more"]
    assert _names(_saved("a", 0, [("Customer ID field", "C-1")], "Search")) == ["Search by Customer ID"]


def test_apply_filters_a_web_page_and_takes_over_a_dialog():
    assert _names(_saved("a", 0, [("Owner", "Ana")], "Apply", proc="chrome.exe")) == ["Filter by Owner"]
    assert _names(_saved("a", 0, [("Font size", "12 pt")], "Apply")) == ["Enter Font size"]


def test_a_button_that_names_the_work_and_one_with_no_field_keep_the_name():
    assert _names(_saved("a", 0, [("Quantity", "2")], "Save order")) == ["CRM - Orders: Save order"]
    assert _names(_saved("a", 0, [("To", "ana")], "Send")) == ["CRM - Orders: Send"]
    assert _names(_saved("a", 0, [])) == ["CRM - Orders: Save"]
    # A cell, a hint of help and a choice named by its option name no field.
    help_text = "Search box. Suggestions appear as you type your words"
    assert _names(_saved("a", 0, [("A2", "x"), (help_text, "x"), ("Open", "Open")])) == ["CRM - Orders: Save"]


def test_one_key_has_one_name_in_every_transaction():
    events = (_saved("a", 0, [("Status", "Open")], case="run-1")
              + _saved("b", 100, [("Owner", "Ana")], case="run-2") + _saved("c", 200, [], case="run-3"))
    assert _names(events) == ["Enter Status and Owner"] * 3


def test_two_screens_with_the_same_work_say_their_screen():
    events = (_saved("a", 0, [("Status", "Open")], window="CRM - Orders")
              + _saved("b", 100, [("Status", "Open")], window="CRM - Claims"))
    assert _names(events) == ["Enter Status on CRM - Orders", "Enter Status on CRM - Claims"]
    same_screen = (_saved("a", 0, [("Status", "Open")]) + _saved("b", 100, [("Status", "Open")], "OK"))
    assert _names(same_screen) == ["CRM - Orders: Save", "CRM - Orders: OK"]


# --- a sign-in is no step of the process --------------------------------------

def _sign_in(sec=0, case="run-1", button="Sign in"):
    events = [_ev("s1", sec, "value_changed", aid="user", name="User", value="ana", window="Sign in", case=case),
              _ev("s2", sec + 1, "invoked", ct="Button", name="Next", window="Sign in", case=case),
              _ev("s3", sec + 2, "value_changed", aid="pw", name="Password for ana@example.com",
                  window="Sign in", case=case, value_redacted=True),
              _ev("s4", sec + 3, "invoked", ct="Button", name=button, window="Sign in", case=case)]
    return events


def test_a_sign_in_is_left_out_and_stays_once_brought_back():
    events = _sign_in() + _saved("a", 10, [("Status", "Open")])
    drafts = auto_suggest_steps(events)
    assert [(d["name"], d.get("sign_in")) for d in drafts] == [
        ("Enter User", True), ("Sign in", True), ("Enter Status", None)]
    first = _merge_steps([], drafts)
    assert sorted((s["name"], s["state"]) for s in first) == [
        ("Enter Status", "auto_suggested"), ("Enter User", "hidden"), ("Sign in", "hidden")]
    # Left out once, it stays out; Unhide (the viewer's) brings it back for good.
    again = _merge_steps(first, auto_suggest_steps(events))
    assert [s["state"] for s in again if s["name"] == "Sign in"] == ["hidden"]
    for s in again:
        if s["name"] == "Sign in":
            s["state"] = s.pop("_prev_state")
    kept = _merge_steps(again, auto_suggest_steps(events))
    assert [s["state"] for s in kept if s["name"] == "Sign in"] == ["auto_suggested"]


def test_a_password_in_other_work_and_a_transaction_of_a_sign_in_alone_stay():
    approve = _sign_in(button="Approve payment") + _saved("a", 10, [("Status", "Open")])
    assert not any(d.get("sign_in") for d in auto_suggest_steps(approve))
    alone = _merge_steps([], auto_suggest_steps(_sign_in()))
    assert {s["state"] for s in alone} == {"auto_suggested"}


def test_the_work_after_a_sign_in_on_a_screen_of_the_same_name_stays():
    later = [_ev("w1", 20, "value_changed", aid="n", name="Order number", value="7", window="Sign in"),
             _ev("w2", 21, "invoked", ct="Button", name="Continue", window="Sign in"),
             _ev("w3", 22, "invoked", ct="Button", name="Continue", window="Sign in")]
    drafts = auto_suggest_steps(_sign_in() + later)
    assert [d.get("sign_in") for d in drafts] == [True, True, None, None]
    asked = auto_suggest_steps(_sign_in() + [_ev("y", 20, "invoked", ct="Button", name="Yes", window="Sign in")])
    assert [d.get("sign_in") for d in asked] == [True, True, True]
