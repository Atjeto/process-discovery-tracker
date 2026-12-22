"use strict";
/*
 * The Document page's HTML from the blocks the PDD's writer gives (contract
 * C30; that the blocks are the Word file's is pinned by
 * normalization/test/test_pdd_page.py), what changes on it when the document
 * does, and the request for it (document-draw.js).
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("./document-page.js");
const { pageText } = require("./document-draw.js");
const { createDraw } = require("./map-draw.js");
const { transcriptView, listHtml } = require("./views/document-beside.js");

const look = { readOnly: false, image: (s) => (s === "gone.png" ? "" : "file:///p/" + s), attachments: () => "<div>files</div>" };
const html = (b) => P.blockHtml(b, look);

test("a document field is a place on the page: its text, or its question when it is empty", () => {
  const empty = html({ t: "field", key: "trigger", text: "" });
  assert.ok(empty.includes('data-doc="trigger"') && empty.includes('placeholder="What starts the process?"') && empty.includes('aria-label="Trigger"'));
  assert.ok(html({ t: "field", key: "scope", text: 'From "A" to <B>' }).includes('>From &quot;A&quot; to &lt;B&gt;</textarea>'), "text, never HTML");
  assert.ok(html({ t: "title", text: "Order to cash" }).includes('data-line="1"'), "the title is one line");
  assert.ok(html({ t: "kv", rows: [["Recorded", "2026-09-27", null], ["Request", "R-1", "request"]] }).includes('data-doc="request"'));
  assert.ok(!html({ t: "kv", rows: [["Recorded", "2026-09-27", null]] }).includes("textarea"), "what the recording says is read, not written");
});

test("a step has its description as a place, and one act that opens it in Process", () => {
  const head = html({ t: "h", level: 3, text: "Step 2: Create the customer", step: "s2" });
  assert.ok(head.includes('data-open-step="s2"') && head.includes(">Open in Process</button>") && head.includes("Opens Create the customer in Process"));
  assert.ok(!head.includes("data-h="), "a step is no entry of the contents");
  assert.ok(html({ t: "desc", text: "", own: false, step: "s2" }).includes('data-desc="s2"'));
});

test("a picture that is not in the folder is said by its words", () => {
  assert.ok(html({ t: "img", src: "a.png", alt: "Order", w: 600, h: 300 }).includes('width="600" height="300"'));
  const part = html({ t: "img", src: "a.png", alt: "Order", w: 600, h: 300, place: { size: [600, 300], crop: [0, 0, 0.5, 1], mark: null } });
  assert.ok(part.startsWith('<div class="doc-shot-part">') && part.includes('alt="Order"'), "C32: the part the Word file prints");
  assert.equal(html({ t: "img", src: "gone.png", alt: "Order" }), '<p class="doc-small">Order</p>');
});

test("every block is one element, so the page and its list stay in step", () => {
  const blocks = [{ t: "title", text: "" }, { t: "h", level: 1, text: "1. Document control" }, { t: "p", runs: [{ text: "A", bold: true }, { text: "b" }] },
    { t: "small", text: "s" }, { t: "table", header: ["A"], rows: [["1"]] }, { t: "map", which: "steps", path: [], alt: "Map" }, { t: "unknown" }, { t: "attachments", rows: [] }];
  for (const b of blocks) {
    const h = html(b), tag = /^<(\w+)/.exec(h)[1];
    assert.ok(h.endsWith("</" + tag + ">"), h);
  }
  assert.equal(P.pageHtml(blocks, look).length, blocks.length + 1, "and the foot, while there are no notes");
});

test("the foot offers what the document leaves out, never in a read-only project", () => {
  const notes = { t: "field", key: "notes", text: "x" }, files = { t: "attachments", rows: [] };
  assert.ok(P.footHtml([], false).includes("Add notes") && P.footHtml([], false).includes("Attach a file..."));
  assert.ok(!P.footHtml([notes], false).includes("Add notes"));
  assert.ok(!P.footHtml([files], false).includes("Attach a file..."));
  assert.equal(P.footHtml([notes, files], false), "");
  assert.equal(P.footHtml([], true), "");
});

test("changes: only the elements that differ give way", () => {
  assert.equal(P.changes(["a", "b"], ["a", "b"]), null);
  assert.deepEqual(P.changes([], ["a"]), { at: 0, remove: 0, add: ["a"] });
  assert.deepEqual(P.changes(["a", "b", "c"], ["a", "x", "y", "c"]), { at: 1, remove: 1, add: ["x", "y"] });
  assert.deepEqual(P.changes(["a", "a", "a"], ["a", "a"]), { at: 2, remove: 1, add: [] });
  // Applied, the change gives the new list, whatever the two are.
  const lists = [[], ["a"], ["b", "a"], ["a", "b", "a"], ["a", "a", "b"], ["c", "a", "b", "c"]];
  for (const x of lists) for (const y of lists) {
    const c = P.changes(x, y), got = x.slice();
    if (c) got.splice(c.at, c.remove, ...c.add);
    assert.deepEqual(got, y);
  }
});

test("when the page cannot be written its fields can still be", () => {
  const blocks = P.placesOnly({ title: "Order to cash", scope: "From A to B" });
  assert.equal(blocks[0].text, "Order to cash");
  assert.equal(blocks.find((b) => b.key === "scope").text, "From A to B");
  assert.ok(blocks.some((b) => b.key === "notes"));
});

test("the page is asked for again when what it says changes, and not for what it never shows", () => {
  const s = { annotations: { steps: [{ step_id: "a" }], document: { title: "T" } }, stats: {}, manifest: {} };
  const before = pageText(s);
  assert.equal(pageText({ ...s, annotations: { ...s.annotations, opened_runs: ["c2"], analyst_notes: [{ id: "n" }] } }), before);
  assert.notEqual(pageText({ ...s, annotations: { ...s.annotations, document: { title: "U" } } }), before);
  assert.notEqual(pageText({ ...s, toBe: true }), before);
});

test("one page is written at a time and the newest request waits; the same project is written once", async () => {
  const runs = [];
  const d = createDraw({ draw: (p) => new Promise((ok) => runs.push([p, ok])), text: (s) => s.text, empty: { page: null } });
  const a = d.request({ sessionFolder: "f", text: "1" }), b = d.request({ sessionFolder: "f", text: "2" }), c = d.request({ sessionFolder: "f", text: "3" });
  assert.equal(runs.length, 1);
  assert.deepEqual(await b, { ok: false, error: "", current: false, page: null }, "overtaken before it began");
  runs[0][1]({ ok: true, page: { blocks: [1] } });
  assert.equal((await a).current, false);
  runs[1][1]({ ok: true, page: { blocks: [3] } });
  assert.deepEqual((await c).page, { blocks: [3] });
  assert.deepEqual((await d.request({ sessionFolder: "f", text: "3" })).page, { blocks: [3] });
  assert.equal(runs.length, 2);
});

/* ---- Beside the place ---- */

