/*
 * notes-paste.js: a process manager's notes, read into steps (lane E1; the
 * decisions, the systems and the title: contract C31). The notes may come
 * from Notepad, Teams or paper: a line is a step, a line that starts with a
 * document field's name goes to that field. Pure: no DOM, no State;
 * unit-tested (notes-paste.test.js). views/notes-box.js shows what was read
 * as a map while the notes are written; views/steps-view.js makes the steps
 * and the field texts as one undoable edit.
 *
 * The rules, one per line of the notes:
 *  - an empty line is dropped;
 *  - a leading list mark is dropped ("-", "*", a bullet, "1." "1)" "a)"
 *    "(1)", "[ ]" "[x]"), and a leading "Step 3:" or "Step 3." counter;
 *  - a line is a step: its name is the text before the first colon that is
 *    followed by a space or ends the line (a colon between two digits, as in
 *    "10:30", is not that colon), its description the text after it; a line
 *    whose name would be empty is a step named by the whole line;
 *  - a line that starts with a document field's name and a colon goes to
 *    that field (the labels of checklist.js DOC_FIELDS, case blind, and
 *    a few short forms: "Volume:", "Rules:");
 *  - a line indented deeper than the step or field line above it joins that
 *    one's text on a new line (details under a step);
 *  - two lines for one field join the same way, and a field that already
 *    holds text keeps it, the pasted text after it on a new line
 *    (mergeDocument); a title already written stays;
 *  - a first line without a list mark is the title when every step after it
 *    has one, or a field line follows it;
 *  - "in SAP" at the end of a step, or "In SAP, " before it, is its system
 *    (_system);
 *  - "If the amounts differ, send it back" is a step under a condition;
 *    "If ..., go back to step 2" and "If ..., stop" are where the process
 *    goes from the step before; "..., and stop" ends that side; "Otherwise,
 *    ..." is the other side, and the sides meet again at the next line; a
 *    side that sends the work back or rejects it ends there; the
 *    lines indented under "If ...:" are the steps of that side.
 */

"use strict";

/* Short forms of the document fields, each naming a field by its label (the
   labels and the keys stay DOC_FIELDS's). */
const SHORT_FORMS = {
  "Contacts": "Key contacts",
  "Rules": "Business rules",
  "Volume": "Volume and effort",
  "Effort": "Volume and effort",
  "Improvement": "Improvement and automation scope",
  "Automation": "Improvement and automation scope",
};

/* The leading list marks: a bullet ("-", "*", "+", and the bullet
   characters a word processor or Teams pastes, the private one of a Word
   list among them), a number or letter counter, a check box. */
const MARKS = [
  /^[-*+\u2022\u25e6\u25aa\u25ab\u25cf\u25cb\u2023\u2043\u00b7\uf0b7\uf0a7]\s+/,
  /^\(?\d{1,3}[.)]\s+/,
  /^\(\d{1,3}\)\s+/,
  /^\(?[a-zA-Z][)]\s+/,
  /^\([a-zA-Z]\)\s+/,
  /^\[[ xX]?\]\s*/,
];
const COUNTER = /^step\s+\d{1,4}\s*[:.]\s*/i;

/* A line's indentation, a tab counting four spaces. */
function indentOf(line) {
  let n = 0;
  for (const ch of line) {
    if (ch === " " || ch === "\u00a0") n += 1;
    else if (ch === "\t") n += 4;
    else break;
  }
  return n;
}

/* The line without its list marks and its step counter, trimmed. */
function stripMarks(text) {
  let s = String(text || "").trim();
  for (let again = true; again;) {
    again = false;
    for (const re of MARKS) {
      const m = re.exec(s);
      if (m && m[0].length < s.length) { s = s.slice(m[0].length).trim(); again = true; }
    }
  }
  const c = COUNTER.exec(s);
  if (c) {
    const rest = s.slice(c[0].length).trim();
    s = rest || s.replace(/\s*[:.]\s*$/, "");
  }
  return s;
}

/* Where a line's name ends: the first colon followed by a space or the end
   of the line, never one between two digits. -1 when there is none. */
