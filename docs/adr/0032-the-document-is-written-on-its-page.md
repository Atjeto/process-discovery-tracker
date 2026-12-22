# ADR-0032: The document is written on its page

**Status:** Accepted
**Date:** 2026-12-22
**Deciders:** Project owner
**Related:** [ADR-0031](0031-the-process-place.md) (the map drawn at every change), [ADR-0030](0030-process-steps-stored-once.md) (a step stored once), [WHOLE-APP-DESIGN-2026-12-22.md](../To-Do/WHOLE-APP-DESIGN-2026-12-22.md) (section 3.2, piece 4, approved by the owner), contract C30.

## Context

The PDD is what the work is for, and the app never showed it. Its fields were
a form in a closed panel of the Overview, away from the sections they fill,
and what the export added around them was seen first in Word. A checklist named
the acts, and a second list under it named what a reader would miss, neither
saying where in the document the gap was. What the SME answered and what was
said in the call stood in lists of their own, each with a menu to choose a
field from.

## Decision

1. **The Overview becomes the Document**: the PDD as it will print, every
   section in the order of the Word file. The analyst writes in it. A document
   field and a step's description are text fields where they print; an empty
   one asks its question there.
2. **One writer.** The page is made by the PDD's own section writers
   (`normalization/pdd_export.py`), which write into a stand-in for the Word
   document (`normalization/pdd_page.py`). What the page says and what the file
   says cannot differ. It is written again at every change, without an
   analysis, and nothing is written to the folder.
3. **The list of contents is the checklist.** A section that is empty says so
   on its line; the steps to check, name or describe stand under the chapter
   that prints them, a decision without a condition too, and the transactions
   to review under 4.1. Over it is the next act with its one button. The top
   bar's *Next* does that act instead of leading to the button.
4. **Beside the place being written** is what belongs to it: the SME's answer
   to that question, and what was said (during the step, for a step's
   description). One click puts it there. The column is there only in a
   project that has either.
5. **The page is not Word.** It has the same content in the same order. It
   shows no page breaks, and says nothing about them. Word stays the format
   that travels.

## Alternatives considered

- **Write the page in JavaScript from the project's data.** No start of
  Python, but a second writer of the same document, which would drift from it
  with the first change to either.
- **Show the Word file itself** (a converter to HTML or PDF). The exact look,
  and nothing to write in; it needs a library or Word on a machine where
  neither may be installed.
- **A rich text editor.** The PDD's sections are made from the steps, so most
  of the text is not the analyst's to change on the page, and formatting would
  have to be kept through each export.
- **Keep the form, with a preview beside it.** Two places for one text, and
  the reader finds the gap in one and closes it in the other.

## Consequences

- The Overview, its form, the ticked list of acts and *A reader of the next
  version will miss* are gone. The level's key stays `overview`, so the code
  that opens it did not change.
- The three places now read Timeline, Process, Document: what was seen, what
  is done, what the reader gets.
- A section added to the PDD shows on the page by itself. One with a field in
  it needs its key in `checklist.js` `DOC_FIELDS`.
- Each change starts a short Python run, one at a time, the newest waiting.
  The place being typed in keeps its text and its cursor while the page is
  drawn again.
- If the writer fails, the page says why and shows the fields alone, so
  nothing the analyst has to say waits for the repair.
