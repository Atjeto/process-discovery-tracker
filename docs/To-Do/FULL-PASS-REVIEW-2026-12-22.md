# Full pass review (2026-12-22)

**Status: P1 approved and built the same day (section 7); P2 to P5 are
proposals, not approved.** The owner asked how to
make the project better: interactivity and the information shown (Steps reads
cluttered), and, perhaps first, how the data becomes maps, whether a better
BPMN library exists, how capture gathers data and could be more precise, and
how the path from a recording or an empty project to the PDD goes.

**How it was looked at.** Viewer at `c216101`, 1366x768: the demo project, a
real work recording (three transactions, 2m 40s, one web application; its
values, names and addresses are left out here), and an empty project taken from pasted
notes to an exported PDD. The recorder, drafting and map code read.
**Not done:** a run of the capture app, the packaged build, a video project.

Working files (scratch, not in the repo): `D:\pdt-scratch\review-2026-12-22`:
`walk.js` (argument `real` or `demo`), `blank.js`, `dump.py`, `doc.py`,
`shots/`, `real/`, `demo-copy/`. Run one viewer at a time.

## 1. What the real recording became

The person filtered a grid by developer, changed progress, a date and a
status, and saved. The app gave a map of three boxes: "Sign in to your
account: Sign in", "Work list: Apply", "Work list: Save", with
"System: Google Chrome".