const at = (sec) => new Date(Date.UTC(2026, 4, 17, 9, 0, sec)).toISOString();
function talk(over) {
  const step = (id, c, a, b) => ({ step_id: id, case_id: c, state: "confirmed", name: id, time_range: { start: at(a), end: at(b) } });
  return Object.assign({
    stats: { meta: {}, case_stats: [{ case_id: "c1", start_ts: at(10), end_ts: at(30) }] },
    annotations: { steps: [step("a", "c1", 10, 20), step("b", "c1", 20, 30)] }, manifest: {},
    events: [{ type: "activity", timestamp: at(0) }, { type: "activity", timestamp: at(60) }],
    transcript: { version: 1, sync: { offset_ms: 0 }, segments: [{ id: "s1", start: 2, end: 4, speaker: "Ana", text: "We do this for the audit." },
      { id: "s2", start: 12, end: 14, speaker: "Ben", text: "I look the customer up." }, { id: "s3", start: 22, end: 24, speaker: "Ana", text: "Then I save." }] },
  }, over || {});
}

test("beside a field: what was said outside the transactions; beside a step: what was said during it; a search looks through all", (t) => {
  const TM = require("./transcript-model.js");
  // The placing itself is transcript-model.js's, tested there.
  t.mock.method(TM, "forSession", (s) => ({ synced: true, sentences: s.transcript.segments.map((x) => ({ id: x.id, speaker: x.speaker, text: x.text,
    startS: x.start, startMs: Date.parse(at(x.start)), endMs: Date.parse(at(x.end)) })) }));
  const ids = (v) => v.list.map((s) => s.id);
  const field = transcriptView(talk(), { key: "purpose" }, { speaker: "", query: "", during: false });
  assert.deepEqual([field.what, ids(field)], ["Said outside the transactions", ["s1"]]);
  assert.deepEqual(ids(transcriptView(talk(), { key: "purpose" }, { speaker: "", query: "", during: true })), ["s1", "s2", "s3"]);
  const step = transcriptView(talk(), { stepId: "b" }, { speaker: "", query: "", during: false });
  assert.deepEqual([step.what, ids(step)], ["Said during this step", ["s3"]]);
  const found = transcriptView(talk(), { stepId: "a" }, { speaker: "", query: "audit", during: false });
  assert.deepEqual([found.what, ids(found)], ["Everything that was said", ["s1"]]);
  // Nothing said outside: everything, rather than an empty list.
  const inside = talk();
  inside.transcript.segments.shift();
  assert.deepEqual(ids(transcriptView(inside, { key: "purpose" }, { speaker: "", query: "", during: false })), ["s2", "s3"]);
  // The act names the place; a sentence already there says so; the title takes none.
  assert.ok(listHtml(field, { key: "purpose" }, "").includes(">Add to the purpose</button>"));
  assert.ok(listHtml(field, { key: "purpose" }, "We do this for the audit.").includes(" disabled title"));
  assert.ok(!listHtml(field, { key: "title" }, "").includes("<button"));
});

test("the text of every place, by the element it fills", () => {
  assert.deepEqual(P.placeTexts([{ t: "title", text: "Order to cash" }, { t: "kv", rows: [["Status", "Draft"], ["Request", "REQ-1", "request"]] },
    { t: "field", key: "purpose", text: "" }, { t: "desc", step: "a", text: "Look it up." }, { t: "p", runs: [] }]),
  { "doc:title": "Order to cash", "doc:request": "REQ-1", "doc:purpose": "", "desc:a": "Look it up." });
});