function nameColon(s) {
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== ":") continue;
    const before = s[i - 1], after = s[i + 1];
    if (/\d/.test(before || "") && /\d/.test(after || "")) continue;
    if (after === undefined || /\s/.test(after)) return i;
  }
  return -1;
}

/* The field a line opens, or null: { field, text } when the line starts
   with a field's label or short form and a colon. `fields`: DOC_FIELDS
   ({ key, label }). */
function _fieldLine(s, names) {
  const low = s.toLowerCase();
  for (const n of names) {
    if (!low.startsWith(n.name)) continue;
    const m = /^\s*:(\s|$)/.exec(s.slice(n.name.length));
    if (m) return { field: n.field, text: s.slice(n.name.length + m[0].length).trim() };
  }
  return null;
}

/* The names a field line may start with, longest first: [{ name (lower
   case), field }]. */
function fieldNames(fields) {
  const out = [];
  for (const f of fields || []) {
    if (f && f.key && f.label) out.push({ name: String(f.label).toLowerCase(), field: f });
  }
  for (const [short, label] of Object.entries(SHORT_FORMS)) {
    const f = (fields || []).find((x) => x && x.label === label);
    if (f) out.push({ name: short.toLowerCase(), field: f });
  }
  return out.sort((a, b) => b.name.length - a.name.length);
}

/* ---- Systems ---------------------------------------------------------------- */

/* System names that are plain words too: read as systems only with a capital. */
const PLAIN_WORDS = new Set(["word", "teams", "paint", "calculator", "notepad", "firefox"]);
/* What follows "in" with a capital and is no system. */
const NOT_SYSTEMS = new RegExp("^(?:" + [
  "english|german|french|spanish|italian|dutch|polish|czech|slovak|hungarian|romanian|serbian|croatian|portuguese|swedish|danish|finnish|norwegian|turkish|greek|russian|ukrainian|chinese|japanese|korean|arabic|latin",
  "january|february|march|april|may|june|july|august|september|october|november|december",
  "monday|tuesday|wednesday|thursday|friday|saturday|sunday|europe|germany|austria|switzerland|france|italy|spain|poland|serbia|uk|us|usa|eu",
  "eur|usd|gbp|chf|rsd|pln|czk|pdf|csv|xml|json|docx?|xlsx?|bpmn|hr|it|q[1-4]|[a-z]?\\d+",
  "step|section|appendix|annex|column|row|cell|field|part|phase|room|building|office",
].join("|") + ")\\b", "i");
const PROPER = "\\p{Lu}[\\p{L}\\p{N}._&'/-]*(?:\\s+(?:\\p{Lu}|\\p{N})[\\p{L}\\p{N}._&'/-]*){0,2}";
const NAMED = "(?:the |our |an? )?((?:[\\p{L}\\p{N}&'-]+ ){1,2}(?:system|portal|app|application|tool|database|tracker))";
const IN_PROPER = new RegExp("^(.+)\\s+in\\s+(?:the\\s+)?(" + PROPER + ")$", "u");
const IN_NAMED = new RegExp("^(.+)\\s+in\\s+" + NAMED + "$", "iu");
const LEAD_PROPER = new RegExp("^In\\s+(?:the\\s+)?(" + PROPER + ")\\s*,\\s*(.+)$", "u");
const LEAD_NAMED = new RegExp("^In\\s+" + NAMED + "\\s*,\\s*(.+)$", "iu");

const _rx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
const _cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const _low = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
/* A line's own full stop is not part of its name ("etc." and "..." are). */
const _noStop = (s) => (/(?:\betc|\.)\.$/i.test(s) ? s : s.replace(/\s*\.$/, ""));

/* The systems the notes may name: `own` (the project's and its library's),
   then the ones the app knows, the longest name first. */
function _knownSystems(own) {
  const SystemNames = require("./system-names.js");
  const out = new Map();
  for (const n of [...(own || []), ...SystemNames.knownSystems(), ...SystemNames.siteSystems()]) {
    const k = _low(n);
    if (k && k !== "microsoft sign-in" && !out.has(k)) out.set(k, String(n).trim());
  }
  return [...out.values()].sort((a, b) => b.length - a.length);
}

