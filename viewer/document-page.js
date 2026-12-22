"use strict";

/*
 * document-page.js: the Document page's HTML and its list of contents, from
 * the blocks the PDD's writer made (contract C30, normalization/pdd_page.py).
 * Each block is one element, so the page changes only where the document did
 * (changes): the place being typed in stays as it is.
 *
 * A place is a text field on the page: [data-doc="<field>"] a document field,
 * [data-desc="<step_id>"] a step's description. Empty, it shows its question.
 *
 * Pure: no DOM, no State. What a project adds (the attachments' rows, a
 * picture's address) is passed in.
 */

const { escapeHtml, escapeAttr } = require("./dom.js");
const { DOC_FIELDS } = require("./checklist.js");
const { partHtml } = require("./picture-part.js");
const { DESC_HINT } = require("./step-editor.js");

// The box a part of a screenshot prints in: 6 by 4.2 inches (pdd_export _PART_W, _PART_H).
const PRINTED = 6 / 4.2;

const FIELD = new Map(DOC_FIELDS.map((f) => [f.key, f]));

/* A document field's place. `line`: one line of text (Enter leaves it). */
function _place(key, text, cls) {
  const f = FIELD.get(key) || { label: key, ask: "" };
  return '<textarea class="doc-place' + (cls ? " " + cls : "") + '" rows="1" data-doc="' + escapeAttr(key) + '"' +
    (f.line ? ' data-line="1"' : "") + (f.optional ? ' data-optional="1"' : "") +
    ' aria-label="' + escapeAttr(f.label) + '" placeholder="' + escapeAttr(f.ask) + '">' + escapeHtml(text || "") + "</textarea>";
}

function _runs(runs) {
  return (runs || []).map((r) => {
    let t = escapeHtml(r.text);
    if (r.italic) t = "<em>" + t + "</em>";
    return r.bold ? "<strong>" + t + "</strong>" : t;
  }).join("");
}

function _table(rows, head) {
  const row = (cells, tag) => "<tr>" + cells.map((c) => "<" + tag + ">" + escapeHtml(c) + "</" + tag + ">").join("") + "</tr>";
  return '<table class="doc-table"><thead>' + row(head, "th") + "</thead><tbody>" + rows.map((r) => row(r, "td")).join("") + "</tbody></table>";
}

/* One block as one element. `look`: { image(src): an address or "",
   attachments(): the attachments' rows (HTML), readOnly }. */
function blockHtml(b, look) {
  switch (b.t) {
    case "title": return '<div class="doc-title">' + _place("title", b.text) + "</div>";
    case "h": {
      const tag = "h" + (b.level + 1);
      const text = escapeHtml(b.text);
      if (b.level === 3 && b.step) {
        return '<div class="doc-step-head" data-step-head="' + escapeAttr(b.step) + '"><' + tag + ">" + text + "</" + tag + ">" +
          '<button type="button" class="link-btn" data-open-step="' + escapeAttr(b.step) + '" title="' +
          escapeAttr("Opens " + text.replace(/^Step [\d.]+: /, "").slice(0, 50) + " in Process") + '">Open in Process</button></div>';
      }
      return "<" + tag + (b.level < 3 ? ' data-h="1" tabindex="-1"' : "") + ">" + text + "</" + tag + ">";
    }
    case "p": return '<p class="doc-p' + (b.style === "Subtitle" ? " doc-subtitle" : b.style === "List Bullet" ? " doc-bullet" : "") + '">' + _runs(b.runs) + "</p>";
    case "small": return '<p class="doc-small">' + escapeHtml(b.text) + "</p>";
    case "field": return '<div class="doc-field">' + _place(b.key, b.text) + "</div>";
    case "desc": return '<div class="doc-field"><textarea class="doc-place" rows="1" data-desc="' + escapeAttr(b.step || "") +
      '" aria-label="What the person does" placeholder="' + escapeAttr(DESC_HINT) + '">' + escapeHtml(b.text) + "</textarea></div>";
    case "kv": return '<table class="doc-table doc-kv"><tbody>' + b.rows.map(([k, v, key]) => '<tr><th scope="row">' + escapeHtml(k) + "</th><td>" +
      (key ? _place(key, v) : escapeHtml(v)) + "</td></tr>").join("") + "</tbody></table>";
    case "table": return _table(b.rows, b.header);
    case "map": return '<button type="button" class="doc-map" data-map="' + escapeAttr(b.which + "|" + (b.path || []).join("|")) +
      '" title="Open in Process"><img alt="' + escapeAttr(b.alt) + '"></button>';
    case "img": {
      const src = look.image(b.src);
      // The part of it the Word file shows, as large as it prints there.
      const part = src ? partHtml(b.place, src, b.alt, PRINTED) : "";
      if (part) return '<div class="doc-shot-part">' + part + "</div>";
      return src ? '<img class="doc-shot" loading="lazy" alt="' + escapeAttr(b.alt) + '" src="' + escapeAttr(src) + '"' +
        (b.w && b.h ? ' width="' + b.w + '" height="' + b.h + '"' : "") + ">" : '<p class="doc-small">' + escapeHtml(b.alt) + "</p>";
    }
    case "attachments": return look.attachments();
    default: return '<p class="doc-p"></p>';
  }
}

