"""One process, its steps written once (contract C28, ADR-0030).

`annotations.process_steps` lists the steps of the process, each once, with
what is true of the step whoever did it and whenever: its name, description,
system, who does it, its condition and links, its information, its
exceptions, the library activity it was named from and whether it is no
longer needed. A step in `annotations.steps` (or a `sub_steps` list) is one
time that step was done, an occurrence: its `process_step` names the entry,
and it keeps what belongs to that time only (when, the evidence, the
pictures, the state, its place, its sub-steps).

An occurrence also carries a copy of the entry's fields, so every reader of a
step reads it as before, and a viewer older than this one still opens the
project. The copies are kept equal by `settle`, which runs at every save (the
viewer) and at every analysis (here):

  absorb   a copy that differs from its entry is an edit: the entry takes it
           (the first differing copy in list order, per field);
  join     two entries of one level with one name are one step: the one
           renamed to the other's name joins it. A text that would be lost
           becomes a note;
  assign   an occurrence without an entry (just added, split, merged, moved
           to another level) joins the entry of its level that is the same
           step, else gets one of its own;
  apply    every occurrence takes its entry's fields. Entries nothing refers
           to are dropped.

A step's name is its box on the map (`process_label`), so one entry is one
box. A level is the main one, or the sub-steps of one process step (its entry's
`in` is that step's id). A link's `to` in an entry is another entry's id (or
"end"); in an occurrence it is a step_id: an occurrence of the target in the
same transaction when there is one, else its first.

The description of a step the recorder wrote narrates one time ("Entered
"25" into Quantity"), so it is the occurrence's own, `draft_description`, and
no entry holds it; an entry has a `description` once the analyst wrote one
(an empty one too).

`settle` and viewer/process-model.js `settle` are one rule, pinned by
shared/process-steps-golden.json. `convert` makes the entries of a project
from before them, here only: the viewer analyzes such a project on open, and
reads it as it is until then (no `process_steps`: `settle` does nothing).
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Callable

from step_flow import node_of

TEXTS = ("system", "done_by", "only_when", "library_activity")
LISTS = ("information", "exceptions")
END = "end"
DRAFTS = ("auto_suggested", "auto_matched")

_NOTE_WORDS = {"description": "description", "system": "system", "done_by": "Done by",
               "only_when": "condition"}


def _text(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def _said(link: dict) -> dict:
    """A link's own words: `always` (contract C31) stands in place of a `when`."""
    return {"when": "", "always": True} if link.get("always") is True else {"when": _text(link.get("when"))}


def _name_key(name: Any) -> str:
    return " ".join(str(name or "").split()).lower()


def _keyed(step: dict) -> bool:
    return any(isinstance(step.get(k), str) and step.get(k) for k in ("draft_key", "action_key"))


def _keys(step: dict) -> list[str]:
    keys = step.get("draft_keys")
    if isinstance(keys, list) and keys:
        return [k for k in keys if isinstance(k, str)]
    key = step.get("draft_key")
    return [key] if isinstance(key, str) and key else []


def _is_step(step: Any) -> bool:
    return isinstance(step, dict)


def has_model(annotations: Any) -> bool:
    """True when the project holds its process steps."""
    return isinstance(annotations, dict) and isinstance(annotations.get("process_steps"), list)


# ---- One field of an occurrence ------------------------------------------------

def _drafted(step: dict) -> str | None:
    text = step.get("draft_description")
    return text if isinstance(text, str) else None


def _written(step: dict) -> str | None:
    """The description the analyst wrote on an occurrence; None when it is the
    recorder's, or none."""
    text = step.get("description")
    text = text if isinstance(text, str) else ""
    drafted = _drafted(step)
    if drafted is not None:
        return None if text == drafted else text
    return text if text.strip() else None


def _value(step: dict, field: str) -> Any:
    if field == "waste":
        flags = step.get("flags")
        return True if isinstance(flags, dict) and flags.get("waste") is True else None
    if field in LISTS:
        value = step.get(field)
        return value if isinstance(value, list) and value else None
    return _text(step.get(field)) or None


def _set(entry: dict, field: str, value: Any) -> None:
    if value is None:
        entry.pop(field, None)
    else:
        entry[field] = [dict(x) if isinstance(x, dict) else x for x in value] if isinstance(value, list) else value


FIELDS = TEXTS + LISTS + ("waste",)


# ---- The tree ------------------------------------------------------------------

