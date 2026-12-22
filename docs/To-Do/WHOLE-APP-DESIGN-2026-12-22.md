# The app as a whole: a design (2026-12-22)

**Status: the direction approved by the owner on 2026-12-22; piece 1 (section
4), piece 2 (ADR-0030), piece 3 (ADR-0031), piece 4 (ADR-0032) and piece 5
(ADR-0033) built the same day on branch `map-names`; piece 6 not started.** The owner, after the
full pass review: a recording they shared is there to show how capture works;
the pass is about the entire app and its design. This replaces section 7 of
[FULL-PASS-REVIEW-2026-12-22.md](FULL-PASS-REVIEW-2026-12-22.md) from P2 on;
that review's findings stand.

**What it rests on.** Four starts looked at in the viewer at 1366x768: a
project from a call's video halfway through (five steps marked), pasted notes
in an empty project, a short recording, the finished demo. The demo's exported
PDD read as text. The capture app's windows drawn from their own pages.
**Not done:** a live recording in this pass, the packaged build, a real
process manager using it, the pictures tried in code.

Pictures (drawn, not built) and their sources:
[design-2026-12-22/](design-2026-12-22/). They use the demo's content.

## 1. What is wrong with the whole

The app shows its data, one tab for each kind. The process manager has one
thing to make: a process, written down.

1. **The process is stored nowhere.** Only what happened in each transaction
   is. "Find the customer" done in four transactions is four steps, each with
   its own description, system and flow. The demo has 19 step records for a
   process of six steps.
2. **So the document leaves steps out.** The PDD's section 3.2 describes the
   reference transaction's steps only. The demo's map shows six steps and the
   document describes three; *Create the new customer*, *Print the order
   confirmation* and *Look up the SAP material* are lines under "Differences
   between transactions". A reader cannot do the process from it.
3. **The same steps are listed in three places** (the Timeline's pane, Steps,
   the Map) and edited in three (the pane, the Steps editor, the map's panel).
   In a project from a video the three lists are the same list.
4. **The map can be edited into a second truth.** *Edit as the As-Is map*
   makes a copy the steps know nothing of. It goes stale and is made again.
5. **The document is never seen.** Its fields are a form on the Overview; the
   page they make appears first in Word, after an export.
6. **The words follow the storage:** reference transaction, confirm, draft,
   edited, added, hidden, As-Is copy. A process manager with a video and five
   steps meets "One transaction (not marked)".

## 2. The idea

**One process, its evidence, its document.** Three places instead of four:

| Place | The question it answers | Takes over from |
|---|---|---|
| **Timeline** | What happened, and when? | Timeline (kept as approved 2026-11-10) |
| **Process** | What are the steps, and what comes next? | Steps, Map, the As-Is copy, the step panel, *How the transactions ran* |
| **Document** | What does the reader get? | Overview, the Checklist, the export surprise |

- A step exists **once**. What a transaction did is an occurrence of it: a
  time, a picture, what was recorded there.
- The map **is** the steps. A box renamed on the map is the step renamed.
- The document shows every step on the map, the ones done only sometimes too,
  each with its condition.

## 3. The places

### 3.1 Process

![Process](design-2026-12-22/process.png)

- The map on top, in one row; the usual way straight, what happens only
  sometimes above it. The application above a box and who does it below: the
  team's own notation.
- The step under it, in the order a reader needs: what the person does, what
  is entered, what happens next. A part with nothing in it is not shown;
  *Add* holds them. The picture on the right, with every place it was seen.
- *Transaction 2* lights that transaction's way through the map and says what
  it did differently, which replaces reviewing lists of differences.
- *Show as a list* is the same steps as rows, for long processes and the
  keyboard. A transaction chip shows only when there are two or more.

### 3.2 Document

![Document](design-2026-12-22/document.png)

- The page as it will print, written in place. An empty place is marked where
  it is and says what to write. The checklist becomes the contents list.
- Beside the place being written: what the SME answered and what was said in
  the call, each with one click to use it.
- *Hand off...* belongs here. Word stays the format that travels.

### 3.3 Starting from notes

![Notes](design-2026-12-22/notes.png)

- An empty project opens on Process with the notes box ready. "If ..., ..."
  becomes a decision, "in SAP" the system, a first line without a number the
  title. The map draws as they type, so a wrong reading shows at once.

### 3.4 Timeline

Stays. It marks moments: steps, transactions, notes, stretches to leave out.
Its Steps tab opens the same step card as Process.

### 3.5 Capture

The recording bar (Next transaction, Pause, Stop) and the four questions at
the end are right: the SME has little to do. What is weak is what is seen
under the click, and it cannot be repaired later:

- a click is recorded only when the control reports it; one that does not
  report (some tiles, links and grid cells) is lost;
- a grid cell has no column name, and a field often none a person would use;
- the picture is taken every few seconds, not when Save is clicked, and does
  not know where on it the work was.

So: read the control under every click, the column and row it sits in, the
label beside it and its place on the screen; take the picture at the button
that ends a step; show it zoomed to that place (as drawn in 3.1, where the
demo's full screen shrinks to unreadable).

## 4. Order of work

Each piece is worth having alone. Sizes are relative.

| | Piece | What the process manager gets | Size |
|---|---|---|---|
| 1 | The document describes every step on the map | A PDD someone can work from, on today's projects | small |
| 2 | One process: a step stored once, with its occurrences | Write it once; no reference, confirm or draft to learn | large, the base for 3 to 5 |
| 3 | The Process place | Map and steps in one, edited once, drawn at once | large |
| 4 | The Document place | The page, written where it is read | medium |
| 5 | Notes that draw the map | A map in a minute from a call's notes | small to medium |
| 6 | Capture sees what was clicked | Better names and pictures by themselves | medium; its own folder, any time |

1 comes first: it repairs what is handed over today. 2 is a change of the data
model and needs an ADR and a way to bring existing projects along: a step's
text from the reference transaction, else the first transaction that has one,
and a differing text in another transaction kept as a note, never dropped.

## 5. What goes

Overview as a form; Steps and Map as separate places; the step panel; the
editable As-Is copy (existing ones stay readable; the To-Be map stays an
editable copy, since it is another process); *How the transactions ran* as a
second map; Confirm transaction and *Use as reference transaction*; the state
badges, but for one: written by the recorder and not yet looked at.

## 6. What could be wrong with this

- **Two steps with one name that differ.** Today they are one box on the map
  already. A step needs a *This is a different step* act.
- **A long process.** Thirty steps in one row is a long drag; the list and the
  sub-steps carry it. Try it on a real one before building 3.
- **A page in the app that must match Word.** It should show the same content
  in the same order, not the same page breaks, and say nothing else.
- **Confirming goes.** If the owner uses it to know what was checked, the one
  badge has to say that.