/* What the document leaves out while it is empty, offered at its foot. */
function footHtml(blocks, readOnly) {
  if (readOnly) return "";
  const notes = blocks.some((b) => b.t === "field" && b.key === "notes"), files = blocks.some((b) => b.t === "attachments");
  if (notes && files) return "";
  return '<div class="doc-foot">' +
    (notes ? "" : '<button type="button" class="link-btn" id="btn-doc-notes" title="Adds a Notes section at the end of the document.">Add notes</button>') +
    (files ? "" : '<button type="button" class="link-btn" id="btn-ov-attach" title="Attach a file to this project; the document lists it.">Attach a file...</button>') +
    "</div>";
}

function pageHtml(blocks, look) {
  return blocks.map((b) => blockHtml(b, look)).concat(footHtml(blocks, look.readOnly) || []);
}

/* What changed between two lists of elements: the elements from `at`,
   `remove` of them, give way to `add`. Null when nothing did. */
function changes(before, after) {
  let a = 0;
  while (a < before.length && a < after.length && before[a] === after[a]) a++;
  let z = 0;
  while (z < before.length - a && z < after.length - a && before[before.length - 1 - z] === after[after.length - 1 - z]) z++;
  const remove = before.length - a - z, add = after.slice(a, after.length - z);
  return remove || add.length ? { at: a, remove, add } : null;
}

/* The text of each place the blocks hold: { "doc:<field>" or
   "desc:<step_id>": text }. */
function placeTexts(blocks) {
  const out = {};
  for (const b of blocks) {
    if (b.t === "title") out["doc:title"] = b.text || "";
    else if (b.t === "field") out["doc:" + b.key] = b.text || "";
    else if (b.t === "desc") out["desc:" + (b.step || "")] = b.text || "";
    else if (b.t === "kv") for (const [, v, key] of b.rows) if (key) out["doc:" + key] = v || "";
  }
  return out;
}

/* The page when its writer could not run: the places alone, so the analyst
   can still write. */
function placesOnly(doc) {
  const value = (k) => (doc && typeof doc[k] === "string" ? doc[k] : "");
  return [{ t: "title", text: value("title") }].concat(DOC_FIELDS.filter((f) => f.key !== "title")
    .flatMap((f) => [{ t: "h", level: 2, text: f.label }, { t: "field", key: f.key, text: value(f.key) }]));
}

/* The list of contents: an entry per numbered heading, `n` the heading's
   place among the page's [data-h], `key` the field written right under it,
   `steps` the ids of the steps described in it,
   `state` "empty" or "answered" (an SME's answer waits there). `status`:
   { missing(key): the field is still to write, waiting: Set of keys }. */
function contents(blocks, status) {
  const out = [];
  let n = -1, last = null;
  if (status.missing("title")) out.push({ level: 1, text: "Title", key: "title", n: null, steps: [], state: "empty" });
  for (const b of blocks) {
    if (b.t === "h" && b.level < 3) { last = { level: b.level, text: b.text.replace(/^(\d+)\. /, "$1 "), n: ++n, key: null, steps: [], state: "" }; out.push(last); }
    else if (b.t === "h" && b.step && last) last.steps.push(b.step);
    else if (b.t === "field" && last && !last.key) {
      last.key = b.key;
      last.state = status.waiting.has(b.key) ? "answered" : status.missing(b.key) ? "empty" : "";
    }
  }
  return out;
}

