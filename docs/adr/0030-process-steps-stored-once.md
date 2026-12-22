# ADR-0030: A step of the process is stored once, with its occurrences

**Status:** Accepted
**Date:** 2026-12-22
**Deciders:** Project owner
**Related:** [ADR-0013](0013-value-free-grouping-and-map-readability.md) (the value-free labels), [ADR-0029](0029-ba-helper-refocus.md) (the refocus; contracts C3 and C4), [WHOLE-APP-DESIGN-2026-12-22.md](../To-Do/WHOLE-APP-DESIGN-2026-12-22.md) (piece 2, approved by the owner), [shared/SCHEMA.md](../../shared/SCHEMA.md) (contract C28).

## Context

A project held one step per time it was done. Four transactions with *Save
the order* held four steps, each with its own name, description, system and
flow. The analyst had to write the text in the right one: the reference
transaction. So the app taught three ideas that are not about the process
(the reference transaction, confirming it, drafts), a text written in another
transaction was printed nowhere or only sometimes, and the same step had
another number in Steps than in the document.

## Decision

1. **`annotations.process_steps` holds each step of the process once**: its
   name, description, system, who does it, condition, links, information,
   exceptions, library activity and whether it is no longer needed.
2. **A step in `steps` or `sub_steps` is one time it was done**, an
   occurrence. `process_step` names its entry. Its time, evidence, pictures,
   state, place and sub-steps stay its own.
3. **An occurrence keeps a copy of the entry's fields.** Every reader of a
   step works as before, and viewer 2.1.1 still opens the project. One rule,
   `settle`, brings the two together at every save and every analysis: a copy
   that differs is an edit, and reaches every occurrence. It exists in Python
   (`normalization/process_model.py`) and JS (`viewer/process-model.js`),
   pinned by `shared/process-steps-golden.json`.
4. **One name is one step.** Renaming a step to another step's name joins the
   two. A text that would be lost becomes a note on the step. *This is a
   different step...* takes one occurrence out again.
5. **There is nothing to confirm and no reference to choose.** A step the
   recorder wrote reads *Not checked* until someone changes it or marks it as
   checked, in any transaction. The first transaction with a step gives the
   order; a `pattern_run` stored earlier still does.
6. **Steps, the Timeline, the step panel and the PDD print one number per
   step**, the document's.

## Bringing projects along

The first analysis of an older project makes its entries (`convert`;
`analysis.json` `format` 7, so the viewer analyzes it when it opens). A
step's text is the reference transaction's, else the first transaction's that
has one. A different text in another transaction becomes a note on that step.
Nothing is dropped. A hand-off opened read only is never analyzed: it reads as
it did.

## Alternatives considered

- **Entries only, no copies.** One place for each fact, but every reader (the
  maps, the PDD, the Technical details, the differences, the smokes) changes
  at once, and an older viewer shows steps without names.
- **Keep the steps as they are and copy a rename to the others at edit time.**
  That is what 2.1.1 did for names. Each field needs its own rule, and a step
  added, split or merged falls out of it.
- **Join by the value-stripped label, or the draft key.** The two halves of a
  split step share a key, and would be joined again. The name is what the
  analyst sees and decides.

## Consequences

- A text is written once, wherever the analyst meets the step.
- Two different things must not have one name. The app says when a rename
  joins two steps, Ctrl+Z undoes it, and *This is a different step...*
  separates one occurrence.
- An edit in viewer 2.1.1 reaches only the occurrence it was made on. The
  next analysis or save here takes it for the step.
- The P1 probe keeps working: `pattern_run.draft_fixes` counts until every
  printed step is checked, and `confirmed_at` is the moment that happened.