/* The system a step's words name: { name, system }, `name` the words without
   it where it stands at their start or end ("Book the invoice in SAP"), whole
   where it stands inside them ("Log in to SAP and open the order"). */
function _system(text, known) {
  const kept = (rest, system) => (/\b(?:log|sign|logged|signed|type|fill)$/i.test(rest) ? { name: text, system } : { name: rest, system });
  for (const sys of known) {
    const flags = PLAIN_WORDS.has(_low(sys)) ? "" : "i";
    const lead = new RegExp("^[Ii]n\\s+(?:the\\s+)?" + _rx(sys) + "\\s*,\\s*(.+)$", flags).exec(text);
    if (lead) return { name: _cap(lead[1]), system: sys };
    const tail = new RegExp("^(.+)\\s+in\\s+(?:the\\s+)?" + _rx(sys) + "$", flags).exec(text);
    if (tail) return kept(tail[1], sys);
    if (new RegExp("\\bin(?:to|\\s+to)?\\s+(?:the\\s+)?" + _rx(sys) + "(?![\\p{L}\\p{N}])", flags + "u").test(text)) return { name: text, system: sys };
  }
  for (const re of [LEAD_NAMED, LEAD_PROPER]) {
    const m = re.exec(text);
    if (m && !NOT_SYSTEMS.test(m[1])) return { name: _cap(m[2]), system: _cap(m[1]) };
  }
  for (const re of [IN_NAMED, IN_PROPER]) {
    const m = re.exec(text);
    if (m && !NOT_SYSTEMS.test(m[2])) return kept(m[1], _cap(m[2]));
  }
  return { name: text, system: "" };
}

/* ---- Decisions -------------------------------------------------------------- */

const IF = /^(?:if|in case(?: that| of)?)\s+(.+)$/i;
const ELSE = /^(?:otherwise|or else|else|if not?(?=\s*[,:]))\b\s*[,:]?\s*(.*)$/i;
const STOP = "(?:stop|end|end here|stop here|(?:end|stop) the process|the process (?:ends|stops|is (?:over|finished|done))(?: here)?)";
const ONLY_STOP = new RegExp("^" + STOP + "$", "i");
const AND_STOP = new RegExp("^(.+?)(?:\\s*[,;.]\\s*(?:and\\s+|then\\s+|and then\\s+)?|\\s+and\\s+(?:then\\s+)?|\\s+then\\s+)" + STOP + "$", "i");
/* What is done last on its side unless the notes say it goes on: the work
   leaves the process there. */
const LEAVES = /^(?:(?:send|give|hand|pass)\b.+\bback\b|(?:send|give|hand) back\b|return (?:it|them|the|this)\b|reject\b|refuse\b|decline\b|cancel\b)/i;
const AND_ON = /^(.+?)(?:\s*[,;.]\s*(?:and\s+|then\s+|and then\s+)?|\s+and\s+(?:then\s+)?|\s+then\s+)(?:go on|carry on|continue|proceed)$/i;
const GO = "(?:go(?:es)?(?:\\s+back|\\s+on)?|return|jump(?:\\s+back)?|skip(?:\\s+ahead)?|continue|proceed|start again|repeat)(?:\\s+(?:to|with|at|from))?";
const GO_STEP = new RegExp("^" + GO + "\\s+(?:the\\s+)?(?:step|number|no\\.?)\\s*(\\d{1,3})$", "i");
const GO_NAME = new RegExp("^" + GO + "\\s+(.+)$", "i");
const GO_START = /^(?:start (?:again|over)|(?:go )?back to the (?:start|beginning)|(?:go back|return) to the (?:start|beginning))$/i;
const AND_GO = new RegExp("^(.+?)(?:\\s*[,;.]\\s*(?:and\\s+|then\\s+|and then\\s+)?|\\s+and\\s+(?:then\\s+)?|\\s+then\\s+)(" + GO + "\\s+(?:the\\s+)?(?:step|number|no\\.?)\\s*\\d{1,3})$", "i");
const LATER_ELSE = /^(.+?)\s*[,;.]\s*((?:otherwise|or else|else)\b.*)$/i;
/* "Check if the customer exists" asks; it is no condition. */
const ASKS = /^(?:check|see|ask|verify|confirm|decide|determine|find|look|test|know|tell|review|validate|assess|make sure|clarify|consider)\b/i;
const LATER_IF = /^(.+?)\s*,?\s+(?:but\s+)?(?:only\s+)?if\s+(.+)$/i;

