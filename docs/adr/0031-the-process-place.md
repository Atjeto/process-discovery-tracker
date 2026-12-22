# ADR-0031: The map is the steps: one Process page, drawn at once

**Status:** Accepted
**Date:** 2026-12-22
**Deciders:** Project owner
**Related:** [ADR-0019](0019-reference-maps.md) (the edited copies, narrowed here), [ADR-0013](0013-value-free-grouping-and-map-readability.md) (one box per step), [ADR-0030](0030-process-steps-stored-once.md) (a step stored once), [WHOLE-APP-DESIGN-2026-12-22.md](../To-Do/WHOLE-APP-DESIGN-2026-12-22.md) (piece 3, approved by the owner), [shared/SCHEMA.md](../../shared/SCHEMA.md), contract C29.

## Context

The steps stood in three places: the Timeline's pane, the Steps page and the
Map. They were edited in three: the pane, the Steps editor and the panel
beside the Map. The Map had two pictures (the one the PDD prints and how the
transactions ran), drawn by two libraries from two layouts. *Edit as the As-Is
map* made a copy the steps knew nothing of: it went stale and was made again.
A change to a step reached the map only after an analysis.

## Decision

1. **One page, Process, takes the place of Steps and Map.** The map is on top
   and the selected step under it. A box is a step: a click selects it, a
   double-click renames it, a right-click opens its menu. *Show as a list*
   shows the same steps as rows.
2. **The map is drawn from the steps as they are, at every change**, without
   an analysis (`normalization/draw_map.py`, asked by `viewer/map-draw.js`).
   The writer is the one that writes `process_map_step.bpmn`, so the map on
   screen, the PDD's and the exported one hold the same elements.
3. **On screen the map is one row** (`normalization/screen_map.py`): the usual
   way straight, what happens only sometimes above it, an early end just under
   it, a loop back under everything. The system stands above a box and who does
   it below. The file for the PDD and the exports keeps the rows made for a
   page.
4. **Transactions are chips over the map**, only with two or more.
   *The process* shows every step once. A transaction's chip lights its way
   through the map and says what it did differently. How the transactions ran
   is no second map.
5. **An act reaches what is on screen.** With *The process* shown, hide,
   delete, merge, split, move, add, paste and group reach every transaction.
   With one transaction shown they reach that one. On the Timeline a step is
   one moment, and so is the act.
6. **Where a step was seen is beside its card**: the video at its moment, its
   screenshots, one chip for every time it was done, and what was said. The
   step panel is gone.
7. **The As-Is map is the steps.** No As-Is copy is made any more. One from an
   earlier version keeps its place in the PDD until the analyst clicks *Print
   the process map instead*; it opens read only. The To-Be map stays an
   editable copy (*Draw the To-Be map*).

## Alternatives considered

- **Draw the map in the viewer, in JavaScript.** No start of Python, but a
  second writer of the same map, which would drift from the PDD's.
- **bpmn-js's modeler for the process map.** Every change drawn on the map
  would have to be read back into steps, and most (moving a box, a free line)
  mean nothing for them.
- **ELK or bpmn-auto-layout.** Neither keeps the usual way on one line with
  the exceptions above it, which is how the team draws its maps.
- **Keep the two pictures, switched by a tab.** The analyst compares two
  drawings of one process and learns which one the PDD prints.

## Consequences

- cytoscape, dagre and cytoscape-dagre leave the viewer, with the dragged
  layouts and *Reset layout*: a map drawn from the steps has no place to keep
  a box by hand.
- Frequencies and times on the map's lines are gone. A step says in how many
  transactions it was done, and each transaction what it did differently.
- A way that no transaction took is dashed only where something was recorded.
- `process_map_screen.bpmn` is no longer written, and an old one is taken out
  of the folder by the next analysis.
- Each change starts a short Python run. One runs at a time and only the
  newest waits, so typing never queues drawings; the map shown stays until the
  next one is ready.
- A hand-off opened read only draws its map too: nothing is written.
