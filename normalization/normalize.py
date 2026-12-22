"""Top-level normalization entry point (§7).

Usage:
    python normalize.py <session_folder> [--taxonomy path/to/taxonomy.yaml] [--mine]
        [--library path/to/library/activities.json]

Pipeline:
    1. Load events.jsonl, sort by timestamp
    2. Assign case_ids via marker stream walk
    3. Apply taxonomy classification rules
    4. Collapse adjacent identical events
    5. (optional --mine) Mine the drafted steps, write process_map_step.bpmn
       and process_map_screen.bpmn, the same map in one row
    6. Compute statistics, write stats.json

Output goes into <session_folder>/ alongside the raw data. Re-runnable
against an updated taxonomy without recapture (§6.3) -- raw events.jsonl
is never modified.

A run changes the project folder only when it succeeds: annotations.json,
stats.json, analysis.json and process_map_step.bpmn (and library.json, the
project's copy of the activity library its first analysis makes, contract
C21) are staged beside their names and moved into place together as the
run's very last act (session_io.Staging). A run that fails, or that the
viewer stops (Cancel kills the process), leaves every one of them as it was;
the next run removes what a stopped run staged. normalize.log records every
run.

Exit codes (contract C13). Codes 1 to 3 below report the error as one stderr
line starting with "[normalize] ERROR:"; an unexpected crash also exits 1,
with a Python traceback. Only 0 changes the project's outputs.
    0  success
    1  usage error, or the folder is not a session folder
    2  annotations.json exists but cannot be read; nothing was written
    3  a requested export (--pdd-out, --tech-out) failed; nothing in the
       project was changed and the export was not written
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

# Python embeddable distributions do not auto-add the script's directory
# to sys.path (the ._pth file overrides default behavior). Add it ourselves
# so sibling modules (case_assignment, classification, ...) import cleanly
# whether we run under regular Python or the bundled embeddable.
sys.path.insert(0, str(Path(__file__).resolve().parent))

# The pipeline stages (pipeline_stages.py) own the case-assignment /
# classification / step / stats / mining imports now; normalize() only
# orchestrates. It keeps the few it still touches directly: logging setup and
# the self/ignored-process filter it runs inline.
from log_setup import setup_logging
from process_filter import filter_excluded
# Session-folder I/O + marker-edit replay live in focused sibling modules
# (god-file decomposition, continues F4). Re-imported here so normalize.X and
# `from normalize import X` keep resolving and every internal call site is
# unchanged.
from session_io import (
    _coerce_event_shape, load_events, load_manifest, load_annotations,
    write_annotations, compute_screenshot_hashes, AnnotationsUnreadable,
    has_recording, Staging, clear_staged, long_path, plain_path, plain_streams,
)
from marker_edits import apply_marker_edits
from library import project_library
from pipeline_config import (
    _step_ignored_processes, _excluded_ranges,
    _DEFAULT_CALIBRATION, _calibration, _step_calibration_kwargs,
)


# load_events / _coerce_event_shape / load_manifest / load_annotations /
# write_annotations live in session_io.py (re-imported above).


# _step_ignored_processes / _excluded_ranges / the F3 calibration surface
# (_DEFAULT_CALIBRATION / _calibration / _step_calibration_kwargs) live in
# pipeline_config.py (re-imported above).


# compute_screenshot_hashes lives in session_io.py (re-imported above).


# apply_marker_edits lives in marker_edits.py (re-imported above).


# The named pipeline stage helpers live in pipeline_stages.py (god-file
# decomposition; completes the F4 split). Imported here so the (now thin)
# normalize() orchestrator calls them as before and `normalize._run_*`
# resolves unchanged.
from pipeline_stages import (
    _run_coalesce, _run_case_assignment, _init_existing_anno,
    _run_step_segmentation, _run_classification,
    _run_stats, _run_analysis, _run_mining_exports, ExportFailed,
)


def normalize(
    session_folder: Path,
    taxonomy_path: str | None = None,
    mine: bool = False,
    pdd_out: str | None = None,
    pdd_map_image: str | None = None,
    pdd_tobe_image: str | None = None,
    library_path: str | None = None,
    pdd_map_images: str | None = None,
    tech_out: str | None = None,
    handoff: int | None = None,
    pdd_attachments: str | None = None,
) -> dict[str, Any]:
    """Run the pipeline on one session folder. `library_path` is the app's
    activity library (contract C21, --library): a project without its own
    library.json gets a copy of it, committed with the run, and the run
    uses the project's copy whenever there is one (library.project_library).
    `pdd_map_images` is the manifest of the maps' pictures for the PDD
    (contract C19): the main map's, and one per sub-process. `tech_out` is
    the Technical details workbook to write and `handoff` the hand-off
    version the PDD and the workbook are made for (contract C20).
    `pdd_attachments` is the folder beside the PDD its attachments travel
    in: the PDD links their names there (2.0.1)."""
    events_file = session_folder / "events.jsonl"
    if not events_file.exists():
        raise FileNotFoundError(f"events.jsonl not found in {session_folder}")

    # RP-04: read annotations.json first. If it is present but unreadable this
    # raises AnnotationsUnreadable before anything, normalize.log included, is
    # written into the session folder.
    annotations = load_annotations(session_folder)

    setup_logging(session_folder=session_folder)

    manifest = load_manifest(session_folder)
    worker_id = (manifest.get("config", {}).get("worker") or {}).get("id", "unknown")
    # Contract C16: a video or blank session (manifest.source) has an empty
    # events.jsonl and no recording to measure.
    recorded = has_recording(manifest)

    # What a stopped run staged is not the project's: it goes before this
    # run stages its own outputs.
    if clear_staged(session_folder):
        print("[normalize] removed the outputs a stopped run had staged")
    staging = Staging(session_folder)
    try:
        result = _normalize_staged(
            session_folder, annotations, manifest, worker_id, recorded, staging,
            taxonomy_path=taxonomy_path, mine=mine, pdd_out=pdd_out,
            pdd_map_image=pdd_map_image, pdd_tobe_image=pdd_tobe_image,
            library_path=library_path, pdd_map_images=pdd_map_images,
            tech_out=tech_out, handoff=handoff, pdd_attachments=pdd_attachments)
    except BaseException:
        staging.discard()
        raise
    # The run's last act: its outputs replace the project's together.
    staging.commit()
    print("[normalize] moved the outputs into the project folder")
    return result


def _normalize_staged(
    session_folder: Path,
    annotations: dict[str, Any],
    manifest: dict[str, Any],
    worker_id: str,
    recorded: bool,
    staging: Staging,
    *,
    taxonomy_path: str | None,
    mine: bool,
    pdd_out: str | None,
    pdd_map_image: str | None,
    pdd_tobe_image: str | None,
    library_path: str | None,
    pdd_map_images: str | None,
    tech_out: str | None = None,
    handoff: int | None = None,
    pdd_attachments: str | None = None,
) -> dict[str, Any]:
    """The pipeline's stages, each output staged (normalize() commits them)."""
    # Contract C21: the project's activity library (its library.json, else a
    # copy of the app's, staged with the other outputs, else none).
    library = project_library(session_folder, library_path, staging)
    events_file = session_folder / "events.jsonl"
    raw, dropped_lines = load_events(events_file)
    print(f"[normalize] loaded {len(raw)} raw events")
    if dropped_lines:
        print(f"[normalize] WARNING: dropped {dropped_lines} malformed JSONL line(s); see warnings above")

    cal = _calibration(annotations)
    session_id_str = manifest.get("session_id", "")

    # Stage 1.0: drop PDT's own interactions (operator panel / label picker /
    # dialogs) + any analyst-excluded process/window from the DERIVED stream.
    # Raw events.jsonl is immutable, so re-analyzing cleans an existing session.
    # Done BEFORE coalesce/case-assignment so the self-capture noise never mines
    # into phantom steps or pools into the __nocase__ bucket (which exploded the
    # single-case map into a gateway flower).
    raw, exclude_report = filter_excluded(raw, manifest, annotations)
    if exclude_report.get("excluded_count"):
        print(f"[normalize] excluded {exclude_report['excluded_count']} self/"
              f"ignored-process event(s) ({exclude_report['by_process']})")

    # Stage 1a: coalesce typing bursts, leave out the recorder's noise (what
    # the user did not do) + apply annotation marker edits.
    coalesced, edited, edits_applied, noise = _run_coalesce(raw, annotations, cal)

    # Stage 2a/3: marker-based case assignment + app-vocab enrichment (with
    # the implicit run of a session without a recording, C16).
    with_cases, cases, vocab_summary = _run_case_assignment(
        edited, session_id_str, manifest)

    existing_anno = _init_existing_anno(annotations, session_id_str)
    # Additive, regenerated each run: what the self/ignored-process filter dropped.
    existing_anno["process_exclusions"] = exclude_report

    # Step drafting (the C1 rule, then the library's names, C21), then
    # persist annotations.
    merged_steps, total_interactions, draft_summary = _run_step_segmentation(
        with_cases, cases, existing_anno, session_id_str, cal, session_folder,
        recorded=recorded, staging=staging, library=library)

    # Taxonomy classification + analyst overrides + the per-window collapse.
    classified, collapsed, taxonomy, taxonomy_report = (
        _run_classification(with_cases, annotations, taxonomy_path))

    # Statistics summary + stats.json.
    summary, stats_path = _run_stats(
        session_folder, classified, cases, existing_anno, taxonomy,
        taxonomy_path, taxonomy_report, worker_id, raw, dropped_lines,
        collapsed, total_interactions, edits_applied, merged_steps,
        coalesced, vocab_summary, draft_summary=draft_summary,
        recorded=recorded, staging=staging, recorder_noise=noise)

    # analysis.json: the transaction check, the capture detail, the PDD's
    # rows of sections 5 and 6 and the steps they were measured from.
    analysis_result = _run_analysis(
        session_folder, classified, existing_anno, summary, manifest,
        cases=cases, recorded=recorded, staging=staging,
        library_version=library.version)

    # The step-level BPMN (--mine) + the requested PDD and Technical details
    # exports. A failed export raises ExportFailed, and the run then commits
    # nothing.
    _run_mining_exports(
        session_folder, existing_anno, mine, summary, manifest,
        analysis_result, pdd_out, pdd_map_image, pdd_tobe_image,
        events=classified, pdd_map_images=pdd_map_images, staging=staging,
        tech_out=tech_out, handoff=handoff, library=library,
        pdd_attachments=pdd_attachments)

    return {
        "session_folder": plain_path(session_folder),
        "events_in": len(raw),
        "events_out": sum(1 for e in collapsed if e.get("type") == "activity"),
        "cases": len(cases),
        "outputs": {
            "stats": plain_path(stats_path),
        },
    }