/* Where a condition ends and what is done starts: "the amounts differ, send
   it back", "... then ...", "...: ...". act is "" when nothing says it. */
function _condition(s) {
  const at = [s.indexOf(","), nameColon(s), s.search(/\s+then\s+/i)].filter((i) => i > 0);
  if (!at.length) return { when: _noStop(s), act: null };
  const i = Math.min(...at);
  return { when: s.slice(0, i).trim(), act: s.slice(i).replace(/^\s*[,:]?\s*(?:then\b\s*,?\s*)?/i, "").trim() };
}

const COMMA = 'Put a comma after the condition, as in "If the amounts differ, send it back".';

/* ---- The notes -------------------------------------------------------------- */

/* The lines that say something: [{ line (from 0), indent, text (without its
   marks), marked, num (the number it carries, or null) }]. */
function _rows(text) {
  const out = [];
  String(text || "").split(/\r\n|\r|\n/).forEach((raw, line) => {
    if (!raw.trim()) return;
    const s = stripMarks(raw), plain = raw.trim();
    // A line of marks alone ("-", "[ ]") says nothing.
    if (!/[\p{L}\p{N}]/u.test(s)) return;
    const n = /^\(?(\d{1,3})[.)]\s/.exec(plain) || /^step\s+(\d{1,4})\s*[:.]/i.exec(plain);
    out.push({ line, indent: indentOf(raw), text: s, marked: s !== plain, num: n ? Number(n[1]) : null });
  });
  return out;
}

/* Whether the first line is the title of what follows. */
function _isTitle(rows, names) {
  const [first, next] = rows;
  if (!next || first.marked || next.indent > first.indent || _fieldLine(first.text, names)) return false;
  const colon = nameColon(first.text);
  if ((colon >= 0 && colon < first.text.length - 1) || IF.test(first.text)) return false;
  const steps = rows.slice(1).filter((r) => r.indent <= first.indent && !_fieldLine(r.text, names));
  return steps.length > 0 && (steps.every((r) => r.marked) || !!_fieldLine(next.text, names));
}

/* Read the notes `text` against the document fields `fields` (DOC_FIELDS).
   opts: { systems: the names of the project's systems, title: the title the
   document has }. Returns
     steps    [{ name, description, system, only_when, links }], the last
              three only where the notes say them; a link's `to` is the place
              of its step in `steps`, or "end" ({ to, when } or { to, when:
              "", always: true });
     lines    the line (from 0) each step was read from;
     fields   [{ key, label, text }] in the order first written, only those
              with text;
     decisions  how many conditions were read;
     unread   [{ line, text }]: what was not read as it may have been meant,
              and what to write instead. */