| # | Finding | Where |
|---|---|---|
| M1 | A box is named by its screen and the button that ended it, so the work (which fields changed) is not in the name. The fields are recorded and shown only in Information | `step_suggest.py` `_name_drafts`, `_commit_label` |
| M2 | The system is read from the window title only. The address bar's site is in the raw events and nothing uses it, so a web application with a plain title is "Google Chrome" | `app_names.py`, `shared/system-names.json` |
| M3 | A step repeated back to back is drawn once and the map does not say it repeats. The PDD's 4.1 does ("done 2 times here") | `bpmn_observed.py` `_collapse` |
| M4 | Signing in is drawn as a process step, and the PDD's section 5 lists the password field's label, which holds the login, as information entered | `pdd_export.py` |
| M5 | A field's name can be its hint: the date column reads "MM-DD-YYYY" in the PDD | recorder, no column header |
| M6 | Navigation is lost: opening the application and the page left address changes but no click, so no step | recorder |
| M7 | A status picked from a list has no new value in the recording, only the old cell and Save | recorder |
| M8 | The record worked on (the grid's row) is nowhere in the recording | recorder |

Correction to what was said on 2026-12-21: Transaction 1 drafts one extra
step (Sign in), not four or five.

## 2. The map: library and layout

- bpmn-js is the right drawing library: it draws and edits BPMN 2.0 and is what
  the file is made for. Installed 17.11.1, current 18.33.1.
- The layout is ours (`normalization/mining.py`), not the library's. It picks
  its rows so labels print at 8.5 pt or more on a landscape page
  (`_pick_rows`), and the same file is shown on screen. So a flow of three
  tasks wraps on a wide screen, and the demo's lines run back across the page.
- `bpmn-auto-layout` 1.3.0 (MIT): its README says text annotations,
  associations, groups and message flows are not laid out. Our system, Done
  by, notes and exceptions labels are text annotations: not a replacement.
- `elkjs` 0.12.2 (EPL-2.0 or GPL-3.0-or-later): layered layout with orthogonal
  routing, ports and edge labels. The candidate for the screen layout, drawn
  by bpmn-js. Not tried on our maps yet.
- The hand marker of a manual task covers the first letters of a four-line name.
- Editing the map edits a copy (`refmap-ui.js`): nothing goes back to the
  steps, the copy goes stale, and *Copy again* starts over. Two truths.

## 3. Capture

- Clicks are recorded only when a control raises UI Automation's Invoked
  event. There is no mouse hook, so a click on a tile, a link or a grid cell
  that raises none is lost (M6).
- Read per event: control type, automation id, name, class, framework,
  process, window title, value. Not read: the grid's row and column headers,
  the label beside a field (LabeledBy), help text, the control's rectangle
  (OCR path only), the page's address.
- Screenshots follow a 5 second poll of the window title, transactions and the
  key. None is taken at a Save, and none marks what was clicked.

## 4. Steps

Demo, a step selected, 1366x768: 49 visible controls, about 350 words, a pane
1167 px tall in a 682 px window. Real recording: 43 controls, 163 words.

- Six empty sections each show a heading and a link before anything is
  written: Description, Information, Exceptions, Flow, No longer needed,
  Recorded.
- "Information" is a heading and again the first column's heading.
- Information and Recorded show the same facts twice.
- The left list takes half the width for names and a time; its lower half is empty.
- The facts line wraps, leaving a separator alone at the start of the second line.
- No screenshot shows without scrolling, though it says most about a step.

## 5. From nothing to the PDD

Notes pasted (a title line, Trigger, Result, five numbered steps) gave six
steps and two fields, a map, and a PDD.

- The title line became a step; the document's Title stayed empty.
- "If the amounts differ, send the invoice back" became a plain step in a row:
  no decision on the map.
- "in Outlook", "in SAP" set no system, so every box has the hand marker.
- After a paste of named steps the checklist reads "6 of 6 steps have no name
  of their own or no description" and "Write the steps (0 of 6)".
- An empty project opens on the Overview, saying "The steps and the map are
  being drafted from the recording", while its message says to add steps in Steps.

## 6. Tried on scratch copies

- **Names from the work.** The same recording with its boxes named "Filter by
  Owner" and "Update Status, date or priority", the system set to the web
  application, and the sign-in hidden: a map a reader understands
  (`shots/proto-onerow.png`). The names were typed by hand to the rule in P1;
  "status" and "date" need the column headers of P2.
- **One row on screen.** Our own layout with the page rule off
  (`mining._LEGIBLE_PT = 0`) draws the demo in one row, its lines no longer
  running back across the page (`shots/demo-copy-onerow.png`). At 1366 px the
  whole map fits at 0.57 scale, too small to read, so the screen needs a readable
  zoom and panning. A gateway with four ways out still shares one corner and
  "the wrong customer was selected" sits away from its line: the case for ELK.
- **Speed.** One analysis took 5.1 s (recording) and 8.2 s (demo) on the dev
  box, and the Map waits for one after every change to the steps.

## 7. Proposed order (P1 built, the rest not approved)

*P1 as built (branch `map-names`).* The real recording's map reads "Filter by
Owner", then "Enter Status and date", in Quickbase, the sign-in hidden and
the repeat marked. Three things differ from the proposal: a Save reads
"Enter ...", true for a new record and a changed one alike; the one row is a
second file for the screen (`process_map_screen.bpmn`), an edited copy keeping
the page's rows; the status is still missing from the name, because the
recording does not name that column (P2).

**P1. The map says the work** (pipeline; helps recordings already made).
Draft names from the fields changed plus the commit, `draft_key` unchanged so
steps stay matched; the system from the page's address (a site list in
`system-names.json`, else the site's name); a sign-in recognised by its
redacted field, left out by default and offered back, and never printed as
information; BPMN's loop marker and a count on a repeated step; one row on
screen, page rows kept for the PDD. Done when the real recording's map reads
as above with no edits, apart from the names P2 has to supply.

**P2 to P5 below are replaced by [WHOLE-APP-DESIGN-2026-12-22.md](WHOLE-APP-DESIGN-2026-12-22.md)**, a design of the app as a whole.

**P2. Capture sees more** (recorder; a recording cannot be repaired later).
A mouse hook that reads the control under each click, merged with the
Invoked event; the grid's row and column headers; the label beside a field;
the control's rectangle; the page's address on every event (without its
query); a screenshot at each commit, with the control marked in the viewer
and the PDD. Probe first which of these the real web application exposes.
Done when the same work recorded again names its columns, the new status and the row.

**P3. Steps, redesigned** (`steps-proposal-2026-12-22.png`). The picture first,
then the description, then one table of what is entered; a section appears
only when it holds something, the rest behind one *Add* menu; the recorded
actions folded; the toolbar's verbs on the row's menu; the list a third of
the width, a badge only where something is left to do.

**P4. From notes to a map.** A first line without a number is the Title; "If X,
do Y" makes a decision; "in SAP" sets the system; an empty project opens on
Steps with the paste box ready; "has a name" counts a pasted name.

**P5. One map, not two.** Editing on the Map edits the steps: rename a box, add
one after it, drag a line to make a decision, move a box and keep its place.
The map is then drawn in the viewer (the flow rule is there already), at once
and without the analysis. The copy stays for the To-Be map only. The largest
piece and an ADR-0019 change: decide after P1 to P3.

bpmn-js stays; move from 17 to 18 with P5. Try `elkjs` in P5 for the lines and
labels, after its licence (EPL-2.0) is accepted.