class _Run:
    """One settle of a project's steps."""

    def __init__(self, annotations: dict, new_id: Callable[[], str] | None, converting: bool = False):
        self.ann = annotations
        self.new_id = new_id or (lambda: str(uuid.uuid4()))
        self.converting = converting
        self.was: dict[int, str] = {}       # the box an occurrence was, by id()
        self.entries: dict[str, dict] = {}
        for e in annotations["process_steps"]:
            if isinstance(e, dict) and isinstance(e.get("id"), str) and e["id"]:
                self.entries.setdefault(e["id"], e)
        self.order: list[str] = list(self.entries)
        self.alias: dict[str, str] = {}
        self.members: dict[str, list[dict]] = {}
        self.levels: list[tuple[str | None, list[dict]]] = []
        self.joined: list[dict] = []
        self.notes: list[tuple[str, dict, str, str]] = []
        # The entries with an occurrence where the entry says it is.
        self.home: set[str] = set()
        self._homes(annotations.get("steps"), None)

    def now(self) -> str:
        return datetime.now(timezone.utc).isoformat()

    def _homes(self, steps: Any, parent: str | None) -> None:
        for s in steps if isinstance(steps, list) else []:
            if not _is_step(s):
                continue
            pid = s.get("process_step")
            entry = self.entries.get(pid) if isinstance(pid, str) else None
            if entry is not None and entry.get("in") == parent:
                self.home.add(pid)
            self._homes(s.get("sub_steps"), pid if isinstance(pid, str) else "")

    def _new_entry(self, step: dict, parent: str | None, reuse: str | None = None) -> dict:
        if reuse is not None:
            entry = self.entries[reuse]
        else:
            entry = {"id": self.new_id()}
            self.entries[entry["id"]] = entry
            self.order.append(entry["id"])
        if parent is None:
            entry.pop("in", None)
        else:
            entry["in"] = parent
        entry["name"] = _text(step.get("name"))
        for f in FIELDS:
            _set(entry, f, _value(step, f))
        _set(entry, "description", _written(step))
        return entry

    def _find(self, listed: list[str], step: dict) -> str | None:
        """The entry an occurrence without one belongs to: the one with its
        name; in a project being converted, the one it shared a box with
        (never two steps of one transaction with names of their own); for a
        draft, the one a time of which was drafted from its key, else from
        its key and others (a merged step)."""
        name = _name_key(step.get("name"))
        hit = next((p for p in listed if name and _name_key(self.entries[p].get("name")) == name), None)
        if hit is None and self.converting:
            node, case = node_of(step), step.get("case_id")
            hit = next((p for p in listed if any(self.was.get(id(m)) == node for m in self.members[p])
                        and not any(m.get("case_id") == case for m in self.members[p])), None)
        own = set(_keys(step))
        if hit is None and own and step.get("state") in DRAFTS and not isinstance(step.get("sub_steps"), list):
            hit = next((p for p in listed if any(own == set(_keys(m)) for m in self.members[p])), None) \
                or next((p for p in listed if any(own <= set(_keys(m)) for m in self.members[p])), None)
        return hit

    def _take(self, entry: dict, said: dict, step: dict) -> None:
        """What a step joining another says that the other does not: a field
        it has none of is taken, a list adds what it lacks, and a text that
        differs is kept as a note on `step`."""
        for field in ("description",) + FIELDS:
            value = said.get(field)
            if value is None or (field == "description" and not value.strip()):
                continue
            have = entry.get(field)
            if have is None or (field == "description" and not have.strip()):
                _set(entry, field, value)
            elif field in LISTS:
                entry[field] = have + [dict(x) if isinstance(x, dict) else x for x in value if x not in have]
            elif field in _NOTE_WORDS and " ".join(str(value).split()) != " ".join(str(have).split()):
                if not any(e == entry["id"] and f == field and v == value for e, _s, f, v in self.notes):
                    self.notes.append((entry["id"], step, field, value))

    def level(self, steps: list[dict], parent: str | None) -> None:
        """Absorb, join and assign one level."""
        listed: list[str] = []
        loose: list[dict] = []
        for s in steps:
            pid = s.get("process_step")
            entry = self.entries.get(pid) if isinstance(pid, str) else None
            if entry is not None and entry.get("in") == parent:
                self.members.setdefault(pid, []).append(s)
                if pid not in listed:
                    listed.append(pid)
            else:
                loose.append(s)
        renamed: list[str] = []
        for pid in listed:
            entry = self.entries[pid]
            for s in self.members[pid]:
                name = _text(s.get("name"))
                if name and name != _text(entry.get("name")):
                    entry["name"] = name
                    renamed.append(pid)
                    break
            for s in self.members[pid]:
                text = s.get("description") if isinstance(s.get("description"), str) else ""
                expected = entry.get("description")
                if expected is None:
                    written = _written(s)
                    if written is None:
                        continue
                    entry["description"] = written
                    break
                if text != expected:
                    entry["description"] = text
                    break
            for f in FIELDS:
                was = entry.get(f)
                for s in self.members[pid]:
                    value = _value(s, f)
                    if value != was:
                        _set(entry, f, value)
                        break
        # One name, one step: a renamed entry joins the one that has the name.
        for pid in renamed:
            if pid not in listed:
                continue
            entry = self.entries[pid]
            name = _name_key(entry.get("name"))
            other = next((o for o in listed if o != pid and _name_key(self.entries[o].get("name")) == name), None)
            if other is None:
                continue
            into = self.entries[other]
            self._take(into, entry, self.members[pid][0])
            for s in self.members[pid]:
                s["process_step"] = other
            self.members[other].extend(self.members.pop(pid))
            self.alias[pid] = other
            into["links"] = (into.get("links") or []) + (entry.get("links") or [])
            listed.remove(pid)
            del self.entries[pid]
            self.joined.append({"name": into["name"], "id": other})
        for s in loose:
            hit = self._find(listed, s)
            if hit is not None:
                self._take(self.entries[hit],
                           {"description": _written(s), **{f: _value(s, f) for f in FIELDS}}, s)
            else:
                old = s.get("process_step")
                reuse = old if (isinstance(old, str) and old in self.entries and old not in self.home
                                and old not in self.members) else None
                hit = self._new_entry(s, parent, reuse)["id"]
                listed.append(hit)
                self.members.setdefault(hit, [])
            self.was[id(s)] = node_of(s)
            s["process_step"] = hit
            self.members[hit].append(s)
        self.levels.append((parent, steps))
        for pid in listed:
            subs = [x for m in self.members[pid] if isinstance(m.get("sub_steps"), list)
                    for x in m["sub_steps"] if _is_step(x)]
            if subs:
                self.level(subs, pid)

    # ---- Links ----

    def _known(self, pid: Any) -> str | None:
        while pid in self.alias:
            pid = self.alias[pid]
        return pid if pid == END or (pid in self.entries and self.members.get(pid)) else None

    def _links_of(self, step: dict, by_step: dict[str, str]) -> list[dict]:
        """An occurrence's links as an entry's: `to` a process step. A link to
        a step that is gone, or to its own step, says nothing."""
        out: list[dict] = []
        for link in step.get("links") if isinstance(step.get("links"), list) else []:
            to = link.get("to") if isinstance(link, dict) else None
            pid = END if to == END else by_step.get(to) if isinstance(to, str) else None
            entry = {"to": pid, **_said(link)} if pid else None
            if entry and pid != step.get("process_step") and entry not in out:
                out.append(entry)
        return out

    def links(self, absorb: bool) -> None:
        by_step: dict[str, str] = {}
        for _parent, steps in self.levels:
            for s in steps:
                if isinstance(s.get("step_id"), str):
                    by_step[s["step_id"]] = s["process_step"]
        for pid, members in self.members.items():
            entry = self.entries[pid]
            have: list[dict] = []
            for link in entry.get("links") if isinstance(entry.get("links"), list) else []:
                to = self._known(link.get("to"))
                one = {"to": to, **_said(link)}
                if to and to != pid and one not in have:
                    have.append(one)
            if absorb:
                own = [self._links_of(s, by_step) for s in members]
                if entry.get("links") is None:
                    for links in own:
                        have += [x for x in links if x not in have]
                else:
                    have = next((links for links in own if links != have), have)
            if have or isinstance(entry.get("links"), list):
                entry["links"] = have
            for s in members:
                if self._links_of(s, by_step) == have:
                    continue
                self._write_links(s, have)
            if not have:
                entry.pop("links", None)

    def _write_links(self, step: dict, links: list[dict]) -> None:
        old = [x for x in step.get("links") or [] if isinstance(x, dict)]
        out = []
        for link in links:
            to = link["to"]
            if to != END:
                times = self.members[to]
                ids = [m.get("step_id") for m in times]
                kept = next((x["to"] for x in old if x.get("to") in ids), None)
                here = next((m.get("step_id") for m in times if m.get("case_id") == step.get("case_id")
                             and m.get("state") != "hidden"), None)
                to = kept or here or next((m.get("step_id") for m in times if m.get("state") != "hidden"), ids[0])
            out.append({"to": to, **_said(link)})
        if out:
            step["links"] = out
        else:
            step.pop("links", None)

    # ---- The copies ----

    def apply(self) -> None:
        for pid, members in self.members.items():
            entry = self.entries[pid]
            for s in members:
                _copy(entry, s)
        for _entry, step, field, value in self.notes:
            notes = self.ann.setdefault("analyst_notes", [])
            if not isinstance(notes, list):
                continue
            notes.append({"id": self.new_id(), "step_id": step.get("step_id"),
                          "text": f"Another {_NOTE_WORDS[field]} of this step: {value}",
                          "at": None, "added_at": self.now()})
        self.ann["process_steps"] = [self.entries[i] for i in self.order
                                     if i in self.entries and self.members.get(i)]


