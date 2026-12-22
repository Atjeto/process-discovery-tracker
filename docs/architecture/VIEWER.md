# Viewer

> The analyst's app in the light version ([ADR-0029](../adr/0029-ba-helper-refocus.md)):
> how it is built, module by module. The timeline has its own page,
> [VIEWER-TIMELINE.md](./VIEWER-TIMELINE.md); styling is in
> [DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md); the files it reads and writes are
> in [SCHEMA.md](../../shared/SCHEMA.md). The product edition's viewer is on
> branch `product-edition`.

## Contents

1. [Process model](#1-process-model)
2. [The shell and the three levels](#2-the-shell-and-the-three-levels)
3. [Module map](#3-module-map)
4. [The module graph](#4-the-module-graph)
5. [IPC surface](#5-ipc-surface)
6. [State](#6-state)
7. [Render pipeline](#7-render-pipeline)
8. [The automatic analysis](#8-the-automatic-analysis)
9. [Edits, undo and saving](#9-edits-undo-and-saving)
10. [Exports](#10-exports)
11. [A hand-off opened read only](#11-a-hand-off-opened-read-only-contract-c20)
12. [Several windows](#12-several-windows-lane-mw)

## 1. Process model

The viewer is an Electron app: one **main process**
([`main.js`](../../viewer/main.js)) and one **renderer**
([`index.html`](../../viewer/index.html), its entry script
[`renderer.js`](../../viewer/renderer.js) and the modules that entry
`require()`s). There is no bundler: every module is plain CommonJS.

- **One process, several windows** (lane MW, section 12), 1400x900 for the
  first, no application menu. A `--session=<folder>` argument (the folder
  must hold a `manifest.json`) is sent to the renderer once, after the
  page's first `did-finish-load`, as `viewer:openInitialSession`. A page
  reload therefore opens nothing: a driver relaunches instead. One viewer
  runs per user profile: a second start opens a new window in the running
  one (with its `--session`) and ends.
- **The renderer has Node** (`nodeIntegration: true`,
  `contextIsolation: false`), so modules `require()` each other and
  `node:fs` directly. The risk is contained around it: a Content Security
  Policy in `index.html` (no network connections, no frames, no objects),
  a window-open handler that denies everything, a `will-navigate` guard,
  and checks in the main process on every path the renderer hands it
  (below).
- **The main process is thin**: the window, the file dialogs, the Python
  runs (`normalize.py` and `transcript_import.py`, through
  [`python-runner.js`](../../viewer/python-runner.js) with the bundled
  Python), and the file writes. Everything on screen is the renderer's.
- **Paths from session data are untrusted.** The main process remembers the
  session folders it loaded. It opens a screenshot only when the path is
  inside `screenshots/` of such a folder and has an image extension; an
  attachment only when it is a file in `attachments/` of such a folder (a
  document, an image or a mail opens in its program; any other type is
  shown in its folder); it writes `annotations.json` only into a folder
  with a `manifest.json`.
- **One analysis at a time** in a window, and of a project. While
  `normalize.py` runs on a folder, the main process refuses annotation
  writes to that folder (the pipeline rewrites `annotations.json`), from
  any window: the analyst is told to make the change again once the update
  is done. A zip of that project waits too (section 10), and so does a
  second analysis of it.
- **Every write of a project folder is reported.** The handlers that write
  into a folder (`annotations.json`, the video, the transcript, a screenshot,
  an attachment) send `viewer:projectWrite` as the write starts and again
  with its result; a handler that asks for a file first reports nothing
  when the dialog is cancelled. The top bar's save state listens (section
  9). The analysis and the exports report nothing.
- **Removed files wait for an Undo.** A screenshot, an attachment, the
  attached video's copy in `video/` (Remove video, and the copy Replace
  video replaces) or an edited map's file in `derived_maps/` (Edited maps'
  Delete) the analyst removed moves to `<userData>/pdt-removed/`, and back
  when an Undo names it again (`analyst-files.js`: the files
  `annotations.json` names). Remove transcript parks `transcript.json` and
  its originals there too, under a folder of its own, and its Undo puts them
  back. A video kept anywhere else, the OBS recording included, is never
  moved. That folder is emptied when the viewer starts. A file that cannot
  be moved (open in another program, no room left) is named in the save's
  answer (`filesError`), and the viewer says so in an error message that
  the act's own success message does not cover (`dom.js` toast `hold`).
- **Libraries.** `index.html` loads the bpmn-js modeler as a
  global (the map editor and the
  off-screen map pictures). `map-canvas.js` requires bpmn-js's navigated viewer for the map on
  Process. Nothing else draws a map since ADR-0031.

## 2. The shell and the three levels

**The top bar** (`index.html` `.topbar`) is the one bar: the New and Open
menus, the three level buttons, the status line, the next act, Undo and
Redo, the save state, the Export menu, Help and the theme toggle. The
levels, the status line, the next act, Undo, Redo, the save state and
Export show once a project is open (`.app.has-session`). Opening one menu
closes the others.

- **New** (`#btn-new-menu`): *New project from a video...* and *New empty
  project...* (contract C16). Lane B4b: the video's pick takes several
  videos and transcripts (`viewer:chooseNewProject`, `new-project.js`
  `sortPicked`, `matchTranscripts`); the renderer measures the videos
  (`ipc.js createProject`, `viewer:newProjectVideos`) so they are chained
  back to back (`chainOf`), and main imports each transcript bound to its
  video (`video_id`) once the folder is made; what it could not attach
  comes back as `notes`.
- **Open** (`#btn-recent-menu`): *Open project...* (a recorder's folder or
  a project made with New), *Open a zip...* (`#btn-open-handoff`, lane B4a:
  `viewer:openZip`, `handoff-open.js zipKind`; a hand-off opens read only,
  section 11; any other zip of one project is unzipped by
  `extractProjectZip` into the folder a save dialog names, with the status
  line `#unzip-status` and Cancel, `viewer:unzip` and `viewer:cancelUnzip`,
  then opens for editing), then the recent projects.
- **The start page's drop** (lane B4c, `renderer.js wireStartDrop`):
  `#session-empty` takes a folder, one zip, or videos with transcripts
  (`project-folder.js dropPaths`, `dropKind`; `webUtils.getPathForFile`),
  shows `.drop-ready` and the line `#session-drop-line` while files are
  dragged over it, and refuses files dropped anywhere else; `main.js`
  keeps every window on `index.html` (`will-navigate`).
- **The status line** (`#session-pills`): "Updating steps and map..." with
  Cancel while the pipeline runs (an export's own run says what it writes:
  "Writing the PDD...", "Writing the Technical details...", "Handing off
  version N..."); else, while marker changes wait after a cancelled or
  failed run, *Update the steps* (D4, `auto-apply.js` `updateShows`); else
  nothing.
- **The next act** (`#btn-next-act`, lane W0, plan 11.1): on the Timeline
  and Process, the checklist's next act, "Next: " and the act with its first
  letter in lower case, with a count for *Write the steps* and for a field of
  the document (`checklist.js nextActText`, from `pathState`); its tooltip
  says what a click does, with the whole text first while it is cut. A click
  does the act (`document-view.js goNext`): it opens the page where the act
  is done, at its place. Not on the Document, in a read-only project, before the
  first analysis, while the map editor is open, or once every act is done
  and a version handed off. It takes the room the rest of the bar leaves
  (`renderer.js roomForNext`, its text cut with an ellipsis) and gives way
  below 64 px, so the bar keeps one line; at 1100 px or less the bar's gaps
  close up and the levels drop their glyphs.
- **Undo and Redo** (`#btn-undo`, `#btn-redo`, lane W0): what Ctrl+Z and
  Ctrl+Y call (`session.js performUndo`, `performRedo`), on every level.
  With nothing to undo or redo each stays, focusable, `aria-disabled="true"`
  (the text in `--fg-3`, a dashed edge) and does nothing on a click. Hidden
  in a read-only project and while the map editor is open, where the keys
  are the map's. What shows is `top-bar-acts.js topBarActs` (pure), drawn
  by `renderer.js wireTopBarActs`, which follows `state.js`'s topics
  (`undo` on every change of the undo or redo stack, `session`, `level`,
  and those the checklist follows), every project write and the page's
  classes.
- **The save state** (`#save-state`): *Saved* (the time of the last save
  and the folder in its tooltip), *Saving...* while a write lasts, *Not
  saved* in the error colour (what was not saved and why in its tooltip)
  until a later save succeeds (section 9).
- **Export**: three groups under headings that are text, not items (12 px,
  `var(--fg-3)`, `.project-menu-heading`): *For the developers and the
  archive* (*Hand off...*), *For another analyst* (*Whole project (.zip)*),
  *Single files* (*PDD (.docx)*, *Technical details (.xlsx)*, *Process map
  (image)*, *Process map (BPMN)*) (section 10); in a hand-off opened read
  only, no heading, *PDD of this version*, *Technical details of this
  version* (only when the zip has them, `.app.handoff-no-tech`) and the two
  map exports (section 11).

**The three levels** are `.view-mode-btn[data-level]` buttons; each shows one
container, in the order Timeline, Process, Document. The Document is the default on load; a project just made with
*New project from a video...* opens on the Timeline (`flow-view.js
newProject`).

| Level | `data-level` | Container | Render entry |
|---|---|---|---|
| Timeline | `flow` | `#session-layout-flow` | `renderTimeline()`, [`views/flow-view-timeline.js`](../../viewer/views/flow-view-timeline.js) |
| Process | `steps` | `#session-layout-steps` | `renderStepsLevel()`, [`views/steps-view.js`](../../viewer/views/steps-view.js), with [`map-draw.js`](../../viewer/map-draw.js), [`map-canvas.js`](../../viewer/map-canvas.js) and [`views/step-seen.js`](../../viewer/views/step-seen.js) |
| Document | `overview` | `#session-layout-overview` | `renderOverviewLevel()`, [`views/document-view.js`](../../viewer/views/document-view.js), with [`document-draw.js`](../../viewer/document-draw.js), [`document-page.js`](../../viewer/document-page.js), [`views/document-beside.js`](../../viewer/views/document-beside.js) and [`views/project-card.js`](../../viewer/views/project-card.js) |

The key of Process is still `steps`, in the code and in `State.getLevel()`:
until ADR-0031 it was the Steps level, with a Map level beside it. The key of
the Document is still `overview`: until ADR-0032 it was the Overview.

- **Document** (contract C30, ADR-0032): three columns that scroll on their
  own; the window does not.
  - **The page** (`#ov-doc`): the PDD, every section in the order of the Word
    file. `document-draw.js` `request` hands the project the window holds to
    `normalization/draw_page.py` through `viewer:drawPage`, one run at a time
    and only the newest waiting; the PDD's own writer answers with the page's
    blocks and the map's BPMN. `document-page.js` turns each block into one
    element, and only the elements that changed are replaced. The map and the
    To-Be map are drawn as the PDD draws them (`refmap-ui.js`
    `renderPlanesToSvg`); a click on one opens Process.
  - **The places** (`textarea.doc-place`): a document field of contract C6
    (`data-doc`) or a step's description (`data-desc`), where it prints. An
    empty one shows its question in light italics. Leaving one saves it, a
    description through the step card's own save, so it reaches every time the
    step was done. The place being typed in keeps its text and cursor while
    the page is written again. *Notes* and the attachments are sections only
    once they hold something; until then *Add notes* and *Attach a file...*
    stand at the foot. Read only, the places are locked.
  - **The next act** (`#ov-next`): one sentence and one button, from
    `checklist.js` `pathState` and `nextAct`. The acts fit the project
    (`AC.hasRecording`). A recording: Mark the transactions, Check the steps
    (done when every step the PDD prints was changed, added or marked as
    checked, in whichever transaction: C28), Review the other transactions
    (done once every one that differs is opened), the document's first empty
    field by name, Hand off. Without a recording: Add the steps, Write the
    steps (a name of its own, not Add step's "Step N", and a description),
    Review the other transactions (only with two or more), the document, Hand
    off. While the As-Is map the PDD prints was made before the steps
    changed, choosing the map comes before the hand-off (lane FX2,
    `asis-freshness.js`). All from the session data alone.
  - **The contents** (`#doc-contents`): the page's numbered sections, each
    with what is left in it: *empty*, *SME answered*, the steps to check, name
    or describe under the chapter that prints them, the decisions without a
    condition, the transactions to review under 4.1. They come from
    `readiness.js` `missing`, the list the hand-off's dialog shows; pictures
    and systems are named once every act before the hand-off is done or a
    version was handed off.
  - **The project's card** (`#ov-summary`, `project-card.js`): its name, who
    recorded it, the request, its transactions, the steps of the process, each
    once; under it, plan D5, `#ov-sources`, a small table of two rows, *Video*
    and *Transcript*, each saying what it holds (a file's name, how many, "No
    video") and its acts named with their object: *Attach a video...* or
    *Replace the video...*, *Remove the video* (only for a video the analyst
    attached), *Add a video...*, and the same for the transcript; read only,
    the rows without acts; and warning lines only when a marker problem, a
    missing file, a check that could not run or an app recorded with less
    detail needs one. The Request the analyst writes (2.0.1) is the project's
    request there (`session-summary.js` `documentRequest`), else the
    capture's (`requestOf`).
  - **Beside the place** (`#doc-beside`, `document-beside.js`): only in a
    project with a transcript or an SME's answer waiting. For the place last
    written in or clicked, else the first empty one: the SME's answer to it
    (C24, `manifest.sme_answers`) with *Use as the trigger* and *Dismiss*, and
    links to the other answers waiting; and what was said, outside the
    transactions for a document field (everything when nothing was said there,
    while no transaction is marked, or with *Include talk during the
    transactions*), during the step for a description, a search looking
    through all of it. *Add to the purpose* adds the sentence at the end of
    the place's text. *Use* writes the answer and dismisses its key in one
    undoable edit under the field's own label (`sme-gives.js`
    `usedAnswer`), so an answer used never comes back once the field is
    edited and one Ctrl+Z gives back the old text and the answer; a field
    holding other text asks first. Read only, the answers as text, no buttons.
  - The SME's example files (`manifest.sme_files`, in `attachments/`) become
    attachments of the whole project, `from: "sme"`, when an editable project
    opens (`analyst-ui.js` `adoptSmeFiles`, called by `flow-view.js`
    `loadSessionIntoView` before anything is drawn; one save with
    `saveAnnotationsDirect`, not on the undo stack; the files taken named in
    `annotations.sme_files_adopted`, so one removed later is neither taken
    again nor reported missing). A listed file not in the folder is one
    warning line on the project's card. The viewer never writes the manifest.
  - Opening the Document never runs an analysis. Until the project is analyzed
    it shows one note that says where the analysis is, and the project's card.
    When the page cannot be written, the reason, and the fields alone.
- **Timeline**: lane SCREEN: the stage (the video and the pane with its five
  tabs) above, the timeline at the full width of the window below, its first
  row holding Play, the clock, Add step, Start or End transaction, Add note,
  the message area, Lanes and the zoom; its lanes in the order of the work
  (lane LANES: Transactions, Steps, Systems, Transcript, Videos,
  Screenshots, Notes, Idle) and their header column (a key and a name per
  lane, like a video editor's track headers); the bar of the whole length
  under the lanes; the Raw events drawer under it, on this level only. The
  page does not scroll there. Detail: [VIEWER-TIMELINE.md](./VIEWER-TIMELINE.md).
- **Process** (contract C29, [ADR-0031](../adr/0031-the-process-place.md)):
  the map on top, the selected step under it.
  - **The bar** (`.proc-bar`): with two blocks or more, the chips
    (`#tx-chips .tx-chip[data-block]`: *The process*, one per transaction,
    *Outside the transactions*); *Add step*, *Paste notes...*, *Apps outside
    the process...*, *Draw the To-Be map* or *Edit the To-Be map*, *Edited
    maps (n)*, and *Show as a list* (`#btn-process-view`, kept on this
    computer).
  - **The line under it** (`#process-line`): the transaction shown, when it
    ran (*Starts at*, *Ends at*) and what it did differently from the first
    (`run-differences.js`); beside it `#steps-check`, how many steps nobody
    has checked, *Show the next one* and *Mark all as checked*. While the PDD
    prints an As-Is map edited in an earlier version, `#map-view-bar` says so,
    with *Open the edited map* and *Print the process map instead*.
  - **The map** (`#map-asis-canvas`): drawn from the steps the window holds at
    every change, with no analysis. `map-draw.js` `request` hands them to
    `normalization/draw_map.py` through `viewer:drawMap`, one drawing at a
    time and only the newest waiting; the picture shown stays until the next
    is ready, and stays where it was on the screen. A click selects the box's
    step, a double-click renames it in place (a sub-process opens instead), a
    right-click opens the step's menu; drag pans, Ctrl and the wheel zoom,
    *Show the whole map* shows once the map is wider than its place. With a
    transaction chosen, `map-path.js` finds its way through the drawing and
    the rest steps back; a way no transaction took is dashed, only where
    something was recorded. `#map-message` says why there is no map (no
    transaction marked, a failed check, no step yet).
  - **The start from notes** (`#notes-start`, contract C31,
    [ADR-0033](../adr/0033-notes-that-draw-the-map.md)): in place of the map
    and the card while a project without a recording has no step
    (`_startsFromNotes`; the page then has `.from-notes`).
    `views/notes-box.js` holds the box, the line of what was read and a
    canvas of its own (`map-canvas.js` `createCanvas`), asks for its own
    drawing, and keeps what is written per project in `localStorage`
    (`pdt.notesDrafts`). *Use these N steps* (`#btn-use-notes`) goes to
    `steps-view.js` `_useNotes`, one undoable edit. *Paste notes...* opens the
    same box in a dialog (`.modal-notes`). A new empty project opens here
    with the keyboard in the box.
  - **The list** (`#step-list`): the same steps as rows (`.step-row`), each
    once with *The process* shown, else the transaction's, with its
    differences on them (`rowMarks`); ticks for *Merge selected*, *Hide
    selected* and *Group into a sub-process...*. The divider beside it moves
    with a drag or, focused, with Left, Right, Home and End
    (`pane-splitter.js`).
  - **The step's card** (`#step-detail`, `step-editor.js`): the name, the
    system, who does it, *What the person does*, *What is entered or used*,
    *When something goes wrong*, *What happens next*, *Recorded*, what is
    attached. A part with nothing in it is not drawn: the *Add* line names
    what the step can still hold. *Change this step* (`#btn-step-change`)
    opens the menu of what is done to the step (`showStepContextMenu`, a real
    `role="menu"`: the arrows, Home, End, Enter, Escape).
  - **The card and its box.** The card's top edge has the selected box's
    colour (`--chosen`) and `#card-pointer` stays under the box as the map
    moves (`map-canvas.js` `onChosen`, `process-map.js` `_pointAt`); no
    pointer while the box is off the screen, or in the list.
  - **Where this step was seen** (`#step-seen`, `views/step-seen.js`; the
    title stays away when all there is are screenshots the analyst added): the video at
    the step's moment, its screenshots (each by the part the work was in, the
    click marked, `picture-part.js`, C32; a click opens the whole picture), *Play*, *Show on timeline*, a chip for
    every time it was done (`#step-seen-in .sp-occ`; a click selects that
    time) and what was said.
  - **What an act reaches.** With *The process* shown, an act on a step
    reaches its time in every transaction; under a transaction's chip only
    that one (`_inAll`).
  - **The To-Be map.** *Draw the To-Be map* analyzes when
    `process_map_step.bpmn` is older than the steps, then opens a copy of it
    in the editor, a full-screen overlay (`#refmap-editor-overlay`), kept at
    its first change (in the map, its name or its role); leaving it without
    one keeps nothing, no row and no file, and a copy whose changes were all
    undone is taken back when the editor closes. While the editor shows, the
    keyboard is its own (bpmn-js's): Ctrl+Z and Ctrl+Y undo and redo the map's
    changes, and none of the viewer's shortcuts act underneath. *Edited maps*
    lists the copies; one of kind or role `as_is` opens read only.

**The Timeline's pane** (lane PANE, plan section 11.2, `#timeline-pane`,
[`views/timeline-pane.js`](../../viewer/views/timeline-pane.js), the pure
rows, counts, hint and acts in
[`pane-lists.js`](../../viewer/pane-lists.js)) sits beside the video: a
tablist `#tp-tabs` of five tabs (*Steps (n)*, *Transcript*, *Screenshots
(n)*, *Notes (n)*, *Files (n)*; Left, Right, Home and End move between
them; the counts drop where the five do not fit on one line), kept while
the window lives, a project opening on Steps. The Steps tab (`#tp-steps`)
lists the main level's visible steps in the order of the process
(`runs-model.js` `buildRuns`), grouped under each transaction's header in
a project with marked transactions (the reference first; the header holds
the name, *Reference*, `steps-view.js` `_runTimesEl`, *Rename* and
*Delete transaction* through `flow-view-markers.js` `renameMarker` and
`deleteMarker`); the list is one Tab stop (Up, Down,
Home, End, Enter), and a step without a time has *Starts here*
(`flow-view.js` `showHereAt`). A row or a step band opens the step in
place: `steps-view.js` `renderStepInto` draws the step's card into
`#tp-editor` with Steps' callbacks (`onTimeline` leaves out Show on
timeline and makes Enter leave the name; `afterFactsHtml` carries *Also
happens in*, read with `step-seen.js` `occurrences`), and the editor's
parts are looked up in their host, so one host holds the editor at a time
(Process empties its card on the Timeline and draws it again on arrival).
The verbs on the step come from `stepVerbStates`. The Notes tab
(`#tp-notes`) and the Files tab (`#tp-files`) list every note and attached
file with the acts of `analyst-ui.js`. Read only: no act that changes the
project shows, and the editor's fields are locked.

**Sub-processes** (contract C19; [`sub-process-maps.js`](../../viewer/sub-process-maps.js),
[`sub-process-verbs.js`](../../viewer/sub-process-verbs.js)). A step with
`sub_steps` is a sub-process, at any depth. Process shows one level at a
time, on the map and in the list: `State.mapPath`, the path of map nodes from
the main map down (`[]` the main level), which the Timeline's steps lane
follows too. A double-click on its box opens its map (`map-planes.js` finds
the plane by the path of names). A sub-process row carries
*▸ N sub-steps*, which opens its level; a double-click on the name still
renames. Inside, a breadcrumb over the map (`#steps-crumbs`) names the way
down, the document's title (else "Main process") first; each crumb goes up
and selects the step the level was inside, and *Dissolve sub-process*
(`#btn-dissolve-level`) sits beside it. The chips then hold one block per
visit of the sub-process ("Transaction 2", "Transaction 2, again"; key
`data-visit`), every block after the first compared
with it (`run-differences.js`). The step's card works the same at every
level; its Go to lists the visit's steps and End, which ends the
sub-process only. The verbs, each one undoable edit at the level shown:
*Open as a sub-process* (*Change this step*: every visible
occurrence of the step's node at its level, in every transaction, gets one
drafted sub-step per recorded action, named without values and keyed by
`action_key`; the cells of one sheet filled one after another (two or
more `DataItem` controls named by a cell address) are one sub-step named
by their columns ("Fill in columns A to F", keyed
`<app>|<screen>|cells:A-F`, described "Entered 20 cells, A2 to F5."),
while a single cell stays "Enter B7"; drafts become edited; the new level
opens; on a recorded step
with fewer than two actions the menu leaves it out), *Group into a
sub-process...* (two or more ticked steps one after the other in one
transaction; the same stretches in every transaction are grouped too, and
the links move with them), *+ Add step* (into the open visit), *Dissolve
sub-process* (a group gives its steps back in its place; an opened step
drops its sub-steps, whose screenshots, notes and attachments move to it;
one confirm names the descriptions and flow that go). A sub-process's name
reaches every occurrence of its node at its level; a drafted sub-step's
name reaches the drafts of its action and is saved under `action|` and its
key. *Mark all as checked* reaches every level. Merge,
Split and a moment added to a step are refused on a sub-process with one
line; Hide hides it with everything under it; Delete on a group deletes its
steps too (the confirm counts them and points at Dissolve).

**Switching levels.** `selectLevel(name)` marks the level button and calls
`applyLevel(name)` (`renderer.js`): it records the level in `state.js`,
shows one container, stops the video beside the step, shows the Raw events drawer on
the Timeline only, marks the Timeline (`#view-session.on-timeline`: the
page does not scroll) and puts a message where it reads (`dom.js`
`placeToast`), and carries the viewport through `MODE_VIEWPORT` (the
Timeline's zoom and scroll; Process keeps the Timeline's viewport
while the analyst is on it, so a return lands where it was). Arriving on
Process with a selected step scrolls its row into view once.

**Help** (`#help-modal`) holds the analyst's guide in seven sections
(Getting started, Process, Markers, Recording keys, Hand-offs,
Shortcuts, Troubleshooting), the version, and *Re-analyze*
(Troubleshooting) for an analysis that stopped. Getting started is the
process managers' guide, `docs/HOW-TO.md` in the same words
(`e2e/session-smoke.js` checks every sentence against the document): what
PDT does, starting a project, the first hour, everyday tasks, the hand-off,
where things are kept, the library, the messages that need an act, and a
glossary. The other sections say more about each part; Hand-offs adds what
a version's PDD says and how a hand-off opens.

## 3. Module map

Every file below is in `viewer/` unless it says `views/`. Tests sit next to
their module as `<name>.test.js`.

**Entry and shell**

| File | Owns |
|---|---|
| `main.js` | The main process: the windows and the one-viewer-per-profile lock (section 12), every `viewer:*` handler (section 5), `loadSessionData()`, the path checks, the one-analysis lock, the write reports (`viewer:projectWrite`), the holding folder for removed files. |
| `window-registry.js` | Lane MW: which window shows which project, in the main process; a project open for editing in one window opens read only in another (`open`, `close`, `readOnlyHere`, `editorOf`). Pure. |
| `index.html` | The markup: the top bar, the three level containers, Help, the map editor overlay. |
| `renderer.js` | The wiring entry: the level switcher, the state bus subscriptions, the keyboard shortcuts, Help, the New, Open and Export menus, the exports (section 10), the save state's mount, boot. |
| `save-state.js` | The save state in the top bar (section 9): its pure state (`applyWrite`, `view`) and the element it drives, fed by `Ipc.onProjectWrite` and by `noteWrite` for the map files the renderer writes. |
| `top-bar-acts.js` | The top bar's next act, Undo and Redo (lane W0, section 2): `topBarActs` says what shows on which level and in which state, `nextTitle` the next act's tooltip; pure, drawn by `renderer.js wireTopBarActs`. |
| `styles.css` | Every style rule, the light and dark tokens ([DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md)). |
| `ipc.js` | One typed wrapper per `viewer:*` channel; nothing else touches `ipcRenderer`. |
| `state.js` | The central store, the topic bus, the undo and redo stacks (section 6). |
| `session.js` | Annotation saves with undo, `persistAnnotations`, undo and redo in place, `ensureAnnoShape` (section 9). |
| `dom.js` | `$`, `$$`, escaping, `formatDuration` (2.0.1: the one way a length reads in the app, the rule the step map's documentation shares (`step_context.fmt_ms`): "under 1s", "42s", "2m 07s", "3m", "1h 04m"; never "0s", "28.9s", "414ms" or "2:17", which is a moment; the Timeline's summary, bands and Raw events, and `step-facts.js` `formatMs` use it), the one clock (`clock`, `recordingStartMs`, `sinceStart`, `parseClock`), `toast` (and `errorSince`, the last error said, lane A-2), `placeMenu` (a menu kept inside the window). |
| `app-zoom.js` | Lane A-2: the app's zoom. Ctrl+Plus (and Ctrl+=), Ctrl+Minus, Ctrl+0 and Ctrl with the wheel step through 80 to 200% (`ZOOM_STEPS`, `nextZoom`, `zoomKeyOf`, `wheelZoomOf`: pure); `wire` binds them (capture phase, before the Timeline's own + and -; a map under the pointer keeps the wheel), keeps the zoom in `localStorage` `pdt.appZoom` and follows another window's change (the storage event); `applyStored` runs in index.html's head before the first paint. |
| `field-refusal.js` | Lane A-2: a refused entry says why under its field's line (`show`, `clear`, `renew` by a key, so a field drawn again shows it; `role="alert"`, `aria-invalid`, `aria-describedby`) until its next edit. Used by the time fields of Steps and the pane, the row's clock and the step's name. |
| `modals.js` | `promptModal` (`required`: OK waits for some text; `list`, the Hand off... dialog's only: links above the input, a click closing the dialog as Cancel and then calling `onPick`), `confirmModal`: themed dialogs. |
| `handoff.js` | Pure (contract C20): the versions of `annotations.handoffs` (`entries`, `latest`, `nextVersion`, `newEntry`), the one line a version says (`handedOffLine`, the PDD's words; `readOnlyLine`), the project's name as the app shows it and made safe for Windows, and the hand-off's file names. |
| `read-only.js` | A hand-off opened read only (C20): `isReadOnly(session)`, the check every verb reachable without a control makes, and `lockInputs` (the step card's and the document's fields read only); lane MW: `isOpenElsewhere` and `reasonFor`, for a project open for editing in another window. |
| `theme.js` | The light and dark theme, its persistence, the per-app band colours. |
| `recent.js` | The recent projects (`pdt.recentSessions`): the list on the empty state; the Open menu reads it too. |
| `layout-controls.js` | The Timeline's resize handles and video modes (expanded, full screen); wires itself when required. |
| `pane-splitter.js` | The Process page's divider between the list and the selected step (`#steps-splitter`): the drag, the double-click, the keys, the share it remembers, each pane held at its minimum by the stylesheet's clamp; wired by `steps-view.js`. |
| `python-runner.js` | Main process: finds the Python (`PDT_PYTHON`, the bundled one, else `python`), runs `normalize.py` (always with the bundled taxonomy) and `transcript_import.py`. |
| `normalize-result.js` | What a finished run means for the analyst: the failure sentence (exit codes, contract C13), the PDD export outcome, and `analysisNeed()` with `ANALYSIS_FORMAT` (section 8). |
| `build-package.js` | The electron-packager wrapper for releases. |

**Main-process stores** (plain `fs`, each testable with a fake file system)

| File | Owns |
|---|---|
| `annotations-store.js` | Reading `annotations.json` (an unreadable file is reported, never treated as absent, with the newest backup that can be read), the backups `.2` to `.5`, the temp-file-then-rename write, and Restore the newest backup (`restoreNewestBackup`: the unreadable file kept as `annotations.unreadable-<time>.json`, the backup copied into place). |
| `transcript-store.js` | The transcripts (C8; C23: `transcript.json`, then `transcript-2.json` and on, `nextTranscriptFile`): read, save the sync offset or the video a transcript belongs to (`patchTranscript`), and the files Remove transcript takes out (`transcriptFiles`: the file and its original in `transcript/`). |
| `analyst-files.js` | The files the analyst adds (C16): screenshots in `screenshots/analyst/`, attachments in `attachments/` (a free name when one is taken), the move of removed files and back (the video's copy in `video/` and the edited maps' files too, lane CC), the parking of a removed transcript's files for its Undo (`parkFiles`, `restoreParked`), which attachment opens. |
| `new-project.js` | A session without a recording (C16): `manifest.json` (`session_id`, `source`, `started_at`, `label`), an empty `events.jsonl`, `annotations.json`, and for a video project the video copied into `video/` at offset 0. |
| `video-path.js` | Pure: where an attached video is kept (copied into `video/`, stored relative to the folder) and how a stored path is found again on another machine. |
| `project-zip.js` | Export, Whole project (.zip): where the zip goes (next to the folder, `<name>.zip`, else `<name> (2).zip` and on), one more try when a save replaced a file while the zip was made, the sentence for a failure, the size. |
| `pdd-zip.js` | Export, PDD of a project with attachments (2.0.1): the attached files it carries (`attachedFiles`, only those in the project's attachments folder) and `<name>.zip` where the analyst saves it, one folder holding the PDD and `Attachments/` (the folder the PDD's links name, `--pdd-attachments Attachments`), built as `.building` and renamed when complete. |
| `handoff-zip.js` | Export, Hand off... (contract C20): `<project> v<N>.zip` next to the folder (never over another zip), the folder zipped by `zip-folder.js` leaving out what nobody reads (`leftOutOfHandoff`: the backups and `normalize.log` at the root, `*.pdt-staged` and `*.zip.building` anywhere), then the PDD, the Technical details when written, the map files when drawn and `Start here.txt` appended at the zip's root (`appendFiles`), built as `.building` and renamed when complete. |
| `library.js` | The activity library (contract C21): the app's file (`library/activities.json`, `resources/library/activities.json` in the package, `PDT_LIBRARY` for tests), reading one (a missing or invalid file is an empty library), the project's `library.json` before the app's (`projectLibrary`), the pipeline's checks mirrored (`problems`), and the pure look-ups the step card needs (`pickerFor`, `filterActivities`, `applyActivity`, `codeOf`) and Help's line (`summaryLine`). Used by the main process and the renderer. |
| `handoff-open.js` | A hand-off zip opened read only (C20): whether it is one (`inspectHandoff`: one project folder whose `annotations.json` lists a version, and at the root the PDD of the version it lists last, with its Technical details when it has them; a whole project's zip is none), its extraction under `<userData>/handoffs/<project> v<N>/` (streamed, each file's size and CRC checked, no entry outside the folder, a temporary folder renamed when complete, the same zip finding its folder again through `.pdt-handoff.json`), `isReadOnlyProject` (the rule main refuses writes by: a folder under `<userData>/handoffs`, or a hand-off unzipped by hand, its PDD beside it), `handoffFile` (the PDD or the workbook it came with) and `readProjectZip` (C21: a zip's project manifest and annotations, read where it is, for the Library builder). |
| `zip-folder.js` | The zip writer (PKZIP 2.0 without ZIP64, UTF-8 names, written as `.partial` and renamed at the end; an optional `leaveOut(relativePath)` leaves entries out, which only the hand-off uses): a copy of `capture/zip-folder.js`, kept identical by `project-zip.test.js`, since a packaged viewer cannot reach `capture/`. |
| `project-folder.js` | Which folder a chosen folder opens (lane FX2): a project folder, or the one project folder inside it (the folder Windows' Extract All makes of the SME's zip); any other folder is refused with a sentence that says what to open. Lane B4c: what a drop on the start page opens (`dropPaths`, `dropKind`). |
| `views/notes-box.js` | The box for the notes and its live map (C31): on the Process page of a project without steps (`syncStart`, `focusStart`) and in the *Paste notes...* dialog (`openDialog`); the step of the line being written marked, a click on a step going to its line, what is written kept per project (`draftOf`, `keepDraft`). |
| `notes-paste.js` | The reader of the notes (lane E1, C31), pure: `parseNotes` reads them into steps with their systems, conditions and links, the title and the document field texts (the field names from `checklist.js DOC_FIELDS`), with each line that may have been read wrongly (`unread`); `readLine` says what was read, `mergeDocument` adds the texts after what the fields hold; `steps-view.js pasteNotes` makes it one undoable edit through the add path of *Add step*. |
| `staged-outputs.js` | What a stopped analysis leaves (lane FX1): the `*.pdt-staged` files `normalize.py` writes before it moves its outputs in, removed once a cancelled run's process has ended. |

**Views** (`views/`)

| File | Owns |
|---|---|
| `document-view.js` | The Document (C30, section 3): the page on screen and what is written in it, the next act (`goNext`), what a reader of the next version will miss (`missingOf`, `goToMissing`), the contents' clicks, `goToPlace`, and the note shown while the analysis is missing. |
| `document-beside.js` | Beside the place being written: the SME's answers and what was said, and the menu that adds a sentence to a field from the Timeline (`showDocTargetMenu`). |
| `project-card.js` | The project's card: its line (in a hand-off opened read only the version first, `#ov-handoff`), the video and the transcript as rows with their acts (`sourcesHtml`, plan D5), the warnings. |
| `handoff-ui.js` | Export, Hand off... (contract C20): the dialog (its line says what the zip holds, `detailLine`; what a reader of the version will miss, `dialogOptions`, lane B-V2), the version entry (one undoable edit, taken back when the hand-off does not finish), the PDD and the Technical details of the version (`writeDocuments`, renderer.js), the map files (`writeHandoffMaps`, renderer.js), the zip; and in a hand-off opened read only, its PDD and workbook opened in their programs. |
| `flow-view.js` | The Timeline hub: project load (`loadSessionIntoView`, which also tells the save state), the automatic analysis and the status line (section 8; `analysisBusy` while a run is queued or running), New project from a video and New empty project, the timeline's first row (lane SCREEN, `syncTimelineRow`: Play, the clock, Add step, Start or End transaction, Add note, and a selected stretch's Leave out of the analysis or Not part of the process, Make it a transaction and Clear selection; Include again on a band left out: lane CC), the timeline menus (start or end a transaction, add a note, jump to a step), the Raw events table (Go there, Add step here), the unreadable banner and its Restore the newest backup. |
| `step-order.js` (viewer root, pure) | 2.0.5, contract C22: where a step comes in its transaction's process, apart from its time (`step.placed_after`). `processOrder` (the one order rule, pinned with the pipeline's `step_context.process_order` by `shared/step-order-golden.json`; runs-model, the sub-process maps and the differences read it), `placeMoments` (where a placed step falls among the stretches left out), `deriveOrder` (the fewest placements that give an order wanted: Move up and Move down, Place after a step..., Back to its time, + Add step), `keepOrder` (a step hidden, deleted or merged away hands its followers over), `followTransaction`, `apartOnTimeline` (Merge and Group refuse a placed step apart from the others). |
| `time-edits.js` (viewer root, pure) | 2.0.3: the times the analyst gives a transaction or a step, one rule set for a drag on the Timeline and a time typed in Process: snapping, a marker's and a step side's range, a step back to back giving way, a step without a time given one, a transaction's markers (`runSides`), the time fields' format and parse ("0:09.6"). |
| `flow-view-timeline.js` | The timeline: the lane stack in the order of the work (lane LANES), the Steps lane's bands (`layoutStepBands`: their width by `step-band-width.js`, so no band covers another, then the name or the number by `step-band-label.js`), the stretches set aside drawn hatched through every lane under the marks (`leftOutBands`, `_drawThroughLanes`; lane E: "Not part of the process" in a project without a recording), the bar of the whole length (`syncBar`), the Lanes menu with what the marks mean (`placeLanesMenu`, `_syncLegend`), a double-click on a transaction (`zoomToTransaction`), zoom and scroll persistence, the summary line; dragging a transaction's or a step's side and snapping (2.0.3, `wireEdgeDrag`, `snapMoment`). |
| `step-band-width.js` (viewer root, pure) | Lane LANES: how wide a step's band is drawn: its time, at least 2 px, never past the start of the next band of its transaction (`drawnBands`). |
| `step-band-label.js` (viewer root, pure) | Lane LANES: what a step's band on the Steps lane says: its name where it reads, else its number (the pane's Steps tab's, `stepNumbers` over `pane-lists.js` `stepGroups`), else nothing (`bandLabel`). |
| `flow-view-video.js` | The videos and the timeline (contract C23, 2.0.6): the chain on the clock (`chainOf`, `clipAtMs`, `clipSpan`), the span a video project runs on, the player (one video at a time, playing on into the next; `loadPlayer`, `seekClock`), the playhead as a moment on the clock (`playheadMs`), seeking, playing past a stretch put aside (lane E, `_skipLeftOut`), and the edits of the chain: Add video (several files; back to back, or synced with two clicks in a recording), Sync, Replace, Trim and Remove video, each one undoable edit of `external_videos` (`_commitChain`, which first ties the transcripts placed without a video to theirs; lane CC). |
| `video-chain.js` (viewer root, pure) | 2.0.6, contract C23: the clips of `external_videos` (`clipsOf`, the old `external_video` read as one), where each is on the clock (`spanOf`, `clipAtRel`, `chainEndRel`), and the edits back to back: `planTrim` and `applyTrim`, `applyRemove`, `applyReplace`, `applyAppend`, with `shiftMarks` (what moves with them: steps at every level, inserted markers, notes and screenshots at a moment, stretches left out) and `cutBlocks` (a cut that would take a mark away, in one sentence). |
| `views/video-lane.js` | 2.0.6: the Timeline's Videos lane: one band per video, a side dragged trims it, its right-click menu (trim, give a side back, sync, replace, remove, add). |
| `flow-view-screenshots.js` | The Screenshots tab's grid, the gallery (lane W2: opened at a screenshot, `openScreenshotGallery(rel)`; it owns its keys, `galleryOpen`), and the guarded open of a screenshot; lane W2: the screen of a recording without a video (`hasScreen`, `syncScreen`, the rule `timeline-screen.js`). |
| `timeline-screen.js` (viewer root, pure) | Lane W2: which screenshot a recording without a video shows at a moment (`screenAt`) and the lines around it. |
| `stretch-keys.js` (viewer root, pure) | Lane W2: I and O select a stretch: the pair (`press`) and its words. |
| `lane-keys.js` (viewer root, pure) | Lane W2: a lane of the timeline as one Tab stop: its marks in time order, the mark it takes the focus on, where the arrows, Home and End go, a mark's name. |
| `shot-groups.js` (viewer root, pure) | Lane W2: screenshots close together drawn as one mark with their count (`groupShots`, `markWidth`, `groupTitle`). |
| `flow-view-markers.js` | The marker edits: move (a dragged or typed side), delete and rename (a transaction's header in the Timeline's pane), insert; lane PANE removed the Markers tab. |
| `timeline-row.js` (viewer root, pure) | Lane SCREEN: the Timeline's first row: its words (the copy table, "the video" or "the recording"), `rowState` (what shows, what can be clicked, which button is filled), `transactionSlot` (Start transaction or End transaction), the clock (`clockText`, `clockTarget`), `stretchText`; lane W2: the speed (`SPEEDS`, `speedOf`, `SPEED_KEY`). |
| `timeline-pane.js` | Lane PANE: the pane beside the video on the Timeline, its five tabs, the Steps tab's list and the step opened in place, Notes and Files (section 2). |
| `flow-view-transcript.js` | The Transcript lane (one row per transcript, C23), each transcript's *Sync the transcript...*, *Replace the transcript...* and *Remove the transcript*, and Attach (which asks which video a transcript is of when there are several). Lane E (E3): the Transcript tab beside the video (`renderTab`, built once per change of what it lists; `tickTab`, the sentence at the playhead; a sentence's menu: Add a step here, Add to the selected step's description, Add to a document field). |
| `flow-view-apps.js` | Per-app band colours, the system a band names, the systems' entries of the legend in the Lanes menu. |
| `steps-view.js` | The Process page: its chips, its line, the map and the list, what an act reaches (`_inAll`), every step verb (rename, split, merge, hide, delete an added step, add, move an untimed step, C25's No longer needed and Done by (`setNotNeededAction`, `setDoneByAction`; the step menu's *Mark as no longer needed* and *Mark as needed*), C26's lines of information (`_infoEdit`, `_infoField`: an add, a change or a remove one undoable edit, a line whose name is emptied going with a message; a split keeps them on the first half, a merge joins them; `stepFacts` reads the step's recorded fields, `recordedInfo`), the flow of contract C17: one undoable edit each, and the links to a step dropped or moved when it is hidden, deleted, merged or split), Mark all as checked (Ctrl+Enter), Mark as checked and Mark as not checked, *This is a different step...* (one occurrence gets an entry of its own, C28), the Apps outside the process dialog, a pick from the library (C21: `pickActivityAction`; a name typed that is an activity of the step's system is that pick, any other name leaves the library). C19: the level shown (`goToLevel`, the breadcrumb, one block per visit) and the sub-process verbs (Open as a sub-process, Group into a sub-process, Dissolve sub-process), every verb working at the level shown. |
| `process-map.js` | The map card of the Process page (C29): what it shows (`sync`: the project, the level, the step selected, the transaction lit, or a message where there is no map), asked of `map-draw.js` and drawn by `map-canvas.js`; `data-state` on `#map-asis-canvas`. |
| `step-seen.js` | Where the selected step was seen, beside its card (C29): the video at its moment with *Play*, the chips of every time it was done (`occurrences`), what was said; `nameTakesFocus`, the rule of a name's focus while the video plays. |
| `analyst-ui.js` | What the analyst adds, on screen (C16): the System field, the screenshots (Add screenshot, Use in PDD, Remove, Ctrl+V), notes on a step or a moment, attachments on a step and on the Document. |
| `library-builder-ui.js` | The Library builder (C21; Help, *Build the library...*), the owner's tool: Add projects... and Add hand-off zips..., the named steps by system, a row each to tick and fix (name, code, description), the same screens named differently side by side as one conflict, and Save library... (a new version, checked as the pipeline checks a library, the app's own file offered first). |

**Models** (pure: no DOM, no state; the unit tests drive them)

| File | Owns |
|---|---|
| `process-model.js` | Pure (C28, ADR-0030): `settle`, which brings the steps and `annotations.process_steps` together at every save (an edit to one occurrence reaches all; a rename to another step's name joins them), one rule with `process_model.py`, pinned by `shared/process-steps-golden.json`; `timesOf`, every occurrence of a step. |
| `runs-model.js` | The runs and their steps as the Process page shows them: their titles ("Transaction N"; a marker label that only numbers its run is not shown, `numberOnlyLabel`), the reference run (C3), step order (time, then `order`), chips and statuses, the carried merges, the probe line, a rename's propagation to the same drafts (`propagateName`), the names a row's rename suggests (`nameSuggestions`: the names used in the project). C28: whether a step is checked (`checkedTest`), and marking it so or not (`markChecked`, `markUnchecked`). C19: names propagate at every level (`propagateActionName`). |
| `sub-process-maps.js` | The maps a project holds (C19): `mapTree` (one map per sub-process, its traces, its number, and `steps`, the steps the PDD describes there in the order of the process, `processSteps`; one rule with the pipeline's `sub_process_maps.py`, pinned by `shared/sub-process-maps-golden.json`), `printedSteps` (every step the PDD prints, in its reading order), `stepNumbers` (the number the document gives each occurrence of a level, "3" or "3.4"), the tree finder `findStep` (a step at any depth, its list, parent and level), a level's places (`levelVisits`, one per visit), the visits of a node, `validPath`, `nodeName`, `mainMapName`. |
| `sub-process-verbs.js` | The pure half of the sub-process verbs (C19): the sub-steps drafted from a step's recorded actions (`draftSubSteps`, `action_key`; 2.0.1: the cells of one sheet filled one after another folded into one, "Fill in columns A to F", `cellOf`), Open as a sub-process, Group into a sub-process with its link repairs, Dissolve (and what it takes away), the rename of a sub-process's every occurrence. |
| `run-differences.js` | How a run differs from its reference; one rule with the PDD, pinned by `shared/run-differences-golden.json`. After the merge folding, a step whose own align key the reference lacks but whose name is a reference step's (whitespace collapsed, case ignored) is that step (`namedAlike`, 2.0.1). The Process page passes its words (`RUN_UNIT`: "transaction") and the document's numbers (`opts.numbers`). |
| `marker-edits.js` | The markers with `annotations.marker_edits` laid over them; which edits are newer than the last analysis (`pendingEditCount`, the run a moment later applies them). |
| `auto-apply.js` | D4: when a change to the transactions reaches the steps by itself (`appliesItself`: every project open for editing whose annotations can be read), when its run is due (`runDue`), when the top bar offers *Update the steps* (`updateShows`) and when a run holds the changes (`holdAfter`: a cancel or a failure). |
| `process-map-levels.js` | The process map as a directly-follows graph from the runs' steps, with the Start and End events and the step flow of contract C17 (`buildAnnotationDfg`, `flowEdges`, `stepLinks`, `mapNodeLabel`, where a drafted step or sub-step, with a `draft_key` or an `action_key`, is its name; one rule with the step BPMN, pinned by `shared/flow-links-golden.json`), and the value-free `processLabel` and `screenType` from the shared rule files. |
| `step-flow.js` | The pure half of the step flow (C17): what the Flow line says (`linkReading`, `inheritedLine`), the steps a link can go to, the edits (a link that always holds, `setLinkAlways`, C31), and the repairs when a target step is hidden, removed, merged or split. |
| `map-links.js` | What a click on the process map lands on (C18): a task names its step's map box, a data object its attachment (`DataObjectReference_<id>`), a text annotation its note; a system label (`isSystemLabel`: `TextAnnotation_system_<k>`, or a map's one `TextAnnotation_system`) or a Done by label (C25, the same test: `TextAnnotation_doneby_<k>`, or a map's one `TextAnnotation_doneby`), the legend of a copy made before 2.0.1, the flows, the events and the gateways do nothing. C19: a task and a collapsed sub-process carry their level (the names of the sub-processes around them), `projectPath` reads those names as the project's own sub-processes, and the ids in a plane are read without its `Sub<n>_` prefix. |
| `map-planes.js` | The maps of one BPMN file (C19): each sub-process's plane found by its path of names (`findPlane`), the path of an element's level and of a plane's root, the `Sub<n>_` prefix (`baseId`), the PDD's map pictures (`pddMaps`, the manifest `pddManifest`) and an exported image's name (`imageName`). |
| `system-names.js` | The one vocabulary of systems (C14) from `shared/system-names.json`: `systemName`, the site rule's `siteName` (2.0.1: a browser window on a site no rule names is named by the site its title ends with), `whereOfStep`, the systems the System field offers. |
| `sme-gives.js` | Pure (C24, lane C): what the SME gives at the end. `waitingAnswers` (the answers that wait under their fields: an answer with text, under one of the four keys, the field's text not the answer, the key not dismissed), `waitingLine`, `withDismissed`; `filesToAdopt` (the listed files in `attachments/` and in no attachment entry nor `sme_files_adopted`, and the names of those not in the folder), `adoptFiles`, `missingLine`, `fromSme`; the words (`WORDS`). |
| `readiness.js` | Pure (lane B-V2): what a reader of the next version will miss (`missing`): the steps the PDD prints at every level (`sub-process-maps.js` `printedSteps`: the reference transaction's and those done only in another) that nobody checked (`uncheckedSteps`, C28), have no name of their own (`NUMBERED_STEP`, the pattern the checklist's Write the steps reads too), no description (or only the recorder's narration), no picture or no system (a `group: true` sub-process is asked for neither), the decisions that do not say when, the empty document fields and a stale As-Is map; each entry `{ key, count, text, lead }`, `lead` a step, a document field or Process. The view passes the lookups (`document-view.js` `missingOf`); the Document's contents and the Hand off... dialog show it. |
| `step-information.js` (viewer root, pure) | Contract C26: the information a step uses or enters. `step.information`'s rules (`cleanEntry`, `entriesOf`, `addEntry`, `setField`, `removeEntry`: a name of at most 80 characters, an example and where it goes of at most 120, a line without a name not kept, a draft that gets, changes or loses a line edited; `joined`, `putJoined`, `splitInformation` for a merge, a dissolve and a split; `anyEntries` for the hand-off dialog's line), the editor's words (`WORDS`), and the recorded fields of a step read from its actions as the Technical details read them (`entered`, `recordedRows`: a field once, its first value its example). The pipeline's `step_context.py` `step_information` reads the key the same way. |
| `step-scope.js` (viewer root, pure) | Contract C25 as amended 2026-11-13: whether a step is no longer needed (`isNotNeeded`: `flags.waste`, else a stored `automation: "not_needed"`, any other stored choice ignored; `setNotNeeded` writes `flags.waste` only, so a stored `automation` round-trips untouched; `NOT_NEEDED_LABEL`, `NOT_NEEDED_TITLE`) and who does it (`doneByOf`, `recordingRole`, `doneByPlaceholder`, `setDoneBy`: one line, at most 80 characters, emptied the recording's role again). The pipeline's `step_context.py` reads the keys the same way. |
| `step-facts.js` | What the step's card says about a step: the pointer ("Transaction 1 at 0:19"), the Recorded line ("6 actions · ends at Search", 2.0.1), the drafting's narration (never shown as the description), and a length as the viewer writes it (`formatMs`, `dom.js` `formatDuration`). |
| `library-builder.js` | The Library builder's model (C21): the steps a project's analysts named (`namedSteps`: confirmed, edited or added by hand, with their screens), one entry per name in a system (`collect`), the rows (`rows`: the library's activities ticked, the projects' names after them, clusters of rows that share screens or a name, a conflict where the same screens carry different names), the library the ticked rows make (`buildLibrary`: a name the library has adds its screens to that activity), the version (`nextVersion`: the date and a counter). |
| `analyst-content.js` | The pure half of C16: where an untimed step goes and how it moves, the screenshots a step shows, the notes of a step or a moment, the implicit run's id. |
| `transcript-model.js` | The transcript's time rule (its video's start, C23; else its own sync, else the first video's; a sentence said before the recording reads "0:28 before"), the transcripts of a project placed and merged (`partsOf`, `forSession`), the ties made before the chain moves (`bindsBeforeChainEdit`), and every pick of sentences (for a step, outside the transactions, by speaker or search; lane E, E6: `listsAllTalk`, all of it while no transaction is marked). |
| `transcript-list.js` | Lane E (E3): the Transcript tab's rows (`tabModel`: every placed sentence in time order, the speaker where it changes, a stretch put aside as one row), the sentence at a moment (`currentIndex`; `sentenceIndexAt`, none inside a stretch put aside; lane W2: `sayingAt`, the caption under the video's, while the sentence is said), the search's marks and count. |
| `left-out.js` | Lane E (E4): the stretches of `excluded_ranges` (`stretchesOf`), the ones an analysis and its readers take (`analysisRanges`: none without a recording, where a stretch put aside is not part of the process), the skip when playing (`skipTo`, `nextStart`), the sentences the Transcript tab leaves out (`omitSentences`), the words of each kind of project (`wordsFor`). |
| `show-here.js` | Lane E (E5): the step "<step>" starts here acts on (`targetOf`), the step selected after it (`nextAfter`), the place in the process it keeps (`keepPlace`). |
| `session-summary.js` | The project line's facts, the request (the document's, `documentRequest`, 2.0.1, else the capture's, `requestOf`, AD-30), the name in Recents, the name an export is offered under (`exportBaseName`, lane FX3), the marker problems. |
| `reference-maps.js` | The edited maps store (ADR-0019): `annotations.reference_maps[]` plus `derived_maps/<id>.bpmn`; a new copy's row with nothing written (`forkEntry`, lane MV) or written at once (`fork`), keeping the signature of the maps its steps drew (`forked_from_steps`, lane FX2); for a copy made before that was kept, whether it is out of date (`isStale`: the signature of the process it was made from, `processSignature`, against the current one; a byte hash for a copy made before signatures) |
| `asis-freshness.js` | Whether an edited copy was made from the steps as they are now (lane FX2): `stepsMapSignature` (every map of the project, its boxes and lines, each box's notes, files, system, hand marker, sub-process and waste mark, C25's Done by when a step has one, and the Trigger and the Result), `copyStale` (the signature a copy kept, either form: the current one, or `stepsMapSignature(..., true)`, the one a copy made while C25's Automation choice existed kept, with its choices; else `reference-maps.js` `isStale`), `chosenAsIsStale` for the Process page's line and the checklist. |
| `checklist.js` | Pure: the acts that fit the project and which are done (`pathState`), the next one (`nextAct`, `nextActText`), the document's fields with their questions (`DOC_FIELDS`), and the messages without steps, a map or an analysis. |
| `control-words.js` | Contract C32, pure: what an action was on, in the words on the screen (a cell's column and row, what a choice was made for), the pipeline's rule (`shared/control-words-golden.json` pins both). |
| `picture-part.js` | Contract C32, pure: a screenshot by the part `stats.json` meta `pictures` names, the click marked; used by the step card and the Document. |
| `document-draw.js`, `document-page.js` | The Document's page: asked for at every change, one run at a time (`request`), and its blocks as elements, the contents and what is left in each section (pure). |
| `recognition.js` | Platform recognition of an interaction (ADR-0011), for the step card's list of recorded actions. |
| `identity-line.js` | The one readable line per captured control in that list (no marker on it: a project is recorded once, lane CC). |
| `timeline/timeline-core.js` | Ticks, lane packing and the lane stack; lane LANES: the bar of the whole length's geometry (`barBox`, `barCentreOn`, `barDragTo`, `barStep`, `barValue`) and a double-click's view of one transaction (`zoomToSpan`) ([VIEWER-TIMELINE.md](./VIEWER-TIMELINE.md)). |

**Widgets**

| File | Owns |
|---|---|
| `step-editor.js` | The step rows of a run (each with when its step starts on the one clock, 2.0.1) and the step editor (2.0.1, the owner's review), one column in the order of the work: the head (the name as the title, C21: the library's picker under it, opened by a click, typing or Down, a click or Enter picking one, with none one quiet line while the field has the focus; the state; the library code; one line of facts, the System field first, then the Done by field (C25: its placeholder the recording's role, "Sales assistant"; read only, the value or the role as text), then the screen, the pointer, how long, in how many transactions (on the Timeline in how many transactions); what you write (Description, "Said during this step", *Information* (C26, `informationHtml`: a header row naming the columns, the recorded fields as text marked *Recorded*, the analyst's lines as three fields labelled by their columns with *Remove*, then *Add information*, whose row is kept once it has a name, on Enter or when the focus leaves it; read only, text), the Flow line, C17: "Then: the next step", *Only when...*, *Decision...* whose row is one sentence of fields, the targets grouped back, ahead, another transaction's and End the process, and the tick No longer needed, C25: the waste flag, `notNeededHtml`, its words when ticked and nothing when not in a project opened read only); the screenshots; *Recorded* (open or closed as the analyst last left it, `localStorage` `pdt.recordedOpen`, open in a hand-off opened read only: its line, the actions with the control each acted on, the scissors); what is attached (attachments, notes, one row of adds). The rows of a transaction carry its differences from the reference (`opts.marks`, `opts.ghosts`, run-differences.js `rowMarks`), and a row's tick is a checkbox a keyboard reaches. The verbs that change a step's shape are under *Change this step* (steps-view.js `showStepContextMenu`). Name, System, Done by, a condition and a link's "when" save on Enter or when the field is left, No longer needed on its click, a link's target when it is picked, Description when it is left: there is no Save button. A double-click renames the row its first click landed on, even when that click's redraw moved the rows. |
| `refmap-ui.js` | The edited maps on Process (ADR-0019, narrowed by ADR-0031): *Draw the To-Be map* and *Edit the To-Be map* (it analyzes first when the steps changed since the map file was written), the new copy kept at its first change and dropped when it was left unchanged, *Edited maps* with the copies' roles for the PDD and *Delete*, the line shown while the PDD prints an As-Is copy (`syncMapBar`), the editor overlay (an As-Is copy read only), the step map kept current across the copies' own saves and the PDD's run (`keepingStepMapCurrent`), and the pictures of the PDD and of Export (`renderPlanesToPng`, `renderPlaneToSvg`). |
| `map-draw.js` | The process map drawn at every change (C29): what the drawing is made from (`projectText`), one drawing at a time with only the newest waiting (`request`, `busy`), an unchanged project given the drawing it had. Pure but for the `draw` it is given. |
| `map-path.js` | The way one transaction went through the map, read from the drawing (`pathIds`: its boxes and the lines and gateways between them). Pure. |
| `map-canvas.js` | The map on the Process page (C29): bpmn-js's navigated viewer over the drawing `map-draw.js` brings (`draw`: the part on screen stays where it was), the plane of the level shown (`showLevel`), the selected step's box (`select`), a transaction's way lit (`light`), a box's name typed in place, *Show the whole map*, and the clicks it hands to the page (`configure`). `createCanvas` makes another one, as the notes box has (C31). |
| `bpmn-viewer.js` | The bpmn-js modeler in the editor overlay: a copy opens on its own saved layout, a new one from its XML before its file exists (`xml`, lane MV); each edit, undo and redo is heard first (`onChange`: a new copy is kept then), written back after a short delay and reported to the save state; `flush` writes a waiting edit when the editor closes or another map opens; `changed` tells whether the map differs from the one opened. |
| `bpmn-text-wrap.js` | A bpmn-js module (lane FX3) given to every bpmn-js the viewer creates (the process map, the editor, the PDD's and Export's pictures): each name is wrapped between words in its own font and box before diagram-js lays it out, so a word that fits a line is never cut in two (`wrapLines`, `innerWidth`). Only the text drawn changes, never the diagram's file. |

## 4. The module graph

`renderer.js` requires the views and wires them together. A module never
requires `renderer.js`: the glue it needs is injected at boot as lazy
wrappers, so the load order does not matter.

```
renderer.js
  initFlowView({ rerenderActiveLevel, addStepAtTimestamp })
  initSession({ renderSessionPills, reloadSession, analyzeSession })
  initRecent({ onOpenSession })
  initStepsView({ ensureAnnoShape, persistAnnotations, jumpToStepInFlow,
                  watchStep, analyze })
  HandoffUI.initHandoffUI({ writeDocuments })
  RefmapUI.initRefmapUI({ sourceBpmnPath, analyze, hasSteps })
```

The same pattern repeats inside the Timeline: `flow-view.js` requires its
`flow-view-*` helpers and hands them what lives back in the hub
(`initVideo({ loadSessionIntoView })`, `initTimeline({ showMarkerInsertMenu,
showCaseContextMenu, includeAgain })`,
`initTranscript({ loadSessionIntoView, renderTimeline })`). The helpers
require each other one way only. Where a later module needs an earlier one
back, it requires it lazily at the call (the notes lane calls `analyst-ui.js`, the Document's
buttons reach `flow-view.js`),
so the graph stays acyclic.

A module may wire its own controls when it is required: the page is already
parsed when `renderer.js` loads it (`flow-view.js`, `flow-view-timeline.js`,
`flow-view-video.js`, `step-seen.js`, `analyst-ui.js` and
`layout-controls.js` do).

## 5. IPC surface

The renderer reaches the main process only through `ipc.js`, one wrapper per
channel over `ipcRenderer.invoke`, answered by `ipcMain.handle` in
`main.js`. The handlers that write answer `{ ok: false, error }` with a
sentence the analyst can read instead of throwing, and `null` when the
analyst cancelled a dialog; `viewer:loadSession` rejects with its reason,
which the renderer shows.

| Group | Channel | Does |
|---|---|---|
| Session | `viewer:openSessionFolder` | The folder picker. |
| | `viewer:openInNewWindow` | Lane MW: the project folder given (or the one project folder it holds) opens in a new window; `{ ok: false, error }` and no window when it is no project. |
| | `viewer:openHandoffDialog` | The file picker for a hand-off zip (C20): the chosen `.zip` path, or null. |
| | `viewer:loadSession` | Loads a folder (below), or a hand-off zip: extracted under `<userData>/handoffs` (`handoff-open.js`) and its project loaded read only, the answer adding `openedZip` and `handoffReused`. The window that asked now holds the project (section 12). |
| Analysis | `viewer:runNormalizeExtended` | Runs `normalize.py` (`mine`, `pddOut`, `pddMapImage`, `pddTobeImage`, `pddMapImages`, and C20's `techOut` and `handoff`; C21's `--library`, the app's library file, when it exists and the pipeline takes the flag); streams its log. |
| | `viewer:cancelNormalize` | Stops the run in progress. |
| Annotations | `viewer:saveAnnotations` | The backup copies, then the atomic write; moves removed analyst files out and back (screenshots, attachments, the video's copy, the edited maps' files). |
| | `viewer:restoreAnnotationsBackup` | The unreadable banner's Restore the newest backup: keeps the unreadable file as `annotations.unreadable-<time>.json`, copies the newest readable backup into place (the one confirmed, else refused). |
| The activity library (C21) | `viewer:readAppLibrary` | The app's library file, read (Help's line, the builder's start). |
| | `viewer:libraryAddProjects`, `viewer:libraryAddZips` | The Library builder's sources: a folder or a zip dialog, then each project's `manifest.json` and `annotations.json` (a zip read where it is), and the ones that could not be read. |
| | `viewer:saveLibrary` | The builder's library, checked again, then a save dialog on the app's library file and a temp-file-then-rename write. |
| Export and shell | `viewer:exportFile` | A save dialog, then a copy of the given file. |
| | `viewer:saveSvgFile` | A save dialog, then the SVG text. |
| | `viewer:exportProjectZip` | Zips an open project next to its folder (`project-zip.js`); refused while that project's analysis runs, one zip of a project at a time. Answers the zip's path, size and entry count. |
| | `viewer:exportPddZip` | 2.0.1: the save dialog for `<name>.zip`, then the PDD the renderer had written with its attachments (`pdd-zip.js`); main reads the attachments from the project's `annotations.json`. Answers the zip's path and how many files it carries, or null when the dialog was cancelled. |
| | `viewer:exportHandoffZip` | Contract C20: the hand-off's zip next to the folder, with the PDD (required), the Technical details and the map files (each optional) passed at its root, and `Start here.txt` naming the version as `annotations.json` records it (`handoff-zip.js`); the same refusals as the Whole project zip, and a project opened read only. |
| | `viewer:openHandoffFile` | Contract C20: in a hand-off opened read only, opens the PDD (`kind` "pdd") or the Technical details ("tech") it came with. |
| | `viewer:revealFile` | Shows a file in its folder (Explorer, the file selected). |
| | `viewer:openExternal` | Opens a screenshot, after the path checks (section 1). |
| Video | `viewer:attachExternalVideo` | The video file picker (several files at once; one with `single`, for a Replace). |
| | `viewer:copyVideoIn` | Copies the video into `video/` when it is outside the folder and answers the path to store (relative when it is in the folder); the renderer writes `external_videos` as one undoable edit. |
| Transcript (C8) | `viewer:importTranscript` | The file picker, then `transcript_import.py`: into `file` (a Replace), or the next free `transcript-N.json` (`add`), tied to `videoId` (C23). |
| | `viewer:removeTranscript` | Parks the transcript `file` and its original in `transcript/` for an Undo; answers where (`tag`, `files`). |
| | `viewer:restoreTranscript` | The Undo of a removal: the parked files come back (a file attached since is kept). |
| | `viewer:saveTranscriptSync` | Writes a transcript's sync offset (`file`), or ties transcripts to their videos (`binds`, C23). |
| New projects (C16) | `viewer:chooseNewProject` | For a video project the video, then one save dialog for the project's name and folder. |
| | `viewer:createProject` | Makes the folder chosen last. |
| Analyst files (C16) | `viewer:addScreenshot` | Writes `screenshots/analyst/<id>.<png\|jpg>` from a file, a video frame or a pasted image. |
| | `viewer:addAttachment` | The file picker, then a copy into `attachments/`. |
| | `viewer:openAttachment` | Opens an attachment of a loaded session, or shows it in its folder. |

Three messages go the other way: `viewer:openInitialSession` (the project
a window opens as it loads: the `--session` folder, or the one a new window
was made for), `viewer:normalizeLog` (the
pipeline's output as it runs) and `viewer:projectWrite` (each write of a
project folder: `{ folder, channel, phase: "start" }`, then `{ folder,
channel, phase: "end", ok, error, code }`, `channel` one of `annotations`,
`video`, `transcript`, `screenshot`, `attachment`), exposed as
`onOpenInitialSession(fn)`, `onNormalizeLog(fn)` and `onProjectWrite(fn)`.

`loadSessionData()` in `main.js` assembles the session the renderer holds:

```
{ sessionFolder, manifest, events, stats, analysis, annotations,
  annotationsError, obsSync, recordingPath, recordingAvailable,
  externalVideoOffsetMs, videos, integrity, transcript, transcriptError,
  transcripts, readOnly, library }
```

C23 (2.0.6): `videos` lists the project's videos, `[{ id, stored, path,
offsetMs, inMs, outMs, lengthMs }]` (`path` the file found on this machine,
null when not found); `recordingPath` and `externalVideoOffsetMs` are the
first one found, for what reads one video. `transcripts` lists every usable
transcript, `[{ file, transcript }]`; `transcript` is `transcript.json`'s.

`readOnly` (contract C20) is true for a folder under `<userData>/handoffs`,
where a hand-off opens: every handler that writes a project folder, or runs
the analysis, refuses such a folder first (`_refuseReadOnly`), before any
dialog and before the save state hears of a write. `viewer:loadSession`
adds `openElsewhere` (lane MW): true, with `readOnly` true, when another
window has the project open for editing; those handlers refuse that
window's writes the same way.

`events` are sorted by time (malformed lines skipped). The video is the
analyst's attached one when its stored path resolves on this machine, else
the OBS recording the manifest names. `integrity.missing` lists the files
`session-integrity.json` declares that did not arrive.

## 6. State

[`state.js`](../../viewer/state.js) is one store with getters and setters and
a topic bus; there is no framework.

| State | Holds |
|---|---|
| `session` | The loaded session (section 5). |
| `level` | `overview`, `flow` or `steps` (shown as Process). |
| `selectedStepId`, `multiSelectedStepIds` | The step selection on Process. |
| `zoomFactor` | The Timeline's zoom. |
| `selectionRange` | A Shift-drag range on the timeline. |
| `pendingStepJump`, `pendingStepReveal` | A moment or a step Process should show on arrival (at the step's own level, C19). |
| `mapPath` | The level shown (C19): the path of map nodes from the main map down, `[]` the main level. The map, the list and the Timeline's steps lane follow it; a project opened resets it. |
| `analysisRun` | `{ folder, status }` of the last run: `running`, `failed` or `cancelled` (null once one succeeds). |
| undo and redo stacks | Annotation snapshots, at most 50 each, each pinned to its session folder. |

`State.subscribe(topic, fn)`, `State.emit(topic)` and `State.batch(fn)` are
the bus. The topics and who listens (`renderer.js`):

| Topic | Re-renders |
|---|---|
| `steps` | Process and its map, the Document |
| `timeline` | the timeline, the Screenshots tab, the Timeline's pane |
| `markers` | the status line, the Document, the Timeline's pane |
| `analysis` | the Document |
| `mapPath` | Process |

**Kept on this machine** (`localStorage`, every key starts with `pdt.`):

| Key | Written by | Holds |
|---|---|---|
| `pdt.recentSessions` | `recent.js` | The recent projects. |
| `pdt.theme` | `theme.js` | `light` or `dark` (the inline script in `index.html` reads it before the first paint). |
| `pdt.timelineState` | `flow-view-timeline.js` | Per session folder, the timeline's zoom and scroll. |
| `pdt.timelineLanes` | `flow-view-timeline.js` | Which lanes are shown. |
| `pdt.stage.timelineHeight`, `pdt.stage.videoWidth` | `layout-controls.js` | The Timeline's dragged sizes (lane SCREEN): the timeline's height, the video's width. The old `pdt.timelineHeight` and `pdt.videoWidth` are not read. |
| `pdt.stepsSplit` | `pane-splitter.js` | The Process page's divider: the list's share of the width. |

## 7. Render pipeline

**Load.** `loadSessionIntoView(folder)` (`flow-view.js`):

```
Ipc.loadSession(folder) -> State.setSession(...)
  -> undo stack reset (another folder) and a new undo baseline
  -> the top bar's levels show; the annotations error banner
  -> the save state (another folder starts over; an unreadable annotations.json is Not saved)
  -> Recents
  -> the video (or, lane W2, a recording's screen from its screenshots, else the slim no-video band), Sync video only with a video
  -> the timeline's first row (Play and Add step only with a video)
  -> renderTimeline, the Raw events table, the Screenshots tab (the pane follows the topics),
     the timeline summary, renderStepsLevel, renderOverviewLevel
  -> the remembered timeline zoom and scroll
  -> the automatic analysis when the session needs one (section 8)
```

The Document, the Timeline and Process are rendered on load, whichever is on
screen; the process map is drawn only while Process is on screen with its map
shown.

**Edit.** An edit never reloads the session:

```
edit -> persistAnnotations(annotations, label, topics)     (session.js)
     -> saveAnnotationsWithUndo -> viewer:saveAnnotations
     -> State.emit(topic) for each topic the edit touched
     -> the views that listen re-render in place
```

**Analysis.** A finished analysis reloads the session from disk
(`loadSessionIntoView(folder, { afterAnalysis: true })`): the pipeline has
rewritten `annotations.json`, `stats.json`, `analysis.json` and the map
file.

## 8. The automatic analysis

There is no Analyze button (AD-22). `flow-view.js` runs the pipeline by
itself:

- **On open**, when `normalize-result.analysisNeed(session)` says so: no
  `stats.json` or `analysis.json`, or an `analysis.json` whose `format` is
  missing or lower than `ANALYSIS_FORMAT` (the number
  `normalization/pipeline_stages.py` writes; SCHEMA.md says what each
  number brought). Once per folder in a
  window, never from an analysis's own reload, and not while
  `annotations.json` cannot be read.
- **After a change the drafts depend on**: *Apps outside the process*, a
  stretch left out of the analysis and *Include again*, and an undo or a
  redo of either of those two (`session.js` `revertFollowUp`).
- **A moment after a change to the transactions** (D4, in every project
  open for editing; 2.0.3 had it only without a recording): a transaction
  added, moved, ended, renamed or deleted, and an undo or a redo of one
  (`session.js` `revertFollowUp` "markers", which marks the markers changed,
  `flow-view.js` `markersReverted`). `flow-view.js` `scheduleAutoApply` runs
  it `AUTO_APPLY_MS` (1.2 s) after the change, once no dialog is open, no
  key was pressed for as long, no side is dragged and no field holds unsaved
  typing; a save while it runs stops it (`yieldAutoApply`) and it runs again
  after. It asks nothing and says nothing when it worked. A run the analyst
  cancels, or one that fails, holds the changes: the status line offers
  *Update the steps*, and the next change runs it again too
  (`auto-apply.js`: `runDue`, `updateShows`, `holdAfter`). The step
  selected, the step opened in the Timeline's pane, the transaction
  Process shows, the pane's scroll and the clock's moment stay as they were.
- **Inside the acts that need a current map file**: *Draw the To-Be map*,
  the PDD export and the two map exports, when `process_map_step.bpmn` is
  missing or older than the steps.

The map on Process needs none: it is drawn from the steps (section 2). The
edited maps' own saves and the PDD's run rewrite `annotations.json` without
changing a step, so a step map file current before them stays current.

One run is deliberate and asks first when the session has steps:
*Re-analyze* (Help, Troubleshooting).
Every analysis passes `--mine` (the PDD export's own run does not); every
run passes `--library` with the app's library file when it exists (contract
C21: a project's first analysis copies it into the folder as
`library.json`, and the project keeps that copy). The session the viewer
loads carries the library the project reads (`library`: its `library.json`,
else the app's).

Runs go one at a time (`runPipeline` queues them). While one lasts the
status line says "Updating steps and map..." with Cancel, the page stays as
it is, and the main process refuses annotation writes to that folder. A
failed run opens the analysis log (`#log-host`) with its failure sentence
first; a cancelled one does not. Confirmed, edited, added and hidden steps
survive every run.

## 9. Edits, undo and saving

Every annotation write in the renderer goes through `session.js`:

- `saveAnnotationsWithUndo(annotations, label)` writes, and only a write that
  reached the disk becomes an undo entry (the state before the edit).
- `persistAnnotations(annotations, label, topics)` saves with undo and emits
  the topics (default `steps` and `timeline`).
- `saveAnnotationsDirect` writes without an undo entry: opening a run
  (`opened_runs`), *Apps outside the process* (an analysis follows at once)
  and the taking back of a new map copy whose changes were all undone
  (`refmap-ui.js`).
- A failed write shows one error toast and rejects, so the caller's success
  message never follows an unsaved edit; the edit stays in memory and the
  next successful save writes it.
- `performUndo()` and `performRedo()` write the snapshot back and re-render
  in place. Opening a run is not an edit: the runs opened so far stay
  opened across an undo. The stacks are reset when another folder opens.
  An undo or a redo that changes `excluded_ranges` analyzes again, and one
  that changes the videos (`external_videos`, `external_video`) reloads the
  project (where the videos are is read as it loads), or analyzes it again
  when the transactions moved with them (C23): `revertFollowUp` (lane CC).
- `recordFileAct(label, { undo, redo })` puts a change of files that
  `annotations.json` does not name on the same stacks: Remove transcript,
  whose undo puts its parked files back and whose redo takes them out
  again (lane CC).
- The map editor has its own undo (bpmn-js's command stack): while it
  shows, Ctrl+Z and Ctrl+Y are its keys, and `renderer.js` runs none of the
  viewer's shortcuts (lane MV).

The main process writes `annotations.json` through `annotations-store.js`:
the current file is copied to `annotations.json.2` (the older copies move to
`.3`, `.4`, `.5`), the new content goes to a temp file that is renamed over
it, and a file that cannot be read is never replaced.

What each level edits: Process the steps, `pattern_run`,
`opened_runs`, `step_filters`, `reference_maps` and the copies' files in
`derived_maps/` (a new copy only at its first change); the Timeline `marker_edits`,
`excluded_ranges`, `external_videos` and the notes at a moment; the step's
card a step's fields (its flow, `only_when` and `links`, included), its
screenshots, notes and attachments; the `document` and the
attachments. Add, Replace, Sync, Trim and Remove video write
`external_videos` through the undo stack like any edit (lane CC). Written by
the main process directly, not through the undo stack: the transcript's
attach and sync, and the ties of the transcripts to their videos made before
an edit of the chain (they keep every sentence where it is). (The saved processes of contract C5 left the app on
2026-09-24: a process is recorded once; the remembered step names of C4 on
2026-09-25, contract C21: files left in `pdt-library` are not read.)

**The save state** ([`save-state.js`](../../viewer/save-state.js),
`#save-state` in the top bar) says whether the analyst's work reached the
folder. Its sources: the main process's `viewer:projectWrite` reports
(section 1) and, for the map files the renderer writes itself, `noteWrite`
with the channel `map` (a new copy or a duplicate from `refmap-ui.js`, the
editor's delayed write from `bpmn-viewer.js`). The rules:

- *Saving...* shows once a write has lasted 300 ms, so a quick save does
  not flash; the word fades in again after each save.
- A failed annotations or map save leaves the change on screen, and only a
  later save of the same kind writes it: *Not saved* stays until then. A
  failed write of another kind (a video, a transcript, a file) left nothing
  waiting, so the next successful save of any kind ends it. The act's own
  error toast still shows.
- An `annotations.json` that cannot be read is *Not saved* from the moment
  the project opens.
- Opening another project starts over; a report for another folder changes
  nothing.
- A hand-off opened read only reads *Read only*, its version in the
  tooltip, and no report changes that (contract C20).

## 10. Exports

The Export menu's items live in `renderer.js`; the PDD and the BPMN file
share `exportArtifact` with the Document's last act. Every export ends the
same way: its folder opens in Explorer with the file selected
(`viewer:revealFile`), and a toast names the file. The analyst stays on the
level they are on. A file is offered under the project's name and its kind
(`session-summary.exportBaseName`, lane FX3): the document title once it is
written, else the recording's name (`manifest.label`), else the request,
else the folder's name, made fit for a Windows file name: *Order to cash
PDD.docx*, *Order to cash map.bpmn*, *Order to cash As-Is map.bpmn*.

- **PDD (.docx).** The maps are drawn off screen by bpmn-js
  (`RefmapUI.renderPddMaps`): the As-Is copy chosen for the PDD and the
  To-Be copy, as PNG files passed with `--pdd-map-image` and
  `--pdd-tobe-image`. With no As-Is copy, the map from the transactions
  (`process_map_step.bpmn`, analyzed first when it is missing or older than
  the steps) is drawn the same way. C19: each sub-process's map with a
  number (`map-planes.pddMaps`) gets a picture too, the As-Is copy's plane
  for its path when the copy has one, else the step BPMN's
  (`RefmapUI.renderPlanesToPng`), listed in a manifest in a temp folder and
  passed with `--pdd-map-images`. The pipeline writes the document to a
  temp path that was empty before the run, and the analyst is offered the
  file only when this run wrote it (`pddExportOutcome`). While Process says
  why there is no map, the PDD says so too.
- **Process map (image)** (`exportMapSvg`). The map the PDD prints, at the
  level Process shows (the main map unless a sub-process is open): its plane in the chosen As-Is
  copy, else in `process_map_step.bpmn` (analyzed first when it is missing
  or older than the steps), drawn off screen by the PDD's renderer
  (`RefmapUI.renderPlaneToSvg`) and saved as SVG, offered as
  `<project> map.svg` or `<project> As-Is map.svg`, and a sub-process's as
  `<project> map of sub-process <number>.svg` (`map-planes.imageName`). While Process says why there is no map, nothing is saved
  and the toast says so.
- **Process map (BPMN).** The chosen As-Is copy, else
  `process_map_step.bpmn` (analyzed first when it is missing or older than
  the steps): one file with every map.
- **Technical details (.xlsx)** (`exportTechDetails`, contract C20). The
  pipeline writes the workbook (`--tech-out`) to a temp path in one run, as
  the PDD does, and it is offered as `<project> Technical details.xlsx`. The PDD and
  the workbook share `writeDocuments`: the maps drawn first for the PDD,
  one run, each file offered only when this run wrote it.
- **Hand off...** (`views/handoff-ui.js`, contract C20). One dialog, "What
  changed in this version?" (filled with "First hand-off" for version 1; OK
  waits for a note). Lane B-V2: when `readiness.js` finds what a reader of
  the version will miss, the dialog lists it above the note (at most six
  lines, `dialogOptions`, through `promptModal`'s `list` option), each line
  a link that cancels and goes where it is fixed, and OK reads "Hand off
  anyway". The entry `{ version, handed_off_at, by (the Windows
  user), note }` goes into `annotations.handoffs` as one undoable edit
  ("Hand off version N (the zip file stays)"), the step map kept current
  (`keepingStepMapCurrent`); then `writeDocuments` makes the PDD and the
  Technical details for the version (`--handoff N`: the analysis first when
  the step map is older than the steps, as for the PDD), and the main
  process writes `<project> v<N>.zip` next to the folder
  (`viewer:exportHandoffZip`): the folder without `annotations.json.2` to
  `.5` and `normalize.log` at its root and any `*.pdt-staged` or
  `*.zip.building` (`handoff-zip.js leftOutOfHandoff`, the optional
  `leaveOut` of `zip-folder.js`), and at the zip's root
  `<project> v<N> PDD.docx`, `<project> v<N> Technical details.xlsx` (only
  when the run wrote it: none where nothing was recorded, `techWritten`),
  `<project> v<N> map.svg` and `<project> v<N> map.bpmn` (the main map, by
  the two map exports' own sources, renderer.js `mapSvgOf` and
  `mapBpmnSource`; none when no map can be drawn) and `Start here.txt`
  (`handoff.js startHereText`). The names come from `handoff.js fileNames`.
  `<project>` is the name the Document's card shows (`session-summary.js
  displayName`), made safe for a file name. A zip is never written over
  another (" (2)" and on). Explorer opens at the zip, and the toast says
  that Ctrl+Z takes the version back while the zip stays. A hand-off that
  does not finish takes its entry back at once (`session.js
  takeBackLastEdit`, or an edit of its own when another edit came after
  it), so no version is recorded without its zip. Export pulses while it
  is made, and its item reads "Handing off...".
- **Whole project (.zip)** (`exportProjectZip`). The main process zips the
  project folder next to it (`viewer:exportProjectZip`, `project-zip.js`):
  `<name>.zip`, or `<name> (2).zip` when that name is taken, so an earlier
  zip is never replaced. The zip's root is the folder itself, so extracting
  it gives the project back. While it is made, Export pulses (`aria-busy`)
  and its item reads "Making the zip..."; the toast gives the zip's size. A
  project whose analysis is running is refused (the pipeline replaces files
  through temporary ones), and so is a second zip of the same project.

## 11. A hand-off opened read only (contract C20)

The owner: a developer builds from a hand-off and adds nothing to it; the
analyst's project is where changes are made. *Open a zip...*
(`#btn-open-handoff` in the Open menu, `#btn-open-handoff-hero` on the page
shown while no project is open) asks for the zip with a file dialog
(`viewer:openZip`; Windows' folder dialog, the one *Open project...*
shows, lists folders only, and an Electron dialog cannot pick a file and a
folder at once): a hand-off (`handoff-open.js zipKind`) goes to
`viewer:loadSession`, which extracts it
under `<userData>/handoffs/<project> v<N>/` (`handoff-open.js`), or finds
where the same zip was extracted before, and loads its project folder with
`readOnly: true`. A newer version
is a zip, and a folder, of its own: it just opens, and nothing compares it
with another. A zip that is no hand-off (the SME's recording, a Whole
project zip) is unzipped for editing instead (lane B4a, section 1). A hand-off unzipped by hand
(Extract All, then Open project on its folder) opens read only too: its PDD
and Technical details of the version the project lists last lie beside the
project folder (`handoff-open.js isReadOnlyProject`, the rule main refuses
writes by).

Everything can be looked at and played: every level, the
video, the transcript, the map (drawn from the hand-off's steps, nothing
written), and the PDD and the Technical details it came with (Export, *PDD of
this version*, *Technical details of this version* when the zip has them,
opened in their programs). Nothing can change:

- **No editing control.** The page carries `.app.read-only`
  (`flow-view.js loadSessionIntoView`), and the rules in `styles.css`, beside
  the unreadable-annotations page's (lane FX2), hide every control that
  changes the project on every level: the next act and what the contents
  say is left, the acts of the
  video's and the transcript's rows (left out of the page), Process's bar, the ticks, Mark
  as checked and Mark all as checked, the step card's acts, the Timeline row's Add
  step, Start or End transaction, Add note and a stretch's acts,
  Sync, the transcript lane's acts and the markers' Move and Delete, Draw the
  To-Be map and Edited maps, Help's
  Re-analyze, and the Export items that write. The step card's fields and
  the document's are read only (`read-only.js lockInputs`: a dashed edge, no
  fill).
- **No verb without a control.** The shortcuts that edit (Ctrl+Z, Ctrl+Y,
  Ctrl+Enter, Alt+Up and Alt+Down, Enter, N, S and M on Process, S on the
  Timeline) do nothing (`renderer.js _editsInReadOnly`); a double-click
  renames nothing; the right-click menus keep only the ways to look (a
  step: Open sub-process, Show on timeline, Play; the Timeline: Open in
  Process; a stretch left out: Go to its start); opening a transaction
  records nothing (`opened_runs`); a paste adds no screenshot.
- **No save, no analysis.** `session.js writeAnnotations` refuses a
  read-only project before the main process (so no Undo entry is ever
  recorded), the analysis never starts (on open, from a verb:
  `analyzeSession`, `runPipeline`), and the
  main process refuses every write into a folder under `<userData>/handoffs`
  (section 5), so a control that slips through changes nothing.
- **The project line** (`#ov-handoff`, the first line of the project's card) reads
  "Version 2, handed off 2026-09-25 by rasha · Read only", what changed in
  its tooltip; the top bar's save state reads *Read only*, and the Recent
  list names the entry "<name> · version 2, read only".

## 12. Several windows (lane MW)

The owner: a PM works on one project and opens another at the same time, or
keeps one open for reference while working on another. Not over
complicated: one process, several windows, no lock files.

- **Opening.** *Open in a new window...* (`#btn-open-new-window`, the Open
  menu) asks for a project folder with the folder dialog, and each recent
  project in the Open menu has a button that opens it in a new window
  (`.recent-menu-newwin`); both go through `viewer:openInNewWindow`, which
  makes a window (`main.js createWindow`, the size of the window it opens
  from, a little lower and to the right) that opens the project as it
  loads (`viewer:openInitialSession`). The project on screen stays open.
  Each window is named after its project ("Order entry · Process Discovery
  Viewer", "(read only)" added when it is), so the taskbar tells them apart.
- **One viewer per profile.** `app.requestSingleInstanceLock()`: a second
  start of the viewer (the shortcut clicked again, a `--session` launch)
  opens a new window in the running one, with its `--session` (`main.js
  sessionArg`, resolved in the folder it started in), and ends. Two
  processes on one profile did not share the recent projects and settings
  (the second got an empty Local Storage and its changes were lost when it
  closed), and the second emptied `<userData>/pdt-removed` as it started,
  taking the first one's files waiting for an Undo.
- **The same project twice.** The main process keeps which window shows
  which project (`window-registry.js`, keyed by the window's webContents
  id; a folder is one project whatever its case or slashes). A project open
  for editing in one window opens read only in another: `viewer:loadSession`
  answers `readOnly: true` and `openElsewhere: true`, and the page is a
  read-only page as in section 11 (`.app.read-only`, plus `.app.open-elsewhere`,
  which hides the hand-off's two Export items), its project line
  `#ov-elsewhere` "Open in another window: read only here" and its save
  state *Read only*, its tooltip saying where changes are made. Every
  handler that writes a project folder refuses that window's writes
  (`_refuseReadOnly(folder, sender)`), never the editing window's. A hand-off
  opens read only in every window and holds nothing.
- **Letting go.** A window that opens another project, or loads its page
  again, lets its project go; a closed window lets it go and stops an
  analysis it was running (the run moves nothing in, and its staged files
  are cleared). A window opened read only stays so; opened again once no
  window edits the project, it opens for editing. Nothing is written for
  this anywhere, so nothing is left behind and no zip can carry it.
- **Per window.** A dialog opens over the window that asked (`_winOf`), the
  write reports and the analysis log go to it, Cancel stops its own
  analysis, and New project remembers its choice per window. One analysis
  of a project runs at a time, whichever window asked. The recent projects,
  the theme and the layout are the profile's, shared by every window (a
  window reads them as it draws them).
- **Closing.** Closing a window closes only its project; the viewer ends
  with its last window.
