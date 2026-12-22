# Normalization

> Overview level. Field-level formats are in
> [`shared/SCHEMA.md`](../../shared/SCHEMA.md); the decisions behind the
> light version are in [ADR-0029](../adr/0029-ba-helper-refocus.md) and the
> data contracts (C1 to C21) it points to.

## Purpose and entry points

Normalization is the analyst-side Python pipeline. It turns a session folder
into runs, drafted steps, statistics and the analysis, writes the step-level
process map, and renders the PDD. The viewer runs it through
[`viewer/python-runner.js`](../../viewer/python-runner.js) with the bundled
Python; it also runs from a shell. There is no Analyze button: the viewer
runs the pipeline by itself when a session opens without a current analysis
(none, or one from an older pipeline), after Apps outside the process,
after a time range is left out or included again (and after an undo of
either), inside Draw the To-Be map, and before a PDD export, a map export or a hand-off
when the step map is missing or older than the steps. Apply marker changes
runs it on request; Help, Troubleshooting has Re-analyze for a stuck state.
A project opened read only (a hand-off, contract C20) is never analyzed.

### `normalize.py` (contract C11)

```
python normalize.py <session_folder> [--taxonomy <taxonomy.yaml>] [--mine]
    [--pdd-out <path.docx>] [--pdd-map-image <path.png>] [--pdd-map-images <maps.json>]
    [--pdd-tobe-image <path.png>] [--library <activities.json>]
    [--tech-out <path.xlsx>] [--handoff <N>] [--pdd-attachments <dir>]
```

| Flag | Effect |
|---|---|
| `--taxonomy` | Activity classification rules. Without it nothing is classified. The viewer always passes the bundled `taxonomy.yaml` (or `sample-taxonomy.yaml` when that is missing). |
| `--mine` | Also write `process_map_step.bpmn`, the step-level map. Every analysis the viewer runs passes it; its PDD export does not (it analyzes first when the map file is missing or older than the steps). |
| `--pdd-out` | Render the PDD to this `.docx` path. |
| `--pdd-map-image` | A picture of the As-Is map, printed as section 3.1. The viewer passes the edited As-Is copy when one is chosen, else the step map (`process_map_step.bpmn`) drawn off screen by bpmn-js. |
| `--pdd-map-images` | Contract C19: a manifest of the maps' pictures, `{"maps": [{"path": [<node>, ...], "png": "<file>"}]}` (a relative file is read from the manifest's folder). Path `[]` is the main map's picture and wins over `--pdd-map-image`; any other path is a sub-process's map, printed in its chapter. An entry whose file is missing is left out, and that map prints as a table; an unreadable manifest gives a warning and no pictures. The viewer renders one picture per numbered map. |
| `--pdd-tobe-image` | A picture of the To-Be map, printed as section 7.1. The viewer passes the copy chosen as To-Be. |
| `--library` | Contract C21: the app's activity library, `library/activities.json` (`resources/library/activities.json` in the packaged viewer). A project folder without its own `library.json` gets a copy of it with this analysis (staged with the other outputs, so only a run that succeeds leaves it); from then on the project's copy is used, with or without the flag, and never replaced, so a newer app library never changes an existing project. A file that is missing or fails a check prints one warning, is not copied, and the run uses no library (the drafting below is then unchanged). The viewer passes it on every run. It replaced `--names`, the remembered-names store of contract C4, which is removed: `--names` is now a usage error. |
| `--tech-out` | Contract C20: write the Technical details workbook (`.xlsx`) to this path (`tech_details.py`, below): the recorded controls of the steps the PDD describes, the data fields per transaction, the re-keyed values and the applications. A requested export like the PDD: a failure exits 3 and changes nothing. The viewer passes it for Export, Technical details (.xlsx) and for a hand-off. |
| `--pdd-attachments` | 2.0.1: the folder beside the PDD its attachments travel in, relative to the PDD. Each attachment's name, under its step and in the last section, becomes a link to `<dir>/<file>` (the path encoded), and the section says where the files are. The viewer passes `Attachments` when it exports the PDD of a project with attachments as a zip (`pdd-zip.js`), and `<project folder>/attachments` for a hand-off, whose zip holds the project folder beside the PDD. A value that leaves the PDD's folder (absolute, or `..`) is ignored; without it the names are plain text. |
| `--handoff` | Contract C20: the hand-off version (an entry of `annotations.handoffs`) the PDD and the Technical details are made for: they read "Version N, handed off <date> by <name>". Without it (or for a version the project does not hold) they are a working copy: "Working copy after version N", or "Working copy, not handed off yet". A value below 1 is a usage error. The viewer passes it only for Export, Hand off... |

Exit codes (contract C13): **0** success; **1** a usage error or a folder
that is not a project folder (an unexpected crash also exits 1, with a
traceback); **2** `annotations.json` exists but cannot be read, and nothing
was written, `normalize.log` included; **3** a requested export failed, and
nothing in the project was changed. Errors are one stderr line starting
`[normalize] ERROR:`. The viewer treats any non-zero exit as a failure and
never opens a stale export.

A run changes the project only when it succeeds (lane FX1): every output
(`annotations.json`, `stats.json`, `analysis.json`,
`process_map_step.bpmn`, and the project's first copy of the library,
`library.json`) is staged beside its name as `<name>.pdt-staged`
(`session_io.Staging`) and moved into place together as the run's very last
act, `analysis.json` last. A run that fails removes what it staged; a run the
viewer stops (Cancel kills the process, so nothing runs after) moves
nothing, and the viewer (`viewer/staged-outputs.js`) and the next run remove
what it staged. So Cancel leaves the steps and the map exactly as they
were. Only `normalize.log` records every run.

Flags removed with their features: `--canonical`, `--phase-bpmn-out`,
`--step-csv-out`, `--memo-out`, `--bootstrap-vocab-out`, `--vocab-id`,
`--vocab-name`, `--bootstrap-vocabs-json` and `--step-bpmn-out`.

### `transcript_import.py` (contract C8)

```
python transcript_import.py <session_folder> <transcript_file> [--out <name>]
```

Parses a Teams `.vtt` or `.docx` transcript into timestamped, speaker-tagged
segments with the standard library only, copies the original byte for byte
to `transcript/<original name>` (a free name, "meeting (2).vtt", when another
transcript of the project names that one), and writes `transcript.json`
atomically, or the file `--out` names (contract C23, 2.0.6: a project holds
one transcript per video, `transcript-2.json` and on; any other name is a
usage error, exit 1). It
only reads `events.jsonl` and `annotations.json`. Exit codes: 0 imported (one
summary line on stdout); 1 bad arguments or not a project folder; 2 the
transcript is unreadable or its layout unsupported (nothing written); 3
`annotations.json` unreadable or the write failed (the previous transcript
is kept). `parse(path)` is the reusable entry point and writes nothing. The
viewer's Attach transcript runs this CLI with the same Python it uses for
`normalize.py`.

### `golden_check.py`