def _copy(entry: dict, step: dict) -> None:
    """Write a process step's fields on one of its times, only where they
    differ."""
    name = _text(entry.get("name"))
    if name and _text(step.get("name")) != name:
        step["name"] = name
        if step.get("state") in DRAFTS and _keyed(step):
            step["name_source"] = "remembered"
    if name and step.get("process_label") != name:
        step["process_label"] = name
    for f in TEXTS + LISTS:
        want = entry.get(f)
        if want == _value(step, f):
            continue
        _set(step, f, want)
    if _value(step, "waste") != entry.get("waste"):
        step["flags"] = {**(step.get("flags") or {}), "waste": entry.get("waste") is True}
    want = entry.get("description")
    if want is None:
        want = _drafted(step)
    if want is not None and step.get("description") != want:
        step["description"] = want


def settle(annotations: dict, new_id: Callable[[], str] | None = None) -> dict:
    """Bring a project's steps and its process steps together after an edit
    (the module docstring). Changes `annotations` in place; does nothing in a
    project that has no process steps yet. Returns {"joined": [{"id",
    "name"}], "notes": count}: the steps another one was renamed into, and
    the texts kept as notes."""
    if not has_model(annotations):
        return {"joined": [], "notes": 0}
    run = _Run(annotations, new_id)
    run.level([s for s in annotations.get("steps") or [] if _is_step(s)], None)
    run.links(absorb=True)
    run.apply()
    return {"joined": run.joined, "notes": len(run.notes)}


