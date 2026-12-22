"""Sub-processes (contract C19): the maps a project holds and what each one
is drawn from.

One project holds one main map plus one map per sub-process, at any depth. A
step is a sub-process when it carries `sub_steps` (a list, possibly empty):
its sub-steps, each the same shape as a step, recursively.
`annotations.steps` stays the main level, so a reader that does not look for
`sub_steps` sees the main level only.

map_tree lists the maps. One rule for the pipeline (the step BPMN's planes,
bpmn_observed; the PDD's chapters, pdd_export) and the viewer
(viewer/sub-process-maps.js mapTree), pinned for both by
shared/sub-process-maps-golden.json:

- The main map (path []) is drawn from one trace per transaction: its
  visible steps in the map's order (step_context.process_order: time, then
  `order`, then the list's order, a step placed after another right after
  it, contract C22).
- A level below is reached through visits: consecutive visible steps with
  one map node (step_flow.node_of) are one visit, and a visit of a
  sub-process node gives one trace, the visible sub_steps of its steps in
  order. A visit whose steps carry no sub_steps gives none, and an empty
  trace is left out (at the main level too), so a sub-process with no
  visible sub-steps has a map with no traces.
- The map of a sub-process node at path P is drawn from the traces of every
  visit of that node at level P, in transaction order; its path is P plus
  the node. Its edges follow contract C17 on those traces
  (step_flow.flow_edges), so an end inside a sub-process ends the
  sub-process only.
- A hidden step is left out with everything under it.
- steps: the steps the PDD describes at that level, in the order of the
  process (process_steps): the reference transaction's first trace (else the
  first trace), and each step done only in another trace, once, in the place
  it was done.
- number: the position of the node's first step among those steps, after the
  parent's number and a dot ("2", "2.4"); None when no step there has the
  node, or the parent has no number. A map without a number gets no PDD
  chapter.
- The maps are listed depth first; at each level the sub-process nodes come
  in the order of those steps, so the chapters follow their numbers, then
  any without a number in the order they first appear, the reference
  transaction's traces first.

The map node is the main rule at every level: a drafted sub-step (it
carries `action_key`) is its name, as a drafted step (`draft_key`) is.

Pure: no pm4py, so the golden runs on any Python.
"""

from __future__ import annotations

from typing import Any

from step_context import process_order
from step_flow import node_of


def is_sub_process(step: Any) -> bool:
    """True when the step is a sub-process: it carries `sub_steps`, a list
    (an empty one too)."""
    return isinstance(step, dict) and isinstance(step.get("sub_steps"), list)


def visible(steps: Any) -> list[dict]:
    """The visible steps of a step list in the map's order: a hidden step is
    left out (with everything under it), the others in their process order
    (step_context.process_order: by time, then `order`, then the list's
    order; contract C22: a step the analyst placed after another right after
    it)."""
    return process_order([s for s in steps if isinstance(s, dict) and s.get("state") != "hidden"]
                         if isinstance(steps, list) else [])


def visits(steps: list[dict]) -> list[tuple[str, list[dict]]]:
    """A trace's visits: (node, steps) for each stretch of consecutive steps
    with one map node. `steps` are visible and in order."""
    out: list[tuple[str, list[dict]]] = []
    for step in steps:
        node = node_of(step)
        if out and out[-1][0] == node:
            out[-1][1].append(step)
        else:
            out.append((node, [step]))
    return out


def _trace_of(visit: list[dict]) -> list[dict] | None:
    """The trace one visit gives: the visible sub_steps of its steps, each
    step's in order, the steps in order; None when none of its steps
    carries sub_steps."""
    if not any(is_sub_process(s) for s in visit):
        return None
    out: list[dict] = []
    for step in visit:
        out.extend(visible(step.get("sub_steps")))
    return out


def _name_key(step: dict) -> str:
    return " ".join(str(step.get("name") or "").split()).lower()


def _keys_of(step: dict) -> list[str]:
    """The draft keys a step carries: its `draft_key`, or the ones of the
    drafts merged in it (`draft_keys`)."""
    keys = step.get("draft_keys")
    if isinstance(keys, list) and keys:
        return [k for k in keys if isinstance(k, str)]
    key = step.get("draft_key")
    return [key] if isinstance(key, str) and key else []


