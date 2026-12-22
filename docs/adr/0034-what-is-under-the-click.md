# ADR-0034: What is under the click

**Status:** Accepted
**Date:** 2026-12-22
**Deciders:** Project owner
**Related:** [ADR-0001](0001-click-recorder-sidecar-language.md) (UI Automation events, no mouse hook), [ADR-0011](0011-platform-recognition-layer.md), [WHOLE-APP-DESIGN-2026-12-22.md](../To-Do/WHOLE-APP-DESIGN-2026-12-22.md) (section 3.5, piece 6, approved by the owner), contract C32.

## Context

What the recorder does not see cannot be added later. Three things were
missing:

- A click was recorded only when the control reported it to Windows. Tiles,
  some links and grid cells report nothing, so the click was lost.
- A grid's cell was recorded by what it holds ("Open"), without its column or
  its row, and many fields by their hint ("MM-DD-YYYY") or by nothing.
- A screenshot was taken every few seconds or at a change of screen, so the
  form a Save ended was half empty in it or gone, and nothing said where on
  the screen the work was. A whole screen printed in a document cannot be
  read.

The review proposed a mouse hook. ADR-0001 rules hooks out: security programs
treat one as spying, and a slow hook delays every click on the computer.

## Decision

1. **The recorder asks whether the left mouse button is down**, about a
   hundred times a second (`GetAsyncKeyState`, as its window picker does). No
   hook, and never a key. When the button goes down it reads the control under
   the pointer through UI Automation, before the program answers.
2. **One press is one act.** The press joins the event the control reports.
   When none comes, the click is written itself, marked `seen_by: "pointer"`.
   A drag, marked text and a click into a field to fill it in are no act.
3. **A control is named by the words on the screen**: its own name, else the
   label the page declares, else the text in front of it or over it, else the
   text on it. A hint is kept as a hint. A cell carries its column and its
   row. A choice made in the list a field or a cell opened carries what it was
   chosen for.
4. **A picture is taken as a button or a link goes down**: the form as it was
   when Save was clicked, with the screen, the window and the place of the
   click written beside it.
5. **A picture is shown by the part the work was in**, the click marked. The
   analysis decides the part (`picture_places.py`), so the step card, the
   Document and the Word file show the same one. The file is never cut: it
   opens whole, and Word holds it whole.
6. **Each can be turned off** in the capture app's settings file
   (`interactions.read_clicks`, `screenshots.on_click`), the second in Settings
   too. With the first off the recorder reads what it read before.

## Alternatives

- **A mouse hook** (`SetWindowsHookEx`). Refused for the reasons of ADR-0001.
- **Raw mouse input** (`RegisterRawInputDevices`). Not needed: a press lasts
  many times longer than the time between two looks, and Windows says when the
  button went down since it was last asked.
- **A browser extension** for the names in a page. Refused: corporate
  security flags them.
- **Cutting the picture itself.** Refused: what is around the part is lost,
  and another part could not be chosen later.
- **Reading the words from the picture** (OCR). Kept as the last resort it is
  (ADR-0023): the words are in UI Automation nearly always.

## Consequences

- A program that shows nothing to UI Automation (a remote desktop, Citrix)
  still gives nothing but the picture and its place.
- A press that repeats an act already reported can only be told by its time:
  a program that answers later than a few seconds could give one click twice.
- An address typed into the browser and the opening of a program stay
  navigation: neither is a step.
- An older recording has none of this and reads as it did. Its analysis runs
  once more when it is opened (`analysis.json` `format` 8).
- A password's value is never read, whatever names its field.
