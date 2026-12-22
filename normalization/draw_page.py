"""Writes the PDD as the viewer's Document page shows it, at once, from the
project as it is (contract C30).

The viewer runs it when the page opens and after each change
(viewer/document-draw.js):

    python draw_page.py <session_folder> < project.json > page.json

`project.json` on standard input is `{"annotations", "case_stats",
"app_names", "manifest", "as_is", "to_be", "handoff"}` as the viewer holds them
(as_is and to_be: whether an edited map is chosen for the PDD and its file is
there; handoff: the version of a hand-off opened to read, else null), so the page shows an edit before any analysis has run. The interactions the steps
name and the screenshots' sizes are read from the folder; nothing is written.

Standard output is `{"blocks": [...], "map": "<BPMN>"}`: the document's blocks
(pdd_page.py, written by pdd_export's own section writers) and the map the PDD
prints, drawn from the same steps ("" when no step is in a transaction). Exit
code 0, or 1 with the reason on standard error.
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
import pdd_export  # noqa: E402
from draw_map import read_events, step_event_ids  # noqa: E402


def draw(folder: Path, project: dict[str, Any]) -> dict[str, Any]:
    """The page of `project`: its blocks and its map."""
    anno = project.get("annotations") or {}
    manifest = project.get("manifest") or {}
    stats = {"case_stats": project.get("case_stats") or [], "meta": {
        "app_names": project.get("app_names") or {}, "pictures": project.get("pictures") or {}}}
    events = read_events(folder, step_event_ids(anno.get("steps"), set()))
    blocks = pdd_export.page_blocks(folder, annotations=anno, stats=stats, manifest=manifest, events=events,
                                    as_is=bool(project.get("as_is")), to_be=bool(project.get("to_be")),
                                    handoff=project.get("handoff"))
    out = io.BytesIO()
    if any(b["t"] == "map" and b["which"] != "to_be" for b in blocks):
        inputs = bpmn_observed.map_inputs(manifest, stats, {e["event_id"]: e["data"] for e in events})
        bpmn_observed.write_observed_bpmn(anno, out, **inputs)
    return {"blocks": blocks, "map": out.getvalue().decode("utf-8")}


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: draw_page.py <session_folder> < project.json", file=sys.stderr)
        return 1
    try:
        project = json.loads(sys.stdin.buffer.read().decode("utf-8"))
        page = draw(Path(sys.argv[1]), project)
        sys.stdout.buffer.write(json.dumps(page, ensure_ascii=False).encode("utf-8"))
    except Exception as e:  # noqa: BLE001 the viewer shows the reason
        print(f"{type(e).__name__}: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
