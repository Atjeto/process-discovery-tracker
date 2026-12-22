/* The words an action is told in (contract C32): the pipeline's rules, pinned by
   shared/control-words-golden.json, and what the viewer's readers make of them. */

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Words = require("./control-words.js");
const { draftedNarration } = require("./step-facts.js");
const { entered } = require("./step-information.js");
const { isPlaceholderValue } = require("./user-acted.js");
const { actionOf } = require("./sub-process-verbs.js");
const { cases } = require("../shared/control-words-golden.json");

for (const c of cases) {
  test("control words: " + c.why, () => {
    assert.equal(Words.fieldName(c.data), c.field);
    const got = Words.choice(c.data);
    assert.deepEqual(got && [got.field, got.value], c.choice);
    assert.equal(Words.phrase(c.data), c.phrase);
  });
}

const CELL = { kind: "invoked", control_type: "DataItem", name: "Open", column: "Status", row: "SO-48213", process_name: "crm.exe", window_title: "Orders" };
const PICK = { kind: "invoked", control_type: "ListItem", name: "Done", chosen_for: "Status", row: "SO-48213", process_name: "crm.exe", window_title: "Orders" };
const TYPED = { kind: "value_changed", control_type: "DataItem", name: "C2", value: "Done", column: "Status", row: "SO-1", process_name: "crm.exe", window_title: "Orders" };

test("the drafting's narration reads as the pipeline writes it (test_control_words.py)", () => {
  assert.equal(draftedNarration([CELL, PICK, { kind: "invoked", control_type: "Button", name: "Save" }]),
    'Clicked Status (SO-48213). Chose "Done" for Status (SO-48213). Clicked Save.');
  assert.equal(draftedNarration([TYPED]), 'Entered "Done" into Status (SO-1).');
  assert.equal(draftedNarration([{ kind: "invoked", control_type: "Hyperlink", name: "Edit", row: "Contoso Ltd", column: "Actions" }]), "Followed Edit (Contoso Ltd).");
});

test("a choice and a cell are information of the step, by the field's name", () => {
  assert.deepEqual(entered(PICK), { field: "Status", value: "Done" });
  assert.deepEqual(entered(TYPED), { field: "Status", value: "Done" });
  assert.equal(entered(Object.assign({}, CELL, { kind: "selection_changed", selected_value: "SO-48213" })), null, "a row clicked on enters nothing");
});

test("a sub-process' actions are named by the column and the field, not by what they held", () => {
  assert.equal(actionOf(CELL).name, "Click Status");
  assert.ok(actionOf(CELL).key.endsWith("|click:Status"));
  assert.deepEqual([actionOf(PICK).name, actionOf(PICK).description], ["Enter Status", 'Chose "Done" for Status (SO-48213).']);
  assert.equal(actionOf(TYPED).name, "Enter Status");
});

test("a hint read back as the value is no value", () => {
  const ev = { type: "interaction", data: { kind: "value_changed", value_source: "text_pattern", name: "Due date", hint: "MM-DD-YYYY", value: "MM-DD-YYYY" } };
  assert.equal(isPlaceholderValue(ev), true);
  ev.data.value = "02-10-2026";
  assert.equal(isPlaceholderValue(ev), false);
});