def _fail(code: int, message: str) -> None:
    """Contract C13: report an error as ONE stderr line, then exit."""
    one_line = str(message).replace("\r", " ").replace("\n", " ")
    print(f"[normalize] ERROR: {one_line}", file=sys.stderr, flush=True)
    sys.exit(code)


def _version(text: str) -> int:
    """--handoff's value: a version number, 1 or more."""
    try:
        value = int(text)
    except ValueError:
        raise argparse.ArgumentTypeError(f"{text!r} is not a version number") from None
    if value < 1:
        raise argparse.ArgumentTypeError(f"{text!r} is not a version number (1 or more)")
    return value


class _ArgumentParser(argparse.ArgumentParser):
    """argparse exits 2 on a usage error, but C13 reserves exit code 2 for an
    unreadable annotations.json, so a usage error exits 1 here."""

    def error(self, message: str) -> None:  # overrides the argparse hook
        _fail(1, f"{message} (run normalize.py --help for the options)")


def main():
    parser = _ArgumentParser(
        description="Normalize a captured process-discovery session into drafted steps, "
                    "stats and analysis."
    )
    parser.add_argument("session_folder", type=Path, nargs="?",
                        help="Path to the session folder.")
    parser.add_argument("--taxonomy", type=str, default=None,
                        help="Path to taxonomy.yaml. Falls back to no classification.")
    parser.add_argument("--mine", action="store_true",
                        help="Mine the drafted steps into the step-level BPMN, "
                             "process_map_step.bpmn. Without this flag no BPMN is written.")
    parser.add_argument("--pdd-out", type=str, default=None,
                        help="Write PDD .docx to this path.")
    parser.add_argument("--pdd-map-image", type=str, default=None,
                        help="PNG of the process map to embed in the PDD's As-Is map section.")
    parser.add_argument("--pdd-map-images", type=str, default=None,
                        help="A JSON manifest of the maps' pictures for the PDD, "
                             '{"maps": [{"path": [<node>, ...], "png": "<file>"}]}: path [] is '
                             "the main map (printed in place of the single map picture), any "
                             "other path a sub-process's map, printed in its chapter. An entry "
                             "whose file is missing is left out: that map prints as a table.")
    parser.add_argument("--pdd-tobe-image", type=str, default=None,
                        help="PNG of the To-Be map the analyst drew (ADR-0019), embedded "
                             "in the PDD's improvement and automation scope section.")
    parser.add_argument("--library", type=str, default=None, metavar="PATH",
                        help="The app's activity library (library/activities.json, contract "
                             "C21). A project without its own library.json gets a copy of it "
                             "with this analysis; from then on the project's copy is used and "
                             "never replaced. A run of drafts whose screens an activity lists "
                             "becomes one draft named from it. Optional: a missing or invalid "
                             "file prints a warning, is not copied and the analysis uses no "
                             "library.")
    parser.add_argument("--tech-out", type=str, default=None,
                        help="Write the Technical details workbook (.xlsx) to this path: the "
                             "reference transaction's recorded controls, the data fields per "
                             "transaction, the re-keyed values and the applications (contract C20).")
    parser.add_argument("--handoff", type=_version, default=None, metavar="N",
                        help="The hand-off version (annotations.handoffs) the PDD and the Technical "
                             "details are made for: they read \"Version N, handed off <date> by "
                             "<name>\". Without it they are a working copy.")
    parser.add_argument("--pdd-attachments", type=str, default=None, metavar="DIR",
                        help="The folder beside the PDD its attachments travel in, relative to "
                             "the PDD (the viewer's PDD zip: Attachments; a hand-off: the project "
                             "folder's attachments): each attachment's name in the PDD links to its "
                             "file there. Without it the names are plain text.")
    args = parser.parse_args()

    # Every path of the command line becomes an extended-length path, once,
    # so the pipeline works in a project folder past 260 characters
    # (Windows without LongPathsEnabled, as on a locked-down laptop); every
    # path made from these inherits it. What is shown stays plain: stdout
    # and stderr go through session_io.plain_path. --pdd-attachments is not
    # a path to open: it is the link the PDD writes, relative to the PDD.
    plain_streams()
    if args.session_folder is not None:
        args.session_folder = long_path(args.session_folder)
    for name in ("taxonomy", "pdd_out", "pdd_map_image", "pdd_map_images",
                 "pdd_tobe_image", "library", "tech_out"):
        value = getattr(args, name)
        if value:
            setattr(args, name, str(long_path(value)))

    setup_logging()

    if not args.session_folder or not args.session_folder.is_dir():
        # The viewer shows this line; a person calls the folder a project.
        _fail(1, f"{args.session_folder} is not a project folder")
    try:
        result = normalize(
            args.session_folder,
            taxonomy_path=args.taxonomy,
            mine=args.mine,
            pdd_out=args.pdd_out,
            pdd_map_image=args.pdd_map_image,
            pdd_tobe_image=args.pdd_tobe_image,
            library_path=args.library,
            pdd_map_images=args.pdd_map_images,
            tech_out=args.tech_out,
            handoff=args.handoff,
            pdd_attachments=args.pdd_attachments,
        )
    except AnnotationsUnreadable as exc:
        _fail(2, str(exc))
    except ExportFailed as exc:
        _fail(3, str(exc))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