/* What is still to do on the steps, the map and the transactions, each on
   the contents entry it belongs to: { steps: [...], map: [...], runs: [...] },
   an item { key, text, title }, and for the steps their `ids`. `entries`: readiness.js missing;
   `state`: pathState. A picture and a system are asked for once everything
   else is done, or a version went out: before that they are noise. */
const TODO = {
  drafts: ["step to check", "steps to check"], names: ["step to name", "steps to name"],
  descriptions: ["step to describe", "steps to describe"], conditions: ["decision without a condition", "decisions without a condition"],
  pictures: ["step without a picture", "steps without a picture"], systems: ["step without a system", "steps without a system"],
};
const TODO_TITLE = {
  drafts: "Opens the first one in Process.", names: "Opens the first one in Process.",
  descriptions: "Puts the cursor in the first one's place on the page.", conditions: "Opens the first one in Process.",
  pictures: "Opens the first one in Process.", systems: "Opens the first one in Process.",
};
function todos(entries, state) {
  const late = state.ready || !!state.handedOff;
  const out = { steps: [], map: [], runs: [] };
  for (const e of entries || []) {
    if (TODO[e.key] && (late || !["pictures", "systems"].includes(e.key))) {
      out.steps.push({ key: e.key, ids: e.stepIds, title: TODO_TITLE[e.key] });
    } else if (e.key === "asis") out.map.push({ key: "asis", text: "An older map is printed", title: "Opens Process: the line over the map prints the process map instead." });
  }
  if (state.done && state.done.review === false && state.differing) {
    const left = state.unreviewed;
    out.runs.push({ key: "review", text: left + (left === 1 ? " transaction to review" : " transactions to review"),
      title: "Opens the next one in Process, with what it did differently." });
  }
  return out;
}

const STATE_WORDS = { empty: "empty", answered: "SME answered" };

/* The steps' items for one chapter: the ones it describes, in its order; a
   step the page does not hold yet counts in 3.2. */
function _stepItems(todo, entry, list) {
  const all = new Set(list.flatMap((c) => c.steps)), main = /^3\.2 /.test(entry.text);
  return todo.steps.map((t) => ({ t, ids: entry.steps.filter((id) => t.ids.includes(id)).concat(main ? t.ids.filter((id) => !all.has(id)) : []) }))
    .filter((x) => x.ids.length)
    .map(({ t, ids }) => ({ key: t.key, title: t.title, stepId: ids[0], text: ids.length + " " + TODO[t.key][ids.length === 1 ? 0 : 1] }));
}

function contentsHtml(list, todo, readOnly) {
  const items = (l) => (readOnly ? [] : l).map((t) => '<li class="doc-todo"><button type="button" class="link-btn" data-todo="' + escapeAttr(t.key) + '"' +
    (t.stepId ? ' data-step="' + escapeAttr(t.stepId) + '"' : "") + ' title="' + escapeAttr(t.title) + '">' + escapeHtml(t.text) + "</button></li>").join("");
  return list.map((c) => '<li class="doc-c' + c.level + '"><button type="button" class="doc-go"' + (c.n == null ? "" : ' data-n="' + c.n + '"') +
    (c.key ? ' data-key="' + escapeAttr(c.key) + '"' : "") + ">" + escapeHtml(c.text) +
    (c.state ? ' <span class="doc-state" data-state="' + c.state + '">' + STATE_WORDS[c.state] + "</span>" : "") + "</button></li>" +
    (/^3\.1 /.test(c.text) ? items(todo.map) : /^3\.\d/.test(c.text) ? items(_stepItems(todo, c, list)) : /^4\.1 Diff/.test(c.text) ? items(todo.runs) : "")).join("");
}

module.exports = { blockHtml, pageHtml, footHtml, changes, placeTexts, placesOnly, contents, contentsHtml, todos };
