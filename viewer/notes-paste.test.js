"use strict";
// Lane E1, Paste notes... (notes-paste.js): one test per reading rule, the
// line under the box, and the document after the paste. The real dialog,
// its twenty steps and its one Ctrl+Z are in e2e/start-smoke.js.

const test = require("node:test");
const assert = require("node:assert/strict");
const NP = require("./notes-paste.js");
const { DOC_FIELDS } = require("./checklist.js");

const parse = (text) => NP.parseNotes(text, DOC_FIELDS);
const names = (text) => parse(text).steps.map((s) => s.name);

test("an empty line is dropped, and so is a line of marks alone", () => {
  assert.deepEqual(names("Open SAP\n\n   \r\nFind the order\r\n-\n[ ]\n"), ["Open SAP", "Find the order"]);
});

test("a leading list mark is dropped: -, *, a bullet, 1. 1) a) (1), [ ] [x]", () => {
  const lines = ["- Dash", "* Star", "\u2022 Bullet", "\uf0b7 Word bullet", "1. Number dot", "12) Number paren", "a) Letter",
    "(1) Paren number", "[ ] Box", "[x] Ticked", "- [ ] Both", "1.5 kg is weighed"];
  assert.deepEqual(names(lines.join("\n")), ["Dash", "Star", "Bullet", "Word bullet", "Number dot", "Number paren", "Letter",
    "Paren number", "Box", "Ticked", "Both", "1.5 kg is weighed"]);
});

test("a leading Step 3: or Step 3. counter is dropped", () => {
  assert.deepEqual(parse("Step 3: Open SAP\nstep 4. Find the order: by its number\n2. Step 5: Save").steps, [
    { name: "Open SAP", description: "" }, { name: "Find the order", description: "by its number" },
    { name: "Save", description: "" }]);
  assert.deepEqual(names("Step 6:"), ["Step 6"], "a counter alone names the step");
});

test("a step's name is the text before the first colon followed by a space or the line's end; the rest its description", () => {
  assert.deepEqual(parse("Check the credit: in SAP: FD32\nApprove:\nhttps://intranet/x is opened").steps, [
    { name: "Check the credit", description: "in SAP: FD32", system: "SAP" },
    { name: "Approve", description: "" },
    { name: "https://intranet/x is opened", description: "" }]);
});

test("a colon between two digits is not the name's colon", () => {
  assert.deepEqual(parse("Call the customer at 10:30\nAt 9:15: book the slot").steps, [
    { name: "Call the customer at 10:30", description: "" }, { name: "At 9:15", description: "book the slot" }]);
});

test("a line whose name part would be empty is a step named by the whole line", () => {
  assert.deepEqual(parse(": the customer calls").steps, [{ name: ": the customer calls", description: "" }]);
});

test("a line that starts with a document field's name and a colon goes to that field, case blind, with the short forms", () => {
  const r = parse("Trigger: an order email\nRESULT: the order is in SAP\nvolume: 40 a day\nRules: credit over 10k\n" +
    "Contacts: Ana\nImprovement: a bot\nKey contacts: Ben\nTriggered by mail\nNotes: ask about returns");
  assert.deepEqual(r.fields, [
    { key: "trigger", label: "Trigger", text: "an order email" },
    { key: "result", label: "Result", text: "the order is in SAP" },
    { key: "effort", label: "Volume and effort", text: "40 a day" },
    { key: "business_rules", label: "Business rules", text: "credit over 10k" },
    { key: "contacts", label: "Key contacts", text: "Ana\nBen" },
    { key: "improvement", label: "Improvement and automation scope", text: "a bot" },
    { key: "notes", label: "Notes", text: "ask about returns" }]);
  assert.deepEqual(r.steps.map((s) => s.name), ["Triggered by mail"], "a word that only begins with a field's name is a step");
  // Every short form names a field DOC_FIELDS has.
  for (const label of Object.values(NP.SHORT_FORMS)) assert.ok(DOC_FIELDS.some((f) => f.label === label), label);
});

test("a line indented deeper than the step or field above it joins that one's text on a new line", () => {
  const r = parse("Open the order: in VA02\n  - check the price\n\tand the date\nTrigger:\n    a mail from the customer\nSave the order\n  Save");
  assert.deepEqual(r.steps, [
    { name: "Open the order", description: "in VA02\ncheck the price\nand the date" },
    { name: "Save the order", description: "Save" }]);
  assert.deepEqual(r.fields, [{ key: "trigger", label: "Trigger", text: "a mail from the customer" }]);
  assert.deepEqual(names("  Indented first\nSecond"), ["Indented first", "Second"], "a first line indented is a step");
});

