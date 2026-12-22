/*
 * control-words.js: what an action was on, in the words on the screen
 * (contract C32, ADR-0034). A cell's own name is what it holds ("Open"); its
 * column says what it is, its row which record. A choice made in the list a
 * field or a cell opened is that field's value (`chosen_for`). A recording
 * from before the recorder wrote these words has none, and reads as it did.
 *
 * The pipeline's rules (normalization/control_words.py), pinned by
 * shared/control-words-golden.json. Pure.
 */

"use strict";

const _t = (v) => (typeof v === "string" ? v.trim() : "");
const _isChoiceKind = (d) => d.kind === "invoked" || d.kind === "selection_changed";
const _chosen = (d) => _t(d.selected_value) || _t(d.name);

/* { field, value } of a choice in an opened list, else null. */
function choice(d) {
  const field = _t(d.chosen_for), value = _chosen(d);
  return _isChoiceKind(d) && field && value ? { field, value } : null;
}

/* A cell of a grid whose column has a heading. */
function isCell(d) {
  return (d.control_type === "DataItem" || d.control_type === "Custom") && !!_t(d.column);
}

/* The control's name as a field: a cell's column, else its own words, else
   the column it stands in; "" when nothing names it. */
function fieldName(d) {
  return _t(d.meaningful_name) || (isCell(d) ? _t(d.column) : _t(d.name) || _t(d.column));
}

/* " (SO-48213)", the row an action was in; "" without one, or when the
   phrase says it already. */
function inRow(d, ...said) {
  const row = _t(d.row);
  return row && !said.includes(row) ? " (" + row + ")" : "";
}

/* What was done, for a choice in an opened list or a click on a cell; null
   for any other action. */
function phrase(d) {
  const c = choice(d);
  if (c) return 'chose "' + c.value + '" for ' + c.field + inRow(d, c.value);
  if (!_isChoiceKind(d) || !isCell(d) || _t(d.meaningful_name)) return null;
  const name = _chosen(d);
  return name && name === _t(d.row) ? "clicked " + name : "clicked " + _t(d.column) + inRow(d);
}

module.exports = { choice, isCell, fieldName, inRow, phrase };