The session golden. It copies each of the 10 demo sessions in
`sessions/example-aggregate/` to a temp folder, runs `normalize.py --mine
--library library/activities.json` there (the shipped library, which has no
activity, so the golden also proves that an empty library changes nothing),
and compares a projection with `normalization/golden/`: stable
`stats.json` meta counts, the step count, the distinct `process_label` set,
and the step map's task names, its tasks counted by kind (every task of the
demo is a plain `task`, no user task and no manual task: contract C18 as
lane CL amended it), and its start and end
events with the end's name.
Gateway and flow counts are left out because
they move with the pm4py version; the viewer's e2e connectivity check pins
the map's shape instead. Run it with a Python that has the pipeline
dependencies (the bundled one); `--update` rewrites the goldens after an
intended output change only. Detail:
[normalization/golden/README.md](../../normalization/golden/README.md).

## Pipeline stages

`normalize()` in `normalize.py` is a thin orchestrator over the stage
helpers in `pipeline_stages.py`, in this order:

0. **Load.** `annotations.json` first: a file that exists but cannot be read
   stops the run before anything is written (exit 2). Then the manifest, and
   `events.jsonl` sorted by `(timestamp, _seq)`; malformed lines are counted
   and skipped. `manifest.source` says whether the session has a recording
   (below, "Sessions without a recording").