test("two lines for one field join on a new line; a field that holds text keeps it, the paste after it", () => {
  const r = parse("Trigger: a mail\nOpen SAP\nTrigger: or a call");
  assert.deepEqual(r.fields, [{ key: "trigger", label: "Trigger", text: "a mail\nor a call" }]);
  const doc = NP.mergeDocument({ trigger: "Written before ", result: "", future_key: 3 }, r.fields, DOC_FIELDS);
  assert.equal(doc.trigger, "Written before\na mail\nor a call");
  assert.equal(doc.result, "");
  assert.equal(doc.future_key, 3, "a key a later contract adds is kept");
  for (const f of DOC_FIELDS) assert.equal(typeof doc[f.key], "string");
  assert.equal(NP.mergeDocument(null, r.fields, DOC_FIELDS).trigger, "a mail\nor a call");
});

test("the line under the box says what the paste will make", () => {
  assert.equal(NP.summary(parse("")), "Nothing to add yet");
  assert.equal(NP.summary(parse("Open SAP")), "1 step");
  assert.equal(NP.summary(parse(Array.from({ length: 12 }, (_, i) => "Step " + (i + 1) + ": do " + i).join("\n"))), "12 steps");
  assert.equal(NP.summary(parse("Trigger: x")), "1 document field: Trigger");
  assert.equal(NP.summary(parse("a\nb\nTrigger: x\nResult: y\nVolume: z\nExceptions: w")),
    "2 steps and 4 document fields: Trigger, Result, Volume and effort, Exceptions");
});

test("twenty lines typed in Notepad are twenty steps", () => {
  const text = Array.from({ length: 20 }, (_, i) => (i % 2 ? "- " : (i + 1) + ". ") + "Do part " + (i + 1) + (i % 3 ? ": detail " + i : "")).join("\r\n");
  const r = parse(text);
  assert.equal(r.steps.length, 20);
  assert.equal(r.steps[0].name, "Do part 1");
  assert.equal(r.steps[1].description, "detail 1");
});

/* ---- C31: the title, the systems and the decisions ------------------------- */

const { buildAnnotationDfg, flowEdges, START, END } = require("./process-map-levels.js");

/* The lines the map draws from the notes, by the steps' numbers: "2>3
   [the amounts differ]"; S and E are the start and the end. */
function lines(text) {
  const { steps } = parse(text);
  const id = (i) => (i === "end" ? "end" : "s" + i);
  const run = steps.map((s, i) => ({ step_id: id(i), case_id: "c", state: "manually_authored", order: i + 1, time_range: null,
    name: s.name, process_label: s.name, only_when: s.only_when, links: (s.links || []).map((l) => Object.assign({}, l, { to: id(l.to) })) }));
  const n = (x) => (x === START ? "S" : x === END ? "E" : String(1 + steps.findIndex((s) => s.name === x)));
  return flowEdges(buildAnnotationDfg([run])).map((e) => n(e.from) + ">" + n(e.to) + (e.label ? " [" + e.label + "]" : "")).sort();
}
const unread = (text) => parse(text).unread.map((u) => u.line);

const INVOICES = "Supplier invoices\nTrigger: an invoice arrives by email\n1. Open the invoice in Outlook\n2. Find the order in SAP\n" +
  "3. Compare the amounts\n4. If the amounts differ, send the invoice back\n5. Book the invoice in SAP\nResult: the invoice is booked";

test("C31: the notes of the design picture give its map: a title, two systems, one decision with an end of its own", () => {
  const p = parse(INVOICES);
  assert.deepEqual(p.fields.map((f) => [f.key, f.text]), [["title", "Supplier invoices"], ["trigger", "an invoice arrives by email"], ["result", "the invoice is booked"]]);
  assert.deepEqual(p.steps.map((s) => [s.name, s.system || ""]), [["Open the invoice", "Outlook"], ["Find the order", "SAP"],
    ["Compare the amounts", ""], ["Send the invoice back", ""], ["Book the invoice", "SAP"]]);
  assert.deepEqual(lines(INVOICES), ["1>2", "2>3", "3>4 [the amounts differ]", "3>5 [otherwise]", "4>E", "5>E", "S>1"]);
  assert.equal(NP.readLine(p), "Read from your notes: the title, the trigger, the result, 2 systems and 1 decision.");
  assert.deepEqual(p.lines, [2, 3, 4, 5, 6]);
  // The side that ends there says how to write that it goes on.
  assert.deepEqual(p.unread.map((u) => u.line), [5]);
  assert.deepEqual(lines("Compare\nIf wrong, send it back and go on\nFile it"), ["1>2 [wrong]", "1>3 [otherwise]", "2>3", "3>E", "S>1"]);
});

test("C31: a condition with one step; the way around it meets the next line", () => {
  assert.deepEqual(lines("Open\nIf new, create the customer\nEnter it"), ["1>2 [new]", "1>3 [otherwise]", "2>3", "3>E", "S>1"]);
  assert.deepEqual(lines("Open\nCreate the customer if they are new\nEnter it"), ["1>2 [they are new]", "1>3 [otherwise]", "2>3", "3>E", "S>1"]);
  assert.deepEqual(names("Check if the customer exists\nAsk the manager if in doubt"), ["Check if the customer exists", "Ask the manager if in doubt"], "a question is no condition");
});