# ---- The analysis --------------------------------------------------------------

def _mark_drafted(steps: Any, interactions_by_id: dict | None) -> None:
    """Say which descriptions are the recorder's (`draft_description`) in
    steps from before contract C28, at every level."""
    from step_suggest import is_drafted_description
    for s in steps if isinstance(steps, list) else []:
        if not _is_step(s):
            continue
        text = s.get("description")
        if isinstance(text, str) and text.strip() and _drafted(s) is None:
            ids = (s.get("evidence") or {}).get("interaction_event_ids") or []
            events = [e for e in ((interactions_by_id or {}).get(i) for i in ids) if e]
            if s.get("state") in DRAFTS + ("confirmed",) and ids or (
                    events and is_drafted_description(text, events)):
                s["draft_description"] = text
        _mark_drafted(s.get("sub_steps"), interactions_by_id)


def convert(annotations: dict, cases: Any = None, interactions_by_id: dict | None = None,
            new_id: Callable[[], str] | None = None) -> dict:
    """Give a project from before contract C28 its process steps. Each step's
    text comes from the reference transaction, else the first transaction
    that has one; one that differs elsewhere is kept as a note. `cases` is
    the transactions' ids in order."""
    steps = [s for s in annotations.get("steps") or [] if _is_step(s)]
    _mark_drafted(steps, interactions_by_id)
    chosen = annotations.get("pattern_run")
    reference = chosen.get("case_id") if isinstance(chosen, dict) else None
    order = {c: i for i, c in enumerate(cases or [])}
    if reference is None:
        done = [c for c in order if any(s.get("case_id") == c and s.get("state") != "hidden" for s in steps)]
        reference = done[0] if done else None

    def rank(step: dict) -> tuple:
        case = step.get("case_id")
        return (step.get("state") == "hidden", case != reference, order.get(case, len(order)))

    annotations["process_steps"] = []
    run = _Run(annotations, new_id, converting=True)
    ranked = sorted(steps, key=rank)
    run.level(ranked, None)
    run.links(absorb=True)
    run.apply()
    return {"joined": run.joined, "notes": len(run.notes)}


def follow_analysis(annotations: dict, new_id: Callable[[], str] | None = None) -> None:
    """After an analysis drafted the steps again: a step only the recorder has
    written follows its fresh draft's name; the others keep theirs, and each
    fresh draft takes its step's fields. The caller settled the project
    before it drafted, so no copy here is an edit."""
    if not has_model(annotations):
        return
    steps = [s for s in annotations.get("steps") or [] if _is_step(s)]
    entries = {e["id"]: e for e in annotations["process_steps"] if isinstance(e, dict) and e.get("id")}
    times: dict[str, list[dict]] = {}
    for s in steps:
        if s.get("process_step") in entries:
            times.setdefault(s["process_step"], []).append(s)
    for pid, members in times.items():
        entry = entries[pid]
        if all(s.get("state") in DRAFTS or s.get("sign_in") is True for s in members):
            first = members[0]
            entry["name"] = _text(first.get("name")) or entry.get("name")
            for f in ("system", "library_activity"):
                if _value(first, f) is not None or f == "library_activity":
                    _set(entry, f, _value(first, f))
        for s in members:
            _copy(entry, s)
    run = _Run(annotations, new_id)
    run.level(steps, None)
    run.links(absorb=False)
    run.apply()