1. **Exclude self and ignored apps** (`process_filter.py`). PDT's own windows,
   the `exclude_processes` lists in the session's config snapshot
   (`interactions.exclude_processes`, or a top-level one) and the analyst's
   `step_filters` (the viewer's Apps outside the process) are dropped from
   the derived stream.
   `events.jsonl` is never rewritten; what was dropped is recorded in
   `annotations.process_exclusions`.
2. **Coalesce, recorder noise and marker edits** (`_run_coalesce`).
   First the interactions the recorder marked as a program's own change
   (`user_acted: false`, counted as `not_the_users`) and a field's
   placeholder read back as its value (a `text_pattern` value that is the
   control's own name, how a web field's hint reaches UI Automation; the
   picker's input showing its hint again once a name is picked, counted as
   `placeholder`) leave (`recorder_noise.leave_out_before_coalescing`), so
   the coalescing never folds the user's value of a field into either.
   Per-keystroke `value_changed` bursts on one control fold into one
   final-value event (`coalesce.py`). Then what the recorder saw that the
   user did not do leaves the derived stream (`recorder_noise.py`, lane
   LF-PIPE; the reasons counted in `stats.json` meta `recorder_noise`): a
   click, choice or toggle with no identity; an empty value (only U+FFFC
   and blanks: an empty web field; a value the recorder did not record, a
   secret, is not empty); a change on the Office ribbon (a NetUI class)
   that mirrors the selection: within 1 s of a change of its program
   outside the ribbon with no click on that control just before it, or a
   value on a ribbon button or slider (the zoom), while a ribbon change
   with nothing else of its program around it is the user's (Word's Bold,
   the Font Size typed) and stays; a desktop choice no click caused; a
   choice in a window without a title (Excel's formula AutoComplete); one action
   reported twice (the same element within 50 ms); a screen rendering (a
   burst of changes from its first empty field on); the screen's reaction
   (a change within 50 ms after the user's change on another element; a
   choice or toggle within 150 ms after a click on another element); a
   dropdown's list item repeating the dropdown's value; the same choice
   twice in a row; an address-bar value on the way to the next (one
   navigation). The millisecond rules leave a log without milliseconds
   alone. An interaction without a window title or program gets them: its
   title names its program, else the interaction before it in the same
   transaction gives both (the one after it, for a transaction's first;
   the address bar lends no title). When the capture app's foreground row
   of that process covers the interaction and began after the interaction
   before, the row's window is newer and gives the title: a click that
   changes the page is often the first thing done on it.
   `annotations.marker_edits` (rename, re-time, delete, insert) are then
   replayed onto the derived marker stream (`marker_edits.py`).
3. **Runs and vocabulary enrichment** (`_run_case_assignment`).
   `case_assignment.py` walks the markers. **Runs never nest:** a start that
   arrives while a run is open ends that run first, and the derived start
   marker records it as `ends_case_id` (no end marker is invented). An end
   closes the open run. Case ids are deterministic (contract C9). Every
   activity and interaction gets `case_ids`: empty, or the one open run. In a
   recording, case detection is markers only: no start marker, no runs. A
   session without a recording and without a start marker gets one implicit
   run instead (C16). App vocabularies then enrich matching interactions
   (`meaningful_name`, `screen_id`, `vocab_flags`, `vocab_semantics`), and
   `app_names` gives every executable in the recording a readable name.
4. **Step drafting** (`_run_step_segmentation`, contract C1). Within each
   run, `step_suggest.auto_suggest_steps` walks the interactions in time
   order. A step is a stretch on one screen of one app, ending (a) at a commit
   interaction, inclusive (`invoked` on a Button, SplitButton, MenuItem or
   Hyperlink that names itself, or a vocab entry with `completion: true`);
   (b) at the first interaction on another screen, exclusive; or (c) at the
   end of the run. A screen is the vocab's `screen_id`, else the window
   title through the shared value rules (`shared/screen-label-patterns.json`:
   record numbers and the browser's name go), else the program's readable
   name. Interactions outside every run are drafted the same way with
   `case_id: null`. Each draft carries `draft_key`, `name_source` and
   `end_reason`. Lane LF-PIPE: screens whose titles carry a value no rule
   sees (a customer's name) are one screen when drafts of different
   transactions end at the same commit of one app on them and no
   transaction visits two of them (`step_suggest.value_free_screens`: the
   words the titles share, an ellipsis where the value was: "New order for
   Contoso Ltd" and "New order for Northwind Traders" read "New order for
   …"; a record's name in "Contoso Ltd | Account | Salesforce" goes with
   its separator: "Account | Salesforce"); links (or list items) named by
   the record they open ("VPN drops every hour (In progress)" in a ticket
   queue) are one commit when their names differ between transactions and
   the step after each is on one screen (`step_suggest.value_free_commits`:
   the words the names share, else "Open a record", in the name and the
   `draft_key`), and a link named by a record's number alone reads "Open a
   record"; a screenshot taken at a click goes to the draft of that click,
   first of its screenshots when the draft ends on it (C32); every other
   screenshot, the recorder's and the SME's, goes
   to the draft whose span holds it, else the draft it precedes, else the
   last one (`_attach_screenshots`); a step's `grain_keys.app` is its
   program or `(app)`, never a word of a title. A draft's name comes from a step the analyst named in this
   session with the same key (`step_suggest.session_names`: typed names
   before accepted ones, the pattern run's first), with `name_source:
   "remembered"`, else from the work done in it (`_work_name`: "Enter Status
    and date" where the button only says Save, "Filter by Owner",
   "Search by Customer ID"; the fields of every draft with the key), else
   from the rule's default name, the screen and the button. So names travel
   with the session folder. A draft that only signs the user in
   (`_mark_sign_ins`) is left out by the merge: hidden
   (`_leave_out_sign_ins`), and Unhide brings it back for good. `draft_summary()` counts the fresh drafts for the P1
   probe; `_merge_steps()` keeps every analyst-owned step (`confirmed`,
   `edited`, `manually_authored`, `hidden`), drops a fresh draft that
   overlaps one, names runs of the drafts left from the project's activity
   library (below), lets a fresh draft inherit the `step_id` of the step it
   re-covers, and restamps `process_label` and `grain_keys` on every step.
   **The activity library** (contract C21, `step_suggest.library_drafts`):
   drafts are consecutive when they are in one run with no dropped draft
   between them (so a run never reaches across an analyst's step); a
   screen repeated back to back counts once; read left to right, at each
   draft the longest run of drafts whose `draft_key`s equal the screens of
   an activity becomes one draft with the activity's name, `name_source:
   "library"`, `library_activity` (the activity's id), `draft_keys` (the
   run's screens, a repeat once; no `draft_key`), the span and the evidence
   of the run, the narration of its actions as its description and the
   `end_reason` of its last draft. A draft no run matches is unchanged, and
   a library without screens (the shipped one) changes nothing. The named
   draft is made before the drafts inherit their ids, so it keeps its
   `step_id` from one analysis to the next; a link (C17) of a kept step to
   a draft of the previous analysis that is now inside a named draft points
   at the named draft. A draft that still
   carries a step flow key (`only_when` or `links`, contract C17) is the
   analyst's: it is kept as `edited`, so no analysis drafts the flow away;
   so is a draft that carries `sub_steps` (contract C19, a sub-process),
   and one that carries a line of `information` (contract C26), which the
   pipeline never writes and keeps as it is.
   A preserved step keeps its sub-steps as they are; each sub-step, at
   every depth, gets its `process_label` by the main level's rule (a
   drafted sub-step's `action_key` counts like a `draft_key`).
   `restamp_preserved_case_ids` (C9) moves a preserved step whose run no
   longer exists to the run that holds its start (lane FX1: even when the
   step runs on past that run's end), a step without a time in a session
   without a recording to the first run (C16), then gives every sub-step its
   parent's `case_id`. A group of steps (C19) is a preserved
   step whose span and evidence are its members', so the fresh drafts of
   the grouped interactions are dropped. The merged steps are written to
   `annotations.json` here. The statistics and the analysis read the main
   level only; the step map and the PDD read the sub-processes too
   (below).
5. **Classification** (`_run_classification`). Taxonomy rules
   (`classification.py`) plus any `classification_overrides` an older file
   carries, then the collapse of adjacent identical activity events (the
   `collapsed_activity_count` in `stats.json` meta). Classification is an
   internal engine with no editing UI (AD-16): drafting does not use it; the
   activity statistics do.
6. **Statistics** (`_run_stats`). `stats.json`: activity, run, step, variant,
   outlier and rework statistics plus `meta`, including
   `step_state_breakdown`, `draft_summary` and `app_names`. The step
   variants use every visible (not hidden) step; the step durations use the
   visible steps that have a time. A stretch the analyst left out of the
   analysis (`annotations.excluded_ranges`) is cut out of the recorded
   activity rows first (`stats_compute.clip_excluded`: a row loses exactly
   the part inside it), and only then are the rows merged into one row per
   activity occurrence for the activity statistics (lane FX1). A run's active
   time counts every activity row by its overlap with the run's span, clipped
   to it, less the measured idle time (lane FX1: the capture app writes the
   first stretch a moment before its Transaction 1 marker, so filing a row
   under the run open at its start lost it).
7. **Analysis** (`_run_analysis`). `analysis.json`: what the viewer and
   the PDD read. The transaction check (`case_quality.py`, the Process page's message and
   the checklist) and the apps the recorder saw with less detail
   (`capture_detail.py`, `coverage_caveat`, the warning on the Document's
   project card) read the derived stream without the stretches left out of
   the analysis. A stage that fails writes its key as `null` and one entry in
   `stage_errors` (contract C12). Lane FX1 cut the analysis layer nothing read
   (the facts, the findings, the step-based estimates and `pdd_findings`),
   and 2.0.1 the rows of the PDD's sections 5 and 6 the Overview showed
   (`pdd_data`, `pdd_time`) with the signature of the steps they were
   measured from (`steps_signature`): the PDD's sections are the
   document's alone. `library_version` is the version of the activity
   library the run used (C21), `null` without one. `format` is
   `pipeline_stages.ANALYSIS_FORMAT`, 8: the viewer analyzes a project again
   as it opens when its `analysis.json` carries a lower one.
8. **Step map, PDD and Technical details** (`_run_mining_exports`). With
   `--mine`, `bpmn_observed.py` writes `process_map_step.bpmn` from the
   visible steps that belong to a run (below). With `--pdd-out`,
   `pdd_export.write_pdd` renders the PDD, and with `--tech-out`,
   `tech_details.write_tech_details` writes the workbook (only when a sheet
   after About holds a row: a project without a recording gets one once a
   step lists information, contract C26), both for the
   `--handoff` version when one is given; a failure of either raises, and
   the run commits nothing (exit 3).
9. **Commit** (`normalize.normalize`). The staged outputs move into place
   together, the run's last act.

**Gone from the pipeline** ([ADR-0029](../adr/0029-ba-helper-refocus.md)):
the event-log export (`events.xes`, `events.csv`), the activity-level
`process_map.bpmn`, `dfg.json` and the per-case maps under `process_maps/`
(the viewer draws its map from the steps and no longer reads them); nested
runs; anchor-based case detection; suggested markers and anchor candidates;
canonical matching and drift markers; phases; PII masking; the EUR-ROI stage;
the PDD's findings section; and (lane FX1) the analysis layer nothing read:
the facts, the findings detectors, the waste, time study, segments,
automation and efficiency estimates, the repeated-sequence motifs, the
findings memo model and `pdd_findings`, and the drafts' `suggestion_reason`.
Older session folders may still hold the removed files and keys; nothing
reads them.

## The step map (`process_map_step.bpmn`, contracts C15, C17, C18, C19)

`bpmn_observed.write_observed_bpmn` builds one trace per run from the run's
visible steps, labelled by `process_label`, in the run's step order (time,
then `order` for the steps without a time), a step repeated back to back
counted once. One run is drawn as a plain sequence; two or more runs are
drawn from the step flow edges (below): sequence flows and exclusive
gateways, each branch named by how many transactions took it. Lane LF-PIPE
(#9): the inductive miner is gone; it read the varying order of steps
between transactions as parallel work, while every recorded transaction is
one sequential trace. Steps outside every run are left out.

**The flow the analyst set (C17).** When the steps carry a condition
(`only_when`) or links (`links`) that change the map
(`step_flow.changes_map`: an edge with a label, or one no transaction
took), the map is drawn from the step flow edges even for one run, with
room for the labels. `step_flow.flow_edges` is the rule the viewer's live map uses
too (`shared/flow-links-golden.json` pins both): the consecutive steps of
each transaction, a condition on the edge into its step with an
"otherwise" edge around it, a link from its step to the target or to the
end, one edge per pair of map nodes with its labels joined by " or ". An
exclusive gateway goes after a step with several ways out and before a
step with several ways in; each label (a condition, "otherwise", a link's
`when`) names its flow, cut after a whole word within 48 characters and
whole in the flow's documentation.

**Decisions (C17 as contract C31 amended it).** Steps one after the other
under one condition are one side of one decision: the way around goes past
all of them, and a way around that comes to a step with another condition
meets that condition. A link that always holds (`always_to`) takes the place
of the edge to the next step. Where all the ways of one decision can be taken
from several steps, those steps come to one merge gateway and the decision
leaves one split after it (`bpmn_observed._meet`), so three conditions in a row
are three pairs of gateways and no line crosses another. A side that ends
(`ends` on its edge) has an end event of its own, without a name.

**A stretch left out of the analysis (lane FX1).** A stretch the analyst
left out (`annotations.excluded_ranges`, cut to a transaction's span with
`step_flow.left_out_stretches`) cuts that transaction's trace: no edge joins
the step before it to the step after it, none runs from the start into the
first step after a stretch that opens the transaction, and none from the
last step before a stretch that closes it into the end
(`step_flow.cut_positions` places a stretch among the steps as the
differences do). The steps done in it were not drafted, so a whole trace
would draw a path no transaction took. When the cuts change the map
(`step_flow.cuts_change_map`), it is drawn from the cut edges, as for a flow
the analyst set; the viewer's live map cuts its traces by the same rule, and
the PDD's table of the map (3.1 without a picture) too.

`mining.export_bpmn` writes valid BPMN 2.0 with diagram interchange and its
own pure-Python layout: left to right, wrapped into rows when one row would
print its labels below 8.5 pt on a landscape page, every flow routed around
the boxes, and every element and name placed clear of the boxes, the lines
and the other names. What a BPMN tool receives besides the shapes:

- **Tasks** named by the step names (the system stays out of the name, so
  an import into a BPMN tool stays clean). A task is a `manualTask` (BPMN's
  hand marker) when every step it stands for was done outside every system:
  added by hand (manually authored, no recorded interaction) with no system
  set; else a plain `task`, a step done in a system (C18 as lane CL amended
  it: a `userTask` on every recorded step put the same person marker on
  every box). A step's stored `automation` (contract C25's choice, cut on
  2026-11-13) changes no kind: the map has no `serviceTask`.
- **Who does a task** (contract C25): a short text annotation under the
  task (`TextAnnotation_doneby_<k>`, joined by `Association_doneby_<k>`
  falling from the task's bottom, 18 px in from its left side) naming the
  step's `done_by`, else the recording's role (`step_context.recording_role`,
  passed as `StepContext(role=...)`), the task's notes under it and its
  files right of it. When every labelled task of a map is done by the same
  one, the map says it once, "Done by: <who>", `TextAnnotation_doneby`,
  joined to nothing and placed clear of the map's system label: the system
  label's rule (`bpmn_observed._said_once`).
- Each task's `<bpmn:documentation>`: the step's analyst description (the
  pattern run's first), then one line "System, screen. In N of M
  transactions, T on average." (no run count for the implicit run, no time
  when no step of the task has one).
- **Events.** The start event is named from the first line of the
  document's `trigger` (unnamed while it is empty), the main end event from
  the first line of `result`, else "End". A link to the end from a step no
  transaction ended at gets an end event of its own, named by its `when`
  (cut like a flow name, whole in its documentation; the flow into it
  carries no name, so the `when` is said once). A link without a `when`,
  or from a step where a transaction ended, goes to the main end.
- **Branch names.** A branch leaving a gateway without a declared name says
  "N of M transactions", the transactions that took it (not counted in the
  implicit run of a session without a recording).
- **The system a task is done in** (C18 as 2.0.1 amended it): a short
  text annotation above the task naming the system
  (`TextAnnotation_system_<k>`, joined by `Association_system_<k>`), which
  a process manager changes by typing in any BPMN tool. When every task of
  a map that is done in a system is done in the same one, the map says it
  once instead: one text annotation "System: <name>" joined to nothing
  (`TextAnnotation_system`, inside the map where there is room, else
  beside or under it), and no task gets a label. A manual task keeps the
  hand marker and gets no label. The map has no colours (no `bioc:fill` or
  `bioc:stroke`) and no legend: no BPMN editor could change a colour, so an
  edited map kept the wrong ones, and `write_observed_bpmn` no longer takes
  the library's application order.
- **Waste** (lane FX3): a task a visible step of which is flagged as waste
  has a text annotation "Waste" above it (`TextAnnotation_waste_<k>`, its
  documentation "Flagged as waste: this step should not be needed.",
  joined by `Association_waste_<k>`), right of its system label, or level
  with the task's left side when it has none.
- **Notes** (C18): the analyst's notes on a task's steps (`analyst_notes`
  with a `step_id`) are one text annotation under the task
  (`TextAnnotation_<n>`), the association falling from the task's bottom:
  one note per line, the text cut after a whole word within 90
  characters, whole in the annotation's documentation. A note on a moment
  is on no task.
- **Attachments** (C18): each file attached to a task's steps is a data
  object under it, right of its note when it has one
  (`DataObjectReference_<attachment id>`, named by the label, else the file
  name, documented with `attachments/<file>`), joined by a data input
  association.
- **Gateways.** A flow that turns up or down leaves a gateway from its top
  or bottom corner (and enters one at a corner), one flow a corner, so the
  flows of a gateway part at the gateway (2.0.1: they ran together out of
  its right corner, and a skip hid under the main line). The map keeps
  its merge gateways.
- A step name on several tasks (a transaction that comes back to a step)
  shows its notes and files on the first.

**Sub-processes (C19).** `sub_process_maps.map_tree` lists the project's
maps, the rule `shared/sub-process-maps-golden.json` pins for this module
and the viewer: the main map from one trace per transaction; below it,
consecutive visible steps with one map node are one visit, a visit of a
sub-process node (a step that carries `sub_steps`) gives one trace, its
visible sub-steps, and a sub-process's map is drawn from every visit of its
node at its level; each map has a path of nodes and a number (the
step number, "2", "2.4", or none) and `steps`, the steps the PDD describes
there in the order of the process (`process_steps`: the reference
transaction's first trace, and each step done only in another trace once,
right after the step before it there). Every map
is a plane of the one file (`bpmn_observed._sub_process_planes`, written by
`mining.export_bpmn`, one `_Plane` per map, recursively):

- A sub-process node is a collapsed `bpmn:subProcess` in its parent's map,
  in place of the task: 16 px taller than a task, so its name keeps clear
  of the + marker, its shape `isExpanded="false"`, named by its node,
  documented, labelled with its system and joined to its notes and files
  like a task. It holds its map's model, drawn in a `bpmndi:BPMNDiagram` of
  its own whose plane's `bpmnElement` is the sub-process. A node on several
  tasks is a sub-process on each; the first holds the map.
- The map is chosen as the main one from its own traces (the flow edges
  when the flow set on its steps changes the map, a chain for one trace,
  else the step flow edges); a sub-process with no steps is a start joined
  to an end.
  Its start and main end are unnamed, its early ends named from their
  `when`. Its counts ("In N of M transactions", the branch names) are over
  the transactions that ran the sub-process, not its visits.
- Notes, attachments and system labels as above on every plane: a plane
  whose tasks are all done in one system says it once
  (`Sub<n>_TextAnnotation_system`).
- The main plane keeps its ids, so a file without a sub-process is written
  byte for byte as before. Every id inside a sub-plane starts with
  `Sub<n>_`, n the map's place in `map_tree`'s list, so the ids are unique
  in the file.

It is the file Draw the To-Be map copies (a reference map, ADR-0019),
the map the PDD prints when no As-Is copy is chosen, and the picture
Export's Process map (image) saves then; the viewer draws each with bpmn-js.
The pipeline never touches a copy.

**On the screen** (contract C29, ADR-0031) the Process page draws the same
map at every change, without an analysis: `viewer/map-draw.js` starts
`draw_map.py <folder>` with the annotations, the transactions, the
application names and the manifest on standard input and reads the BPMN from
standard output. The elements are `bpmn_observed.py`'s, as in the file; the
layout is `screen_map.py`'s, in one row. Nothing is written. The file
`process_map_screen.bpmn` that earlier versions wrote is taken out of the
folder when an analysis ends (`session_io._RETIRED`).

**The PDD on the screen** (contract C30, ADR-0032) works the same way:
`viewer/document-draw.js` starts `draw_page.py <folder>` with the project on
standard input and reads the page's blocks and the map's BPMN from standard
output. The text is `pdd_export.py`'s: its section functions write into
`pdd_page.Page`, which stands in for the Word document and keeps blocks
instead of paragraphs. A change to a section changes both
(`test_pdd_page.py` compares them). Nothing is written.

## The PDD (`pdd_export.py`)

A `.docx` a process manager can hand over: tool-neutral (any automation
technology, or none), built around the reference run (the confirmed pattern
run, contract C3), with a grid on every table and a page of its own for each
map picture (landscape when the picture is wide, as large as the page
allows). Hidden steps never appear. The analyst's document fields (C6,
`annotations.document`) fill their places and survive re-export; an empty
field prints a "[To be completed: ...]" gap, and only those fields leave
gaps. The sections, in the reader's order:

1. **Document control.** The process (the document title), the project
   folder, when it was recorded and by whom (C24, B5: the capture
   profile's `worker.name`, `worker.role` and `worker.bu`, each only when
   set, joined by ", ", "Maria Keller, sales assistant, Operations"
   (`recorded_by_of`); without a name, the Windows login), the transactions recorded, whether a video is
   attached, the request: the one the analyst wrote in the document (C6
   `request`, 2.0.1), else the capture's when one was set (AD-30: its name
   and its code, "Invoice intake review (REQ-2026-042)", the capture app's
   defaults never printed), the date generated, and its version (contract C20,
   `handoff_versions.py`): "Version N, handed off <date> by <name>" when it
   is made for a hand-off (`--handoff`), else "Working copy after version N",
   or "Working copy, not handed off yet"; then, once the project was handed
   off, a Version history table (version, date, by, what changed) from
   `annotations.handoffs`.
2. **Purpose and scope.** 2.1 Purpose, 2.2 Scope, 2.3 Trigger, 2.4 Result,
   2.5 Key contacts.
3. **As-Is process.** 3.1 the As-Is map: the picture passed with
   `--pdd-map-image`, else the map from the runs as a table (each step and
   the steps that followed it, with the number of runs) and a line naming
   `process_map_step.bpmn`. 3.2 every step of the main map once, in the
   order of the process (`process_steps`): the steps of the reference run as
   it did them, and each step done only in another run in the place it was
   done there. First the systems the process runs through; then "The steps of
   the process, in order." and, when the first transaction did not do them
   all, "Transaction 1 did not do steps 2 and 4."; then, while a printed step
   is not checked in any transaction (C28), "The analyst has not yet checked
   N of these M steps." (or "these M steps", "this step"; a chapter says it
   too), then one heading per step with its
   context line (the heading reads "Step N: <name>": lane FX1, so a step's
   number never reads as a section's), "Only when ..." when the step has a
   condition (C17), its
   description (C7: the analyst's text; a draft's generated narration is
   left out; without one, the description of the library activity the step
   is, C21), the information it uses or enters (contract C26: one line,
   "Information: Customer number, Order lines.", the fields recorded in it
   and then the lines the analyst typed on it, `step.information`, names
   only, each once whatever its letters' case; a group of steps names only
   the lines typed on it, its chapter its steps'), then (contract C27,
   `step.exceptions`) one line per exception, "Exception: <when>: <then>.",
   which 4.x Exceptions also prints after its field, one paragraph each
   over the printed steps in the process order (`exception_paragraphs`),
   the step map drawing them under the task (`TextAnnotation_exc_<k>`) and
   the Technical details on their Exceptions sheet, its attachments, its
   screenshots, the
   waste flag ("No longer needed.", C25: the step editor's No longer
   needed, `step_context.step_not_needed`, a stored `automation:
   "not_needed"` without a flag read the same), and one line per link: "Then goes back to step N, <name>,
   when ...", "Then goes on to step N ...", "Then skips to step N ..." or
   "The process ends here when ...". A step whose map node is a
   sub-process (C19) ends with "Sub-process: see section 3.<k>.". After 3.2, one
   section per sub-process map with a number, depth first: "3.<k>
   Sub-process <number>: <name>", its map on a page of its own (its picture
   from `--pdd-map-images`, alternative text "As-Is process map,
   sub-process <number>", else the table 3.1 falls back to, counted over
   the transactions that ran it), then its steps by 3.2's rule (the
   reference transaction's first visit, and those done only in other visits
   in their place), headed "Step <number>.<i>: <name>" and printed like 3.2's, a link numbered as the chapter numbers it and an end reading
   "The sub-process ends here ...". A group of steps (C19) prints its name,
   its line, its condition, its description when written, its attachments,
   its flow and the pointer, but not the fields or the screenshots its
   chapter prints.
4. **Variations, rules and exceptions** (sections 4 to 9 read the main
   level only). 4.1 how each other run differed
   from the reference run, in plain sentences under the transaction's name
   (2.0.1, `_variation_lines`): an extra step with the number 3.2 describes
   it under, where and in how many transactions ("Check the stock (step 3)
   is done after Save order, in 1 of 3 transactions."); a different order; a skipped step ("Send the
   confirmation is not done here (it is done in 2 of 3 transactions).");
   a step that happens only under a condition (C17) and was not done ("...
   is not done here: it is done only when <condition>."), which is no
   difference; a step done more often than in the reference run. The runs
   are aligned by draft key, merge key, else label, and then a step whose
   own key the reference lacks but whose name is a reference step's
   (whitespace collapsed, case ignored) is that step (2.0.1,
   `_named_alike`: the analyst named them alike, and the map already drew
   them as one box): the rule the viewer's Process page uses (lane FX1:
   one rule, with the same default reference transaction and the same order
   of steps that start at one moment), pinned by
   `shared/run-differences-golden.json`. The reference run is compared with
   nothing: it says only its stretches left out. A
   run with a stretch left out of the analysis (each excluded range cut to
   its span) says so first, once: "Part of this transaction was left out of
   the analysis (m:ss to m:ss).", and the reference steps inside the
   stretch (after the reference position of the nearest step before it that
   the reference has, before that of the nearest one after it) are not
   listed as skipped.
   4.2 Business rules, 4.3 Exceptions (application errors included).
5. **Systems and information used.** One table, a row per system the
   process uses (the reference transaction's first, else the steps'): the
   information entered in it in the printed steps, named for the
   reader (a field's name; a workbook's cells as one entry, "cells A2 to F5
   of orders.xlsx"), else the first other transaction's entries in it, else
   "none"; no values (`information_section`). Contract C26: the names of
   the lines the analyst typed on those steps (and on their visible
   sub-steps) follow the recorded ones, under their step's system (a step
   with no system under "Not in a system", which read "No system set"),
   each name once; never an example. A project without a recording lists
   them the same way ("System | Information entered", "none" for a system
   none was typed for) once a step has a line, else each system's steps
   ("System | Steps", `_steps_by_system`).
6. **Volume and effort.** The analyst's field (C6 `document.effort`): how
   often the process is done and how long one takes. The recorded times are
   a walkthrough with explanations, not the usual handling time, so the
   document never prints them; the viewer shows them.
7. **Improvement and automation scope.** The analyst's field; then, when a
   value is typed in one system and typed again in another in the same
   transaction, "Re-keyed data" with one sentence per pair of fields and the
   number of transactions that did it; 7.1 the To-Be map picture when one
   was passed.
8. **Notes**, only when written.
9. **Attachments** (numbered 8 without notes), only when the analyst
   attached files: each file's label and name. Nothing is embedded; the
   files stay in the session folder's `attachments/`.

**The step context line** under each step heading: the code of the library
activity the step is ("Code SF-01", contract C21, when the activity has one),
system and screen, who does it (contract C25: "done by Sales assistant", the
step's `done_by`, else the recording's role, left out when nobody is named),
"in N of M transactions", and where it is in the recording
("Transaction 1 at 0:19", the time since the recording started; "0:19 into
the recording" outside every transaction; in a video session the clock is
its videos', back to back, and the implicit run reads "at 1:00"). C23 (2.0.6,
the owner: "Timeline is the core"): never a time in a video file, however
many videos the project has. Each part is left out when it is unknown; a
step without a time has no place in the recording. Document control's Video
row says "Attached", "2 videos" when there are several, or "None". No step prints a time it took (section 6).

**Screenshots.** A step prints one screenshot (lane LF-PIPE: the drafting
now gives every screenshot a step): the one the analyst chose for the PDD
(`step.pdd_screenshot`), else its first (its recorder screenshots come
first, then the ones the analyst added to it), never one taken off the step
(`step.hidden_screenshots`). A path outside the session folder is never
embedded.

**The part that is shown** (contract C32,
[ADR-0034](../adr/0034-what-is-under-the-click.md)). `picture_places.py`
finds, for each recorded picture that says where the click was, the part the
work was in: the button and the fields filled in before it on the same screen,
with enough around them to know the page. A picture without a click is cut to
its window when that is only a part of the screen. The result is `stats.json`
meta `pictures`. `word_picture.py` puts the whole picture in the document,
shown cropped (`a:srcRect`), the click marked by a rectangle grouped with it;
a program that cannot draw the group shows the cropped picture without the
mark. The part is printed up to 6 by 4.2 inches, a whole screen 4.5 wide.

**What an action was on** (contract C32). `control_words.py` says it in the
words on the screen, the rule the viewer's `control-words.js` shares, pinned
by `shared/control-words-golden.json`: `chose "Done" for Status (SO-48213)`, a
cell by its column and its row, a choice as the value of the field it was made
for. A clicked tile ends a step as a button does; a choice in a list never
does.

## The Technical details (`tech_details.py`, contract C20)

A workbook for the developers, beside the project they open in the viewer
(their Solution Design Document is written outside the app), written with `--tech-out` and put in
every hand-off zip. It reads what the PDD reads, through `pdd_export`'s
session, so its step numbers, its fields and its re-keying are the PDD's.
Its sheets:

- **About**: the project, the version line (the PDD's), the reference
  transaction, one line on each sheet and on the recorder's words (identity
  source, confidence, coverage).
- **Steps and controls**: one row per recorded interaction of the steps
  the PDD describes (`pdd_export.printed_roots`; hidden ones and the
  interactions of a hidden sub-step left out), in its order, a sub-step done
  only in another visit after the step that holds the others: the PDD's step number and name
  ("Step 3", and "Step 3.2" for a sub-step its chapter prints), the action
  (Click, Type, Select, Toggle, Focus) and its value (a password field reads
  "typed (hidden)"), the control type, automation id, name and
  class name, the identity source and confidence, the window title, the
  program (`process_name`) and the system (the step's own system first, else
  `shared/system-names.json`), then Activity and Code: the name and the code
  of the library activity the row's step is (C21), empty when it is none;
  then Done by (C25): who does the row's step (its `done_by`, else the
  recording's role; empty when neither is set); then Column, Row, Chosen for
  and Page (C32), empty where the recording does not say.
- **Information** (contract C26, `information_rows`): for each step 3.2
  prints, in its order, and each sub-step its chapter prints (a hidden one
  left out), first the fields recorded in it (once per field in the order
  first entered, pdd_export's entry rule: the value typed as its example,
  the system and screen as where it goes; a password is none), then
  the lines the analyst typed on it: Step ("Step 3: Enter the order"),
  Information, Example, Where it goes, From ("Recorded" or "Typed by the
  analyst").
- **Data fields**: one row per field typed or chosen in a step (a field in
  a step, aligned across the transactions by the step's draft key), with the field's automation id,
  control type, system and screen and step, then one column per transaction
  holding what was entered there (and one for the steps outside the
  transactions when they entered a field).
- **Re-keyed values**: the PDD's re-keyed pairs (`pdd_export.rekey_pairs`,
  the rule its section 7 says), as the source system and field, the target system and
  field, the values so typed again, and in how many transactions.
- **Applications**: one row per program and system the recorded
  interactions ran in: the recorder's `coverage_hint` (rich, basic,
  minimal), whether an interaction came through a remote or terminal
  surface (`capture_detail`'s rule), and the number of the process's steps
  there.

`xlsx_writer.py` writes it with the standard library (the bundled Python has
no spreadsheet library, and none is added): the package parts Excel needs,
inline strings and numbers, a bold header row on a light grey fill (a
two-format `styles.xml`), the header frozen and fixed column widths, through
a temporary file renamed into place.

The PDD prints no analysis finding and reads no analysis stage, so a failed
stage changes nothing in it. The notes the analyst pins to steps and moments
(`annotations.analyst_notes`) are context in the viewer: the PDD leaves them
out, in its text and (lane FX2) in the map pictures the viewer draws for it
(which keep the system labels), while Export's map image and the
BPMN file show a step's notes under its task (above).

## System names (`shared/system-names.json`, contract C14)

One ordered rule list turns an application (its process name, lowercase,
without `.exe`) and a window title into the business system the work
happened in: SAP, Excel, Outlook, and for a browser window the web system
its title names (Salesforce, ServiceNow, Jira, Zendesk). The first matching
rule wins; a rule without a title pattern also names the application itself.
After the web systems' rules and before the browsers' own names, the site
rule (`site: true` with a `drop` list of browser names, 2.0.1) names a
browser window on a site no rule names by the site its title ends with:
the title split at a spaced hyphen, a pipe, an en or em dash or "::", a
last segment naming the browser dropped (zero-width spaces ignored), an
ending "and N more pages" cut, then the last segment ("Order Desk" for the
page "Customer lookup" on Order Desk in Chrome). It names nothing when
fewer than two segments are left (a lone "New Tab" stays Google Chrome) or
when the shared value rules would change the segment (a value, not a
name), and the next rule applies. The step's screen then leaves the site
out ("Customer lookup"). The file's `program_names` (2.0.1) lists the
names Windows gives a program, which the capture app records for the
window in front ("Google Chrome", "Microsoft Excel"), each with the
application a rule knows it by ("chrome", "excel"), so a live recording's
Timeline names a system as its steps do.
`app_names.py` reads it:

- `build_app_names` gives each executable a readable name for `stats.json`
  `meta.app_names`: a rule without a title first, then a vocabulary's name,
  then a window-title segment that names the executable, then the
  capitalized executable name. Never an invented product name.
- `system_name(app, title, names)` names the system of one application and
  window title: the first matching rule (a site rule through `site_name`),
  else the readable name.
- `page_systems` names the browser pages whose title does not name their
  system by their address (the file's `sites`: "Quickbase" for
  acme.quickbase.com), from the address bar's recorded values; its names
  join `meta.app_names` under `"<application>|<window title>"`, and
  `system_name` reads them first. With two windows of one browser open, a
  page takes the address shown last, the most frequent one when it was seen
  under several.

The PDD and the step map name systems through `step_context.py`, which also
derives a step's value-free screen from its window title and prefers a
vocabulary's screen name when it contains the title's screen. A system the
analyst set on a step (`step.system`, C16) wins. The viewer applies the same
rules from the same file (`viewer/system-names.js`, the site rule as
`siteName`).

## Sessions without a recording (contract C16)

A session can also start from a video or from nothing: `manifest.source` is
`"video"` or `"blank"` (absent means `"recorder"`), with an empty
`events.jsonl`. The viewer creates them ("New project from a video..." and
"New empty project..." in the New menu). `session_io.has_recording` tells
the stages apart:

- **The implicit run.** While the derived stream has no start marker, the
  session has one open run covering it all (`case_assignment.add_implicit_run`,
  `case_id` `uuid5(<C9 namespace>, "<session_id>:implicit-run")`), and every
  step belongs to it. `stats.json` marks its row `implicit: true`;
  `analysis.case_quality.mode` is `"implicit"`. A start marker inserted by
  hand replaces it, exactly as in a recording; its steps then move to the
  run that holds their start, and a step without a time to the first run
  (lane FX1), so none falls outside the transactions.
- **Steps without a time.** A step the analyst added may have
  `time_range: null` and an `order`. Every stage orders a run's steps by
  time, then by `order`; the timed figures leave such steps out, and nothing
  prints a time for them.
- **Nothing recorded.** Each run's `active_ms` is `null`; `coverage_caveat`
  is `null` with no `stage_errors` entry; `case_quality` still counts the
  runs, coverage `null`. The PDD says "One transaction (not marked)" for the implicit
  run (the viewer's words, lane FX3) and "Nothing recorded" for a blank
  session, and places each step on the videos' clock in a video session.

What the analyst adds lives in the session folder and travels with it: the
screenshots added by hand (`screenshots/analyst/`,
`annotations.analyst_screenshots`), the attachments (`attachments/`,
`annotations.attachments`), the notes (`annotations.analyst_notes`) and a
step's `system`, `pdd_screenshot`, `hidden_screenshots` and `order`. The
pipeline reads them and never writes them; the viewer writes them. Shapes:
SCHEMA.md.

## Module map (`normalization/`)

| File | Role |
|---|---|
| `normalize.py` | CLI entry point and the thin orchestrator; re-exports the names older callers import from it. |
| `pipeline_stages.py` | The `_run_*` stage helpers and `_init_existing_anno`, which keeps the analyst's blocks and never seeds or rewrites the keys of cut features (contract C10). Heavy optional imports (pm4py, the PDD, the Technical details) stay inside the stage that needs them. |
| `session_io.py` | `load_events`, `load_manifest`, `load_annotations` (raises `AnnotationsUnreadable`), `write_annotations` and `write_json_atomic` (temp file, then `os.replace`), the screenshot hash pass, and `session_source` / `has_recording` (C16). The entry points (`normalize.py`, `transcript_import.py`) take long paths: each path of the command line goes through `long_path` once (Windows' extended-length form, for a folder past 260 characters), and `plain_path` takes the prefix off whatever is shown or written. |
| `pipeline_config.py` | Per-session settings from `annotations.json`: the ignored apps, the excluded ranges, and the calibration block (only `coalesce_idle_ms` and `filter_browser_chrome` still apply; the old segmenter's keys are read and ignored). |
| `process_filter.py` | Drops PDT's own windows and the excluded apps and window titles from the derived stream. |
| `coalesce.py` | Folds typing bursts into one final-value event. |
| `recorder_noise.py` | Leaves out of the derived stream what the recorder saw that the user did not do, and fills the window a click lost (stage 2, lane LF-PIPE). |
| `control_words.py` | What an action was on, in the words on the screen (C32, above). |
| `picture_places.py`, `word_picture.py` | The part of a screenshot that is shown and its place in the Word file (C32, above). |
| `marker_edits.py` | Replays the analyst's marker edits onto a derived stream; an insert becomes a synthetic marker with event id `insert-<edit_id>`. |
| `case_assignment.py` | Marker-based runs (never nested), deterministic case ids, `case_ids` stamping, the implicit run (C16). |
| `app_vocab.py` | Loads the shipped vocabularies (`app_vocabularies/*.yaml`, plus any folder in `PDT_APP_VOCABULARIES`) and enriches matching interactions. `regex_guard.py` refuses authored title patterns that could backtrack catastrophically. |
| `app_names.py` | Readable application names and business system names from `shared/system-names.json` (above; the site rule's `site_name`, 2.0.1). |
| `step_context.py` | Where and when a step happened, in the reader's words: its system and screen, its duration (none without a time), the step order (`process_order`: time, then `order`, and contract C22, a step the analyst placed after another right after it, pinned with the viewer by `shared/step-order-golden.json`; `place_starts`, where a placed step falls among the stretches left out), the recording clock ("0:19"), the videos of the chain (`video_clips`, `video_count`, contract C23), the first video's start, and contract C25: whether a step is no longer needed (`step_not_needed`: `flags.waste`, else a stored `automation: "not_needed"`) and who does it (`step_done_by`, `recording_role`, `StepContext.done_by`), and contract C26: the lines of information a step lists (`step_information`, `declares_information`; the viewer's `step-information.js` keeps them the same way). Read by the PDD, the Technical details and the step map. |
| `recognition.py` | The platform recognition layer (below). |
| `step_suggest.py` | The drafting rule, `session_names()`, `draft_summary()`, `library_drafts()` (C21), `_merge_steps()`, `restamp_preserved_case_ids()`, `step_identity()` (the alignment and grouping key), and the value-free `process_label` and `screen_label` from the shared rule files. |
| `library.py` | Contract C21, standard library only: `load_library` (the format number, unique activity ids, names unique within an application, no run of screens in two activities; a file missing or failing a check is an empty library whose `problem` says why) and `project_library` (the project's `library.json`, else a copy of the app's library, staged with the run, else none). |
| `classification.py`, `classification_overrides.py` | Taxonomy classification and the override replay; internal only. |
| `stats_compute.py` | Builds the `stats.json` statistics; step statistics group by `process_label`. |
| `case_quality.py` | The transaction check of `analysis.json`: how the runs were found, how many, and the share of the recorded actions inside them. |
| `capture_detail.py` | `coverage_caveat` of `analysis.json`: the apps the recorder saw with less detail, with one plain claim the Document's project card shows. |
| `mining.py` | The pure-Python BPMN writer and layout (`export_bpmn`: task kinds, the system labels (a map's one label placed where the legend was), the Done by labels under the tasks (C25; a map's one label placed clear of the system's), notes, data objects and the Waste marks placed with the rest, a gateway's flows from its corners; one `_Plane` per map, a sub-process's map written inside its collapsed `bpmn:subProcess` and drawn in a diagram of its own, C19); only the step map uses it. |
| `bpmn_observed.py` | The step map from the runs' visible steps: the chain, the mined model or the step flow edges, with its documentation, event and branch names, early ends, what C18 and C25 add beside the tasks (`_map_extras`: the task kinds, the system and Done by labels), and a plane per sub-process (`_sub_process_planes`, C19). |
| `bpmn_model.py` | The few classes of a map the writer needs (nodes, flows, traces), under PM4Py's names, so a map is drawn without loading that library. |
| `draw_map.py` | Contract C29: the step map for the screen, from the steps as the viewer holds them (JSON on standard input) to BPMN on standard output; writes nothing in the folder. |
| `draw_page.py` | Contract C30: the PDD's page for the screen, from the project as the viewer holds it (JSON on standard input) to blocks and the map's BPMN on standard output; writes nothing in the folder. |
| `pdd_page.py` | `Page`, the stand-in for the Word document `pdd_export.py`'s sections write into for the screen. |
| `screen_map.py` | Contract C29: that map's layout, one row: the usual way straight, what happens only sometimes above it, an early end just under it, a loop back under everything. |
| `step_flow.py` | The step flow of contract C17, pure (no pm4py): `flow_edges` (the rule the viewer's map shares, pinned by `shared/flow-links-golden.json`), `changes_map`, `declares_flow`, and a step's `condition_of`, `links_of` and `node_of` (the map node: a drafted step, `draft_key`, or a drafted sub-step, `action_key`, is its name). |
| `sub_process_maps.py` | Contract C19, pure (no pm4py): `map_tree`, the maps a project holds (the main one, then one per sub-process, depth first), each with its path of nodes, its number and the traces it is drawn from, pinned with the viewer by `shared/sub-process-maps-golden.json`. The step map's planes and the PDD's chapters read it. |
| `pdd_export.py` | The PDD (above), its half of the differences rule (`_collapse_merged`, `_named_alike`), and `rekey_pairs` (the re-keyed data, which the Technical details lists with its values). |
| `handoff_versions.py` | Contract C20, pure: the one line on a document's version (`version_line`: made for a hand-off, or a working copy) and the version history rows, from `annotations.handoffs`. The PDD and the Technical details read it. |
| `tech_details.py` | Contract C20: the Technical details workbook (above), its sheets as plain rows. |
| `xlsx_writer.py` | A minimal `.xlsx` writer on `zipfile` (above). |
| `transcript_import.py` | The transcript parser and its CLI (above). |
| `golden_check.py` | The session golden (above). |
| `_dt.py`, `log_setup.py` | One ISO 8601 timestamp parser for every module; the rolling `normalize.log`. |

Deleted with their features ([ADR-0029](../adr/0029-ba-helper-refocus.md)):
`xes_export.py`, `csv_safe.py`, `marker_suggest.py`, `anchor_suggest.py`,
`canonical_match.py`, `phase_reconcile.py`, `discover_vocab.py`,
`signature_pick.py`, `pii_masking.py`, `analysis_roi.py`, `step_csv.py`,
`bpmn_step.py` and `bpmn_phase.py`.

## Vocabularies, names and the activity library

**App vocabularies** (`normalization/app_vocabularies/*.yaml`, rationale in
[ADR-0002](../adr/0002-app-vocabularies.md)) still load and match as before:
they give interactions a `meaningful_name`, a `screen_id` and default flags.
Nothing in the app edits or discovers vocabulary entries anymore
([ADR-0025](../adr/0025-in-app-vocabulary-discovery.md) is superseded).

Lighter mechanisms replace the workbenches:

- **The session's own names** (contract C4): a draft takes the name the
  analyst gave to a step with its `draft_key` in the same project
  (`step_suggest.session_names`). The remembered-names store and its
  `--names` flag were removed with contract C21.
- **The activity library** (contract C21): the app ships
  `library/activities.json`; each project keeps its own copy,
  `library.json`, made by its first analysis, and a run of drafts whose
  screens an activity lists becomes one draft named from it (stage 4). The
  PDD prints an activity's code and description, the Technical details its
  name and code.

Their shapes are in [SCHEMA.md](../../shared/SCHEMA.md). (The saved processes
of contract C5 left the app on 2026-09-24: a process is recorded once.)

## Recognition layer

`recognition.py` gives an interaction a semantic category (`form_field`,
`grid_cell`, `primary_action`, `browser_chrome`, and others) from documented
platform and framework signatures (UIA control types, Chromium, Bootstrap,
AG-Grid, SharePoint, Office), not from one app's opaque selectors. The
signature table is `shared/recognition-patterns.json`, loaded by this module
and by `viewer/recognition.js`, so both classify alike. It feeds the
browser-chrome filter before drafting and the classification fallback.
Rationale: [ADR-0011](../adr/0011-platform-recognition-layer.md).

## Outputs

Written into the session folder: `stats.json`, `analysis.json`, the updated
`annotations.json`, `process_map_step.bpmn` (with `--mine`), `library.json`
(once: the project's copy of the app's library, C21) and `normalize.log`. The PDD goes to the `--pdd-out` path, the Technical details
to the `--tech-out` path. `transcript_import.py`
writes `transcript.json` and the `transcript/` copy. Re-running is
non-destructive; `stats.json.meta.normalization_run_at` tells a consumer when
the outputs were made. Field-level detail:
[SCHEMA.md](../../shared/SCHEMA.md), "Post-normalization artifacts".