test("C31: either, or: the sides meet at the next line", () => {
  const want = ["1>2 [they match]", "1>3 [otherwise]", "2>4", "3>4", "4>E", "S>1"];
  assert.deepEqual(lines("Compare\nIf they match, approve it\nOtherwise, ask the manager\nFile it"), want);
  assert.deepEqual(lines("Compare\nIf they match, approve it, otherwise ask the manager\nFile it"), want);
  assert.deepEqual(lines("Compare\nIf small, approve it\nOtherwise if large, ask the manager\nElse reject it and stop\nFile it"),
    ["1>2 [small]", "1>3 [large]", "1>4 [otherwise]", "2>5", "3>5", "4>E", "5>E", "S>1"]);
});

test("C31: the lines indented under a condition are the steps of that side", () => {
  assert.deepEqual(lines("Compare\nIf they differ:\n  - Call the supplier\n  - Ask for a credit note\nOtherwise:\n  Approve it\n  Tell the manager\nBook it"),
    ["1>2 [they differ]", "1>4 [otherwise]", "2>3", "3>6", "4>5", "5>6", "6>E", "S>1"]);
  assert.deepEqual(lines("Compare\nIf they differ:\n  Call the supplier\n  Stop\nBook it"), ["1>2 [they differ]", "1>3 [otherwise]", "2>E", "3>E", "S>1"]);
});

test("C31: go back, skip and stop are where the process goes from the step before, no step of their own", () => {
  assert.deepEqual(lines("1. Open the order\n2. Check it\n3. If it is wrong, go back to step 1\n4. Send it"), ["1>2", "2>1 [it is wrong]", "2>3", "3>E", "S>1"]);
  assert.deepEqual(lines("Open the order\nCheck it\nIf it is wrong, go back to open the order\nSend it"), ["1>2", "2>1 [it is wrong]", "2>3", "3>E", "S>1"]);
  assert.deepEqual(lines("1. Open\n2. If known, skip to step 4\n3. Look it up\n4. Enter it"), ["1>2", "1>3 [known]", "2>3", "3>E", "S>1"]);
  assert.deepEqual(lines("Compare\nIf rejected, stop\nFile it"), ["1>2", "1>E [rejected]", "2>E", "S>1"]);
  assert.deepEqual(lines("Open\nCheck\nIf approved, send it\nOtherwise, go back to step 1\nFile it"), ["1>2", "2>1 [otherwise]", "2>3 [approved]", "3>4", "4>E", "S>1"]);
});

test("C31: what cannot be read stays a step, and its line says what to write", () => {
  assert.deepEqual(names("Compare\nIf they differ send it back\nBook it"), ["Compare", "If they differ send it back", "Book it"]);
  assert.deepEqual(unread("Compare\nIf they differ send it back\nBook it"), [1]);
  assert.deepEqual([names("Open\nOtherwise, close it"), unread("Open\nOtherwise, close it")], [["Open", "Otherwise, close it"], [1]]);
  assert.deepEqual([names("Open\nIf wrong, go back to step 9"), unread("Open\nIf wrong, go back to step 9")], [["Open", "If wrong, go back to step 9"], [1]]);
});

test("C31: the title is a first line without a mark, over marked steps or a field line; a title written stays", () => {
  assert.deepEqual(names("How we book:\n- Open\n- Close"), ["Open", "Close"]);
  assert.deepEqual(names("Open\nClose"), ["Open", "Close"], "plain lines are all steps");
  assert.deepEqual(names("Open it\n  the details\n1. Close"), ["Open it", "Close"], "a line with details is a step");
  assert.deepEqual(NP.parseNotes(INVOICES, DOC_FIELDS, { title: "Mine" }).fields.map((f) => f.key), ["trigger", "result"]);
});

test("C31: a system is read after in, never a language, a month or a format", () => {
  const read = (t, systems) => NP.parseNotes(t, DOC_FIELDS, { systems }).steps.map((s) => [s.name, s.system || ""]);
  assert.deepEqual(read("Write it in English\nReport in March\nExport it in PDF\nSay it in a word"),
    [["Write it in English", ""], ["Report in March", ""], ["Export it in PDF", ""], ["Say it in a word", ""]]);
  assert.deepEqual(read("In SAP, open the order\nLog in to SAP\nOpen the case in our ticket system\nEnter it in Order Desk."),
    [["Open the order", "SAP"], ["Log in to SAP", "SAP"], ["Open the case", "Ticket system"], ["Enter it", "Order Desk"]]);
  assert.deepEqual(read("Enter it in order desk", ["Order Desk"]), [["Enter it", "Order Desk"]], "a system of the project, case blind");
  assert.deepEqual(read("Check it in SAP\nCheck it in Salesforce").map((s) => s[0]), ["Check it in SAP", "Check it in Salesforce"], "one name is one step");
});
