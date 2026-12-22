# ADR-0033: Notes that draw the map

**Status:** Accepted
**Date:** 2026-12-22
**Deciders:** Project owner
**Related:** [ADR-0031](0031-the-process-place.md) (the map drawn at every change), [WHOLE-APP-DESIGN-2026-12-22.md](../To-Do/WHOLE-APP-DESIGN-2026-12-22.md) (section 3.3, piece 5, approved by the owner), contract C31, contract C17 (amended).

## Context

A project often starts from what the analyst wrote down during a call. An
empty project opened on a page that named two buttons. *Paste notes...* made
one step per line and read nothing else: "If the amounts differ, send the
invoice back" became a step with that name, every step stood in one straight
line, and the analyst then set each system and each decision by hand. What
the app had understood was seen only after the steps were made.

The flow rule could not say the usual thing either. A step under a condition
always joined the next step again, so "send the invoice back" went on to
"book the invoice"; two steps under one condition were two decisions.

## Decision

1. **An empty project opens on Process, with the box for the notes ready.** A
   video or the first step typed by hand are offered under it. The page is
   there while the project has no step. *Paste notes...* opens the same box
   and map in a dialog in a project that has steps.
2. **The map draws while the notes are written**, by the map's own writer
   (ADR-0031), from steps that are not in the project yet. *Use these N
   steps* puts them there, one edit that one Ctrl+Z takes back.
3. **The notes are read by written rules** (`viewer/notes-paste.js`), no
   model: a system named at the end of a line, the title in the first line,
   "If ..., ..." with its "otherwise", an indented block under a condition,
   "go back to step 2", "and stop". Where a rule had to choose, the line is
   named under the box with the words that change it.
4. **The flow rule says what a decision means** (C17, amended):
   - a link may hold always, without a condition: the process goes there in
     place of the next step;
   - steps one after the other under one condition are one side of one
     decision, and the way around goes past all of them.
5. **The map draws one decision after another as such.** Where the ways of one
   decision meet before the next, they join in one gateway and the next
   decision leaves a second one. A side that ends has an end of its own.

## Alternatives considered

- **A language model that reads the notes.** Better on free prose. No AI ships
  in the product, the work laptop may reach none, and a reading that cannot be
  explained cannot be corrected by changing a word.
- **A notation to learn** (arrows, brackets, as in the text formats for
  diagrams). Exact, and nobody takes notes in it.
- **A preview in words** ("5 steps, 1 decision"), as the dialog had. It says
  how many were read, never which was read wrongly.
- **A step under a condition that always joins the next one, and the end drawn
  by hand.** The most common decision in an office process would stay wrong
  until the analyst found it.

## Consequences

- A line that sends the work back or rejects it ends its side. That is a
  reading, so it is said under the box, with the words that undo it ("and go
  on").
- The reading is English only, as the app is.
- A project with conditions on several steps in a row gets a different, shorter
  map than before. Its steps are unchanged.
- The PDD says both sides of a decision: "Only when ..." and "Not when ...".