def same_process_step(a: dict, b: dict) -> bool:
    """Whether `b`, a step of another transaction, is the process step `a`:
    one map node, one name (case and spacing aside), or a draft that `a`, a
    merged step, holds (unless `b` was opened as a sub-process of its own).
    In a project that holds its process steps (contract C28) the two times
    say it themselves: one `process_step`."""
    if a.get("process_step") and b.get("process_step"):
        return a["process_step"] == b["process_step"]
    if node_of(a) == node_of(b) or (_name_key(a) and _name_key(a) == _name_key(b)):
        return True
    held, own = a.get("draft_keys"), _keys_of(b)
    return (isinstance(held, list) and len(held) >= 2 and not is_sub_process(b)
            and bool(own) and set(own) <= set(_keys_of(a)))


def process_steps(traces: Any, reference: int = 0) -> list[dict]:
    """The steps of a process at one level, each done step once, in the order
    of the process: [{"step", "transaction", "extra"}]. `traces` is a list of
    (transaction index, visible steps in order).

    The reference transaction's first trace gives the order (without one, the
    first trace), its steps as they are. A step of another trace that is none
    of the steps listed (same_process_step) is `extra`: it goes right after
    the step before it in its trace, after the extra steps already standing
    there, and before the next step of its trace that is listed further on.
    A step that opens its trace comes first; one that opens a trace with no
    step listed comes last, since nothing says where it belongs."""
    listed_traces = [(t, trace) for t, trace in traces if trace]
    first = next((p for p in listed_traces if p[0] == reference), listed_traces[0] if listed_traces else None)
    if first is None:
        return []
    out = [{"step": st, "transaction": first[0], "extra": False} for st in first[1]]

    def at(step) -> int:
        return next((i for i, e in enumerate(out) if e["step"] is step or same_process_step(e["step"], step)), -1)

    for t, trace in listed_traces:
        if trace is first[1]:
            continue
        for i, step in enumerate(trace):
            if at(step) >= 0:
                continue
            after = next((k for k in (at(st) for st in trace[i + 1:]) if k >= 0), len(out))
            before = at(trace[i - 1]) if i else (-1 if after < len(out) else len(out) - 1)
            end = after if after > before else len(out)
            place = before + 1
            while place < end and out[place]["extra"]:
                place += 1
            out.insert(place, {"step": step, "transaction": t, "extra": True})
    return out


def map_tree(transactions: Any, reference: int = 0) -> list[dict]:
    """The maps of a project (the rule in the module docstring), depth first,
    the main map first. `transactions` is a list of step lists in
    transaction order (bpmn_observed._transactions gives them); `reference`
    is the index of the reference transaction.

    Each map is {"path": [node, ...], "number": str or None, "traces":
    [[step, ...], ...], "transactions": [index, ...], "steps":
    process_steps' entries}: the traces it is
    drawn from (step dicts, never empty) and, one per trace, the index of
    the transaction the trace comes from (the step BPMN and the PDD count
    the transactions that ran a sub-process with them)."""
    traces = []
    for t, steps in enumerate(transactions if isinstance(transactions, list) else []):
        trace = visible(steps)
        if trace:
            traces.append((t, trace))
    maps: list[dict] = []
    _walk([], None, traces, reference, maps)
    return maps


def _walk(path: list[str], number: str | None, traces: list[tuple[int, list[dict]]],
          reference: int, maps: list[dict]) -> None:
    """Add the map at `path` (drawn from `traces`, (transaction, steps)
    pairs) to `maps`, then the maps of its sub-process nodes, depth first."""
    listed = process_steps(traces, reference)
    maps.append({"path": list(path), "number": number,
                 "traces": [trace for _t, trace in traces],
                 "transactions": [t for t, _trace in traces],
                 "steps": listed})
    by_trace = [(t, visits(trace)) for t, trace in traces]
    subs = {node for _t, vs in by_trace for node, steps in vs
            if any(is_sub_process(s) for s in steps)}
    if not subs:
        return
    order = list(dict.fromkeys(n for n in (node_of(e["step"]) for e in listed) if n in subs))
    # Then the nodes no listed step has. The reference transaction's traces first (a stable sort keeps the
    # rest in transaction order).
    for _t, vs in sorted(by_trace, key=lambda tv: tv[0] != reference):
        for node, _steps in vs:
            if node in subs and node not in order:
                order.append(node)
    numbered = not path or number is not None
    for node in order:
        child = []
        for t, vs in by_trace:
            for n, steps in vs:
                if n == node:
                    trace = _trace_of(steps)
                    if trace:
                        child.append((t, trace))
        child_number = None
        if numbered:
            position = next((i for i, e in enumerate(listed, start=1) if node_of(e["step"]) == node), None)
            if position is not None:
                child_number = f"{number}.{position}" if path else str(position)
        _walk(path + [node], child_number, child, reference, maps)
