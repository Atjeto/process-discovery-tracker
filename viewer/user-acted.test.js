"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { isProgramsOwnChange, isPlaceholderValue, isLeftOutOnLoad } = require("./user-acted.js");

test("an interaction the recorder marked as a program's own change is left out; the rest stays", () => {
  const marked = { type: "interaction", data: { kind: "value_changed", name: "Quantity", value: "1", user_acted: false } };
  assert.strictEqual(isProgramsOwnChange(marked), true);
  assert.strictEqual(isProgramsOwnChange({ type: "interaction", data: { kind: "value_changed", value: "2" } }), false);
  assert.strictEqual(isProgramsOwnChange({ type: "interaction", data: { kind: "invoked", user_acted: true } }), false);
  assert.strictEqual(isProgramsOwnChange({ type: "activity", data: { user_acted: false } }), false);
  assert.strictEqual(isProgramsOwnChange(null), false);
});

test("a field's placeholder read back as its value is left out; a typed or recovered value stays", () => {
  const hint = { type: "interaction", data: { kind: "value_changed", name: "Owner", value: "Owner", value_source: "text_pattern" } };
  assert.strictEqual(isPlaceholderValue(hint), true);
  assert.strictEqual(isLeftOutOnLoad(hint), true);
  // "Owner" typed into the field named Owner: read through the value pattern, the user's.
  assert.strictEqual(isPlaceholderValue({ type: "interaction", data: { kind: "value_changed", name: "Owner", value: "Owner" } }), false);
  // A rich-text field's content, recovered through the text pattern: a value.
  assert.strictEqual(isPlaceholderValue({ type: "interaction", data: { kind: "value_changed", name: "Notes", value: "Call back", value_source: "text_pattern" } }), false);
  assert.strictEqual(isPlaceholderValue({ type: "interaction", data: { kind: "value_changed", name: "", value: "", value_source: "text_pattern" } }), false);
  assert.strictEqual(isPlaceholderValue({ type: "interaction", data: { kind: "selection_changed", name: "Owner", selected_value: "Owner", value_source: "text_pattern" } }), false);
  assert.strictEqual(isPlaceholderValue(null), false);
  assert.strictEqual(isLeftOutOnLoad({ type: "interaction", data: { kind: "value_changed", name: "Quantity", value: "1", user_acted: false } }), true);
  assert.strictEqual(isLeftOutOnLoad({ type: "interaction", data: { kind: "value_changed", name: "Quantity", value: "1" } }), false);
});