function parseNotes(text, fields, opts) {
  const o = opts || {};
  const names = fieldNames(fields);
  const known = _knownSystems(o.systems);
  let rows = _rows(text);
  const steps = [], lines = [], whole = [], unread = [];
  const byKey = new Map(), jumps = [];
  let decisions = 0;
  const hint = (line, say) => { if (!unread.some((u) => u.line === line)) unread.push({ line, text: say }); };

  const field = (f) => {
    let e = byKey.get(f.key);
    if (!e) { e = { key: f.key, label: f.label, lines: [] }; byKey.set(f.key, e); }
    return e;
  };
  const titleField = (fields || []).find((f) => f && f.key === "title");
  if (titleField && rows.length && _isTitle(rows, names)) {
    field(titleField).lines.push(rows[0].text.replace(/\s*:$/, ""));
    rows = rows.slice(1);
  }

  // The process as it is read: the steps it may be at (`at`, -1 before the
  // first one), the ends of sides that still have to meet the next step
  // (`open`), and the decision being read ({ from, sides, last, other }).
  let at = [-1], open = [], choice = null, last = null, block = null;
  const jump = (from, to, when) => jumps.push(when == null ? { from, to, always: true } : { from, to, when });
  const endChoice = (goesOn) => {
    const c = choice;
    choice = null;
    if (!c) return;
    if (goesOn && c.leaves && c.ifs === 1 && !c.other && !c.sides.length) {
      jump(c.leaves.i, "end", null);
      at = at.filter((i) => i !== c.leaves.i);
      hint(c.leaves.row.line, 'The process ends there. If it goes on, add "and go on" to the line.');
    }
    open.push(...c.sides);
  };

  const addStep = (words, row, when) => {
    const colon = nameColon(words);
    let name = colon >= 0 ? words.slice(0, colon).trim() : words, description = colon >= 0 ? words.slice(colon + 1).trim() : "";
    if (!name) { name = words; description = ""; }
    let only = when || "";
    const later = only || ASKS.test(name) || IF.test(name) || ELSE.test(name) ? null : LATER_IF.exec(name);
    if (later && !ASKS.test(later[1].split(/\s+/).pop())) { name = later[1]; only = _noStop(later[2]); decisions += 1; }
    name = _noStop(name);
    const own = _system(name, known), told = own.system ? own.system : _systemFirst(description, known);
    const step = { name: own.name, description };
    if (told) step.system = told;
    if (only) step.only_when = only;
    const i = steps.push(step) - 1;
    lines.push(row.line);
    whole.push(name);
    for (const from of open) jump(from, i, null);
    open = [];
    last = { indent: row.indent, add: (l) => { step.description = step.description ? step.description + "\n" + l : l; } };
    return i;
  };

  /* The line a "go back to ..." names, or null. */
  const target = (act) => {
    if (GO_START.test(act)) return { row: rows.find((r) => !_fieldLine(r.text, names)) };
    const n = GO_STEP.exec(act);
    if (n) {
      const numbered = rows.some((r) => r.num != null);
      return { row: numbered ? rows.find((r) => r.num === Number(n[1]))
        : rows.filter((r) => !_fieldLine(r.text, names))[Number(n[1]) - 1] || null };
    }
    const m = GO_NAME.exec(act);
    if (!m) return null;
    const want = _low(m[1].replace(/^["'\u201c]|["'\u201d]$/g, ""));
    const hits = rows.filter((r) => { const t = _low(r.text); return t === want || t.startsWith(want + ":") || t.startsWith(want + " in "); });
    return hits.length === 1 ? { row: hits[0] } : null;
  };

  /* What is done on one side of the decision, under `when` (null: the other
     side). Returns false when the line has to be a plain step. */
  const side = (act, row, when) => {
    const on = AND_ON.exec(_noStop(act)), words = on ? on[1] : _noStop(act);
    const stop = ONLY_STOP.test(words), go = stop ? null : target(words);
    if (stop || go) {
      if (go && !go.row) { hint(row.line, "No line of your notes has that number."); return false; }
      // Inside a side with steps of its own, its last step goes there.
      const froms = choice.last != null ? [choice.last] : choice.from;
      if (froms.includes(-1)) { hint(row.line, "Write the step before this decision first."); return false; }
      for (const f of froms) jump(f, stop ? "end" : go.row, choice.last != null ? null : when == null ? "otherwise" : when);
      choice.last = null;
      choice.gone = true;
      return true;
    }
    const ends = AND_STOP.exec(words), goes = ends ? null : AND_GO.exec(words);
    const i = addStep(_cap(ends ? ends[1] : goes ? goes[1] : words), row, when);
    choice.last = i;
    const to = goes ? target(goes[2]) : null;
    if (goes && !(to && to.row)) hint(row.line, "No line of your notes has that number.");
    // A decision's only side that sends the work away ends there.
    if (when != null && !on && !block && !ends && !goes && choice.last === i && LEAVES.test(words)) choice.leaves = { i, row };
    if (ends || (to && to.row)) { jump(i, ends ? "end" : to.row, null); choice.last = null; choice.gone = true; }
    return true;
  };
  const settle = () => {
    at = choice.sides.concat(choice.last != null ? [choice.last] : [], choice.other ? [] : choice.from);
  };
  /* The side read so far waits for where the sides meet. */
  const nextSide = () => { if (choice.last != null) choice.sides.push(choice.last); choice.last = null; choice.gone = false; };

  const readIf = (rest, row, next, other) => {
    const c = _condition(rest);
    const under = next && next.indent > row.indent;
    if (!c.act && !under) { hint(row.line, COMMA); return false; }
    if (!c.when) return false;
    if (other) nextSide();
    else { endChoice(true); choice = { ifs: 0, from: at.slice(), sides: [], last: null, other: false, gone: false }; }
    choice.ifs += 1;
    decisions += 1;
    if (!c.act) { block = { indent: row.indent, inner: next.indent, when: c.when }; last = null; return true; }
    const both = LATER_ELSE.exec(c.act);
    if (!side(both ? both[1] : c.act, row, c.when)) { decisions -= 1; return false; }
    settle();
    return both ? readElse(ELSE.exec(both[2]), row, next) : true;
  };
  const readElse = (m, row, next) => {
    if (!choice || choice.other) { hint(row.line, "Write the \"If ..., ...\" line this belongs to right before it."); return false; }
    const again = IF.exec(m[1]);
    if (again) return readIf(again[1], row, next, true);
    const under = next && next.indent > row.indent;
    if (!m[1] && !under) { hint(row.line, "Say what happens otherwise on this line."); return false; }
    nextSide();
    choice.other = true;
    if (!m[1]) { block = { indent: row.indent, inner: next.indent, when: null }; last = null; settle(); return true; }
    if (!side(m[1], row, null)) return false;
    settle();
    return true;
  };

  rows.forEach((row, k) => {
    const next = rows[k + 1];
    if (block && row.indent > block.indent) {
      // The lines under "If ...:" are the steps of that side.
      if (last && row.indent > block.inner) { last.add(row.text); return; }
      if (choice.gone || !side(row.text, row, block.when)) addStep(row.text, row, block.when);
      settle();
      return;
    }
    block = null;
    if (last && row.indent > last.indent) { last.add(row.text); return; }
    const f = _fieldLine(row.text, names);
    if (f) {
      const entry = field(f.field);
      if (f.text) entry.lines.push(f.text);
      last = { indent: row.indent, add: (line) => entry.lines.push(line) };
      return;
    }
    const other = ELSE.exec(row.text), cond = other ? null : IF.exec(row.text);
    const done = other ? readElse(other, row, next) : cond ? readIf(cond[1], row, next, false) : false;
    if (done) {
      // Details under a line that made no step stay with the step before it.
      if (!block && !lines.includes(row.line)) {
        const s = steps[steps.length - 1];
        last = { indent: row.indent, add: (l) => { s.description = s.description ? s.description + "\n" + l : l; } };
      }
      return;
    }
    endChoice(true);
    at = [addStep(row.text, row, "")];
  });
  endChoice(false);
  for (const from of open) jump(from, "end", null);

  for (const j of jumps) {
    const to = j.to === "end" || typeof j.to === "number" ? j.to : lines.indexOf(j.to.line);
    if (to === -1) { hint(lines[j.from], "The line it goes to is a decision: name the step before that one."); continue; }
    if (to === j.from) continue;
    const s = steps[j.from];
    const link = j.always ? { to, when: "", always: true } : { to, when: j.when };
    if (!(s.links || []).some((l) => l.to === to && l.when === link.when)) s.links = (s.links || []).concat([link]);
  }
  // One name is one step: two steps that differ by their system alone keep
  // the system in their name.
  steps.forEach((s, i) => {
    if (steps.some((x, k) => k !== i && _low(x.name) === _low(s.name) && (x.system || "") !== (s.system || "")) && whole[i] !== s.name) s.own = whole[i];
  });
  const spelled = new Map();
  for (const s of steps) {
    if (s.own) { s.name = s.own; delete s.own; }
    if (!s.system) continue;
    const key = _low(s.system);
    if (!spelled.has(key)) spelled.set(key, s.system);
    s.system = spelled.get(key);
  }
  const out = [];
  for (const e of byKey.values()) if (e.lines.length) out.push({ key: e.key, label: e.label, text: e.lines.join("\n") });
  unread.sort((a, b) => a.line - b.line);
  return { steps, lines, fields: _keptTitle(out, o.title), decisions, unread };
}

/* The system a description opens with ("in SAP: FD32"), of the known ones. */
function _systemFirst(description, known) {
  const m = /^in\s+(?:the\s+)?(.+)$/i.exec(description || "");
  if (!m) return "";
  return known.find((sys) => new RegExp("^" + _rx(sys) + "(?![\\p{L}\\p{N}])", (PLAIN_WORDS.has(_low(sys)) ? "" : "i") + "u").test(m[1])) || "";
}

/* A document that has a title keeps it: the notes' own is left out. */
function _keptTitle(fields, title) {
  return String(title || "").trim() ? fields.filter((f) => f.key !== "title") : fields;
}

/* What was read besides the steps, said under the box: "Read from your
   notes: the title, the trigger, 2 systems and 1 decision."; "" for none. */
function readLine(parsed) {
  const p = parsed || {};
  const parts = (p.fields || []).map((f) => "the " + f.label.toLowerCase());
  const systems = new Set((p.steps || []).map((s) => s.system).filter(Boolean)).size;
  if (systems) parts.push(systems === 1 ? "1 system" : systems + " systems");
  if (p.decisions) parts.push(p.decisions === 1 ? "1 decision" : p.decisions + " decisions");
  if (!parts.length) return "";
  return "Read from your notes: " + (parts.length === 1 ? parts[0] : parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1]) + ".";
}

/* What a paste will make, as the dialog says it under the box: "12 steps
   and 4 document fields: Trigger, Result, Volume and effort, Exceptions",
   "12 steps", "1 document field: Trigger", or "Nothing to add yet". */
function summary(parsed) {
  const n = parsed && parsed.steps ? parsed.steps.length : 0;
  const fs = parsed && parsed.fields ? parsed.fields : [];
  const steps = n === 1 ? "1 step" : n + " steps";
  const fields = (fs.length === 1 ? "1 document field: " : fs.length + " document fields: ") + fs.map((f) => f.label).join(", ");
  if (!n && !fs.length) return "Nothing to add yet";
  if (!fs.length) return steps;
  if (!n) return fields;
  return steps + " and " + fields;
}

/* The document after the paste: every field of `fields` (DOC_FIELDS) as it
   was, a pasted field's text after its own on a new line (or alone when it
   was empty; a title written stays), and the keys a later contract adds kept as they are. */
function mergeDocument(doc, pasted, fields) {
  const cur = doc && typeof doc === "object" ? doc : {};
  const val = (k) => (typeof cur[k] === "string" ? cur[k] : "");
  const next = {};
  for (const f of fields || []) next[f.key] = val(f.key);
  for (const k of Object.keys(cur)) if (!(k in next)) next[k] = cur[k];
  for (const p of pasted || []) {
    const had = typeof next[p.key] === "string" ? next[p.key] : "";
    if (p.key === "title" && had.trim()) continue;
    // Used again (its steps were deleted): the field says it once.
    if (had.includes(p.text)) continue;
    next[p.key] = had.trim() ? had.replace(/\s+$/, "") + "\n" + p.text : p.text;
  }
  return next;
}

module.exports = { SHORT_FORMS, parseNotes, summary, readLine, mergeDocument, stripMarks, nameColon, indentOf, fieldNames };
