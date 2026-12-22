"""One process, its steps written once (contract C28): the settle golden the
viewer shares (viewer/process-model.test.js), the conversion of a project from
before it, and what an analysis does to it."""
from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

import process_model as pm
from step_suggest import _merge_steps

GOLDEN = json.loads((Path(__file__).resolve().parents[2] / "shared" / "process-steps-golden.json")
                    .read_text(encoding="utf-8"))


def ids():
    n = iter(range(1, 1000))
    return lambda: f"new-{next(n)}"


@pytest.mark.parametrize("case", GOLDEN["cases"], ids=[c["name"] for c in GOLDEN["cases"]])
def test_settle_golden(case, monkeypatch):
    monkeypatch.setattr(pm._Run, "now", lambda self: "NOW")
    got = copy.deepcopy(case["before"])
    assert pm.settle(got, ids()) == case["result"]
    assert got == case["after"]
    pm.settle(got, ids())
    assert got == case["after"]


def step(sid, case, name, state="edited", **more):
    return {"step_id": sid, "case_id": case, "name": name, "state": state, "process_label": name, **more}


def by_id(ann):
    return {s["step_id"]: s for s in ann["steps"]}


def test_convert_takes_the_reference_transactions_text_and_keeps_the_other_as_a_note():
    ann = {"pattern_run": {"case_id": "T2"}, "steps": [
        step("a1", "T1", "Find", description="As done first."),
        step("a2", "T2", "Find", description="As done in the reference.")]}
    pm.convert(ann, ["T1", "T2"], None, ids())
    assert [e["name"] for e in ann["process_steps"]] == ["Find"]
    assert {s["description"] for s in ann["steps"]} == {"As done in the reference."}
    assert [(n["step_id"], n["text"]) for n in ann["analyst_notes"]] == [
        ("a1", "Another description of this step: As done first.")]


def test_convert_takes_the_first_transaction_that_has_a_text():
    ann = {"steps": [step("a1", "T1", "Find", "auto_suggested", description="Clicked 1.",
                          evidence={"interaction_event_ids": ["e1"]}),
                     step("a2", "T2", "Find", description="Written."),
                     step("a3", "T3", "Find", system="SAP")]}
    pm.convert(ann, ["T1", "T2", "T3"], None, ids())
    assert ann["process_steps"] == [{"id": "new-1", "name": "Find", "description": "Written.", "system": "SAP"}]
    assert {s["description"] for s in ann["steps"]} == {"Written."}
    assert by_id(ann)["a1"]["draft_description"] == "Clicked 1."
    assert "analyst_notes" not in ann


def test_convert_joins_the_steps_that_shared_a_box_but_not_two_of_one_transaction():
    ann = {"steps": [step("a1", "T1", "Approve - level 1", process_label="Approve"),
                     step("b1", "T1", "Approve - level 2", process_label="Approve"),
                     step("a2", "T2", "Approve - north", process_label="Approve")]}
    pm.convert(ann, ["T1", "T2"], None, ids())
    got = by_id(ann)
    assert got["a1"]["process_step"] != got["b1"]["process_step"]
    assert got["a2"]["process_step"] == got["a1"]["process_step"]
    assert [e["name"] for e in ann["process_steps"]] == ["Approve - level 1", "Approve - level 2"]
    assert got["b1"]["process_label"] == "Approve - level 2"


def test_a_draft_with_copies_is_still_drafted_again_and_takes_its_step():
    ev = lambda *e: {"interaction_event_ids": list(e)}   # noqa: E731
    span = lambda a, b: {"start": f"2026-01-01T00:0{a}:00Z", "end": f"2026-01-01T00:0{b}:00Z"}   # noqa: E731
    entry = {"id": "A", "name": "Find the customer", "only_when": "it is new", "done_by": "Ana"}
    old = [step("a1", "T1", "Find the customer", process_step="A", only_when="it is new", done_by="Ana",
                evidence=ev("e1", "e2"), time_range=span(0, 1), draft_key="k"),
           step("a2", "T2", "Find the customer", "auto_suggested", process_step="A", only_when="it is new",
                done_by="Ana", evidence=ev("e3", "e4"), time_range=span(2, 3), draft_key="k")]
    fresh = [step("f1", "T1", "Screen: Go", "auto_suggested", draft_key="k", evidence=ev("e1", "e2"), time_range=span(0, 1)),
             step("f2", "T2", "Screen: Go", "auto_suggested", draft_key="k", evidence=ev("e3", "e4"),
                  time_range=span(2, 3), description="Clicked Go.", draft_description="Clicked Go."),
             step("f3", "T3", "Screen: Go", "auto_suggested", draft_key="k", evidence=ev("e5"), time_range=span(4, 5))]
    ann = {"process_steps": [entry], "steps": _merge_steps(old, fresh)}
    pm.follow_analysis(ann, ids())
    got = by_id(ann)
    assert set(got) == {"a1", "a2", "f3"}
    assert got["a2"]["state"] == "auto_suggested" and got["a2"]["description"] == "Clicked Go."
    assert {(s["name"], s["only_when"], s["done_by"], s["process_step"]) for s in ann["steps"]} == {
        ("Find the customer", "it is new", "Ana", "A")}
    assert ann["process_steps"] == [entry]


def test_a_step_only_the_recorder_wrote_follows_its_fresh_name():
    ann = {"process_steps": [{"id": "A", "name": "Orders: Save"}], "steps": [
        step("a1", "T1", "Enter Status", "auto_suggested", process_step="A", draft_key="k"),
        step("a2", "T2", "Enter Status", "auto_suggested", draft_key="k")]}
    pm.follow_analysis(ann, ids())
    assert ann["process_steps"] == [{"id": "A", "name": "Enter Status"}]
    assert [s["process_step"] for s in ann["steps"]] == ["A", "A"]


def test_a_link_follows_its_step_when_its_time_is_gone():
    ann = {"process_steps": [{"id": "A", "name": "Find"}, {"id": "B", "name": "Save", "links": [{"to": "A", "when": "x"}]}],
           "steps": [step("b1", "T1", "Save", process_step="B", links=[{"to": "a1", "when": "x"}]),
                     step("a2", "T2", "Find", "auto_suggested", process_step="A")]}
    pm.follow_analysis(ann, ids())
    assert by_id(ann)["b1"]["links"] == [{"to": "a2", "when": "x"}]
