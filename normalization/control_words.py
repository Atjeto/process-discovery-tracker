"""What an action was on, in the words on the screen (contract C32, ADR-0034).

The recorder writes, beside a control's own name, the heading of the column
and the name of the row it is in (`column`, `row`), and, for a choice made in
a list, the field whose click opened that list (`chosen_for`). A cell's own
name is what it holds ("Open"), which says nothing about the work: the column
does. These rules turn those words into the field an action filled in and the
phrase that says it. A recording made before the recorder wrote them has none,
and every rule then answers as it did.

The viewer reads the same rules (viewer/control-words.js), pinned by
shared/control-words-golden.json.
"""

from __future__ import annotations

from typing import Any

_CHOICE_KINDS = ("invoked", "selection_changed")


def _text(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def _chosen(data: dict[str, Any]) -> str:
    return _text(data.get("selected_value")) or _text(data.get("name"))


def choice(data: dict[str, Any]) -> tuple[str, str] | None:
    """(field, value) when this action chose an entry of the list a field or
    a cell opened, else None."""
    field, value = _text(data.get("chosen_for")), _chosen(data)
    return (field, value) if data.get("kind") in _CHOICE_KINDS and field and value else None


def is_cell(data: dict[str, Any]) -> bool:
    """True for a cell of a grid whose column has a heading."""
    return data.get("control_type") in ("DataItem", "Custom") and bool(_text(data.get("column")))


def field_name(data: dict[str, Any]) -> str:
    """The name of the control as a field: a cell's column, else its own
    words, else the column it stands in; "" when nothing names it."""
    named = _text(data.get("meaningful_name"))
    if named:
        return named
    column = _text(data.get("column"))
    return column if is_cell(data) else _text(data.get("name")) or column


def in_row(data: dict[str, Any], *said: str) -> str:
    """" (SO-48213)", the row an action was in, or "" when it has none or the
    phrase says it already (`said`)."""
    row = _text(data.get("row"))
    return f" ({row})" if row and row not in said else ""


def phrase(data: dict[str, Any]) -> str | None:
    """What was done, when it was a choice in an opened list or a click on a
    cell ('chose "Done" for Status (SO-48213)'); None for any other action."""
    chosen = choice(data)
    if chosen:
        return f'chose "{chosen[1]}" for {chosen[0]}{in_row(data, chosen[1])}'
    if data.get("kind") in _CHOICE_KINDS and is_cell(data) and not _text(data.get("meaningful_name")):
        name, row = _chosen(data), _text(data.get("row"))
        # The cell that names its row is the record itself.
        return f"clicked {name}" if name and name == row else f"clicked {_text(data.get('column'))}{in_row(data)}"
    return None


def opens_record(data: dict[str, Any]) -> bool:
    """True for a link or a list entry that is the name of the row it is in:
    the record a list holds, never the same twice."""
    name = _text(data.get("name"))
    return data.get("control_type") in ("Hyperlink", "ListItem") and bool(name) and name == _text(data.get("row"))
