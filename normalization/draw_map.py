"""Draws the step map for the screen, at once, from the steps as they are.

The viewer runs it after each change to a step (viewer/map-draw.js):

    python draw_map.py <session_folder> < project.json > map.bpmn

`project.json` on standard input is `{"annotations", "case_stats",
"app_names", "manifest"}` as the viewer holds them, so the map shows an edit
before any analysis has run. The interactions the steps name are read from the
folder's events.jsonl. Nothing in the folder is written: the map the PDD prints
(process_map_step.bpmn) stays the analysis's, drawn from the same steps by the
same writer.

Standard output is the map in one row, the usual way straight (screen_map.py), or
nothing when no step is in a transaction. Exit code 0, or 1 with the reason on
standard error.
"""

from __future__ import annotations

import io
import json
import sys
from pathlib import Path
from typing import Any

# The bundled Python does not put a script's own folder on its path.
sys.path.insert(0, str(Path(__file__).resolve().parent))

import bpmn_observed  # noqa: E402
from session_io import long_path  # noqa: E402


def step_event_ids(steps: Any, into: set[str]) -> set[str]:
    """The ids of the interactions the steps name, their sub-steps' too."""
    for s in steps or []:
        if not isinstance(s, dict):
            continue
        ids = (s.get("evidence") or {}).get("interaction_event_ids") or []
        into.update(i for i in ids if isinstance(i, str))
        step_event_ids(s.get("sub_steps"), into)
    return into


def read_events(folder: Path, wanted: set[str]) -> list[dict]:
    """The `wanted` interactions in events.jsonl, in its order. The other
    lines are passed over unread, so a long recording costs little."""
    found: list[dict] = []
    path = long_path(folder / "events.jsonl")
    if not wanted or path is None or not path.exists():
        return found
    with open(path, "rb") as f:
        for line in f:
            if b'"interaction"' not in line:
                continue
            try:
                e = json.loads(line)
            except ValueError:
                continue
            if isinstance(e, dict) and e.get("event_id") in wanted and isinstance(e.get("data"), dict):
                found.append(e)
    return found


def read_interactions(folder: Path, wanted: set[str]) -> dict[str, dict]:
    """{event_id: data} of the `wanted` interactions (read_events)."""
    return {e["event_id"]: e["data"] for e in read_events(folder, wanted)}


def draw(folder: Path, project: dict[str, Any]) -> bytes:
    """The map of `project`, or b"" when it has no step in a transaction."""
    anno = project.get("annotations") or {}
    summary = {"case_stats": project.get("case_stats"), "meta": {"app_names": project.get("app_names")}}
    inputs = bpmn_observed.map_inputs(
        project.get("manifest") or {}, summary,
        read_interactions(folder, step_event_ids(anno.get("steps"), set())))
    out = io.BytesIO()
    bpmn_observed.write_observed_bpmn(anno, out, screen=True, **inputs)
    return out.getvalue()


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: draw_map.py <session_folder> < project.json", file=sys.stderr)
        return 1
    try:
        project = json.loads(sys.stdin.buffer.read().decode("utf-8"))
        sys.stdout.buffer.write(draw(Path(sys.argv[1]), project))
    except Exception as e:  # noqa: BLE001 the viewer shows the reason
        print(f"{type(e).__name__}: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
