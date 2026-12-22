/*
 * process-model.js: one process, its steps written once (contract C28,
 * ADR-0030). `annotations.process_steps` lists the steps of the process,
 * each once, with what is true of the step whoever did it: its name,
 * description, system, who does it, its condition and links, information,
 * exceptions, library activity and whether it is no longer needed. A step in
 * `annotations.steps` (or a `sub_steps` list) is one time that step was done,
 * an occurrence: its `process_step` names the entry. It also carries a copy
 * of the entry's fields, so every reader of a step reads it as before.
 *
 * settle(annotations) keeps the copies equal: session.js calls it at every
 * save, before the undo snapshot, so an edit of one occurrence is an edit of
 * the step and one Ctrl+Z takes all of it back. Its rule (absorb, join,
 * assign, apply) is written out in normalization/process_model.py and pinned
 * with it by shared/process-steps-golden.json. A project from before the
 * contract has no `process_steps`: settle does nothing until the analysis,
 * which the viewer runs on open, has converted it.
 *
 * Pure: no DOM, no State.
 */

"use strict";

const TEXTS = ["system", "done_by", "only_when", "library_activity"];
const LISTS = ["information", "exceptions"];
const FIELDS = TEXTS.concat(LISTS, ["waste"]);
const END = "end";
const DRAFTS = ["auto_suggested", "auto_matched"];
const NOTE_WORDS = { description: "description", system: "system", done_by: "Done by", only_when: "condition" };

const _isStep = (s) => !!s && typeof s === "object" && !Array.isArray(s);
const _text = (v) => (typeof v === "string" ? v.trim() : "");
const _words = (v) => String(v == null ? "" : v).split(/\s+/).filter(Boolean).join(" ");
const _nameKey = (v) => _words(v).toLowerCase();
const _keyed = (s) => ["draft_key", "action_key"].some((k) => typeof s[k] === "string" && s[k]);
const _clone = (v) => JSON.parse(JSON.stringify(v));

/* Equal whatever the order of the keys, as Python compares. */
function _same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const x = Object.keys(a), y = Object.keys(b);
  return x.length === y.length && x.every((k) => Object.prototype.hasOwnProperty.call(b, k) && _same(a[k], b[k]));
}

function _keys(s) {
  if (Array.isArray(s.draft_keys) && s.draft_keys.length) return s.draft_keys.filter((k) => typeof k === "string");
  return typeof s.draft_key === "string" && s.draft_key ? [s.draft_key] : [];
}

/* True when the project holds its process steps. */
function hasModel(annotations) {
  return !!annotations && Array.isArray(annotations.process_steps);
}

function _drafted(s) { return typeof s.draft_description === "string" ? s.draft_description : null; }

/* The description the analyst wrote on an occurrence; null when it is the
   recorder's, or none. */
function _written(s) {
  const text = typeof s.description === "string" ? s.description : "";
  const drafted = _drafted(s);
  if (drafted !== null) return text === drafted ? null : text;
  return text.trim() ? text : null;
}

function _value(s, field) {
  if (field === "waste") return s.flags && s.flags.waste === true ? true : null;
  if (LISTS.includes(field)) return Array.isArray(s[field]) && s[field].length ? s[field] : null;
  return _text(s[field]) || null;
}

function _get(entry, field) { return entry[field] === undefined ? null : entry[field]; }

function _set(target, field, value) {
  if (value === null || value === undefined) delete target[field];
  else target[field] = Array.isArray(value) ? _clone(value) : value;
}

function _saidBy(s) {
  const out = { description: _written(s) };
  for (const f of FIELDS) out[f] = _value(s, f);
  return out;
}

/* Write a process step's fields on one of its times, only where they
   differ. */
function _copy(entry, s) {
  const name = _text(entry.name);
  if (name && _text(s.name) !== name) {
    s.name = name;
    if (DRAFTS.includes(s.state) && _keyed(s)) s.name_source = "remembered";
  }
  if (name && s.process_label !== name) s.process_label = name;
  for (const f of TEXTS.concat(LISTS)) {
    const want = _get(entry, f);
    if (!_same(want, _value(s, f))) _set(s, f, want);
  }
  if (_value(s, "waste") !== _get(entry, "waste")) {
    s.flags = Object.assign({}, s.flags, { waste: entry.waste === true });
  }
  const want = _get(entry, "description") === null ? _drafted(s) : entry.description;
  if (want !== null && s.description !== want) s.description = want;
}

/**
 * Bring a project's steps and its process steps together after an edit.
 * Changes `annotations` in place; does nothing without `process_steps`.
 * @param {{newId?: Function, now?: Function}} opts
 * @returns {{joined: Array<{id: string, name: string}>, notes: number}}
 *   the steps another one was renamed into, and the texts kept as notes.
 */
function settle(annotations, opts) {
  if (!hasModel(annotations)) return { joined: [], notes: 0 };
  const o = opts || {};
  const newId = o.newId || (() => require("node:crypto").randomUUID());
  const now = o.now || (() => new Date().toISOString());
  const entries = new Map();
  for (const e of annotations.process_steps) {
    if (_isStep(e) && typeof e.id === "string" && e.id && !entries.has(e.id)) entries.set(e.id, e);
  }
  const order = [...entries.keys()];
  const alias = new Map(), members = new Map(), levels = [], joined = [], notes = [];
  const entryOf = (s) => (typeof s.process_step === "string" ? entries.get(s.process_step) : undefined);
  const inOf = (e) => (e.in === undefined ? null : e.in);

  // The entries with an occurrence where the entry says it is.
  const home = new Set();
  (function homes(steps, parent) {
    for (const s of Array.isArray(steps) ? steps : []) {
      if (!_isStep(s)) continue;
      const e = entryOf(s);
      if (e && inOf(e) === parent) home.add(e.id);
      homes(s.sub_steps, typeof s.process_step === "string" ? s.process_step : "");
    }
  })(annotations.steps, null);

  const newEntry = (s, parent, reuse) => {
    const e = reuse ? entries.get(reuse) : { id: newId() };
    if (!reuse) { entries.set(e.id, e); order.push(e.id); }
    if (parent === null) delete e.in; else e.in = parent;
    e.name = _text(s.name);
    const said = _saidBy(s);
    for (const f of FIELDS.concat(["description"])) _set(e, f, said[f]);
    return e;
  };

  /* The entry an occurrence without one belongs to: the one with its name;
     for a draft, the one a time of which was drafted from its key, else from
     its key and others (a merged step). */
  const find = (listed, s) => {
    const name = _nameKey(s.name);
    const hit = name ? listed.find((p) => _nameKey(entries.get(p).name) === name) : undefined;
    if (hit) return hit;
    const own = new Set(_keys(s));
    if (!own.size || !DRAFTS.includes(s.state) || Array.isArray(s.sub_steps)) return null;
    const held = (exact) => listed.find((p) => members.get(p).some((m) => {
      const k = new Set(_keys(m));
      return (!exact || k.size === own.size) && [...own].every((x) => k.has(x));
    }));
    return held(true) || held(false) || null;
  };

  /* What a step joining another says that the other does not: a field it has
     none of is taken, a list adds what it lacks, and a text that differs is
     kept as a note on `s`. */
  const take = (e, said, s) => {
    for (const f of ["description"].concat(FIELDS)) {
      const value = _get(said, f);
      if (value === null || (f === "description" && !value.trim())) continue;
      const have = _get(e, f);
      if (have === null || (f === "description" && !have.trim())) _set(e, f, value);
      else if (LISTS.includes(f)) e[f] = have.concat(_clone(value.filter((x) => !have.some((y) => _same(x, y)))));
      else if (NOTE_WORDS[f] && _words(value) !== _words(have) &&
        !notes.some((n) => n.id === e.id && n.f === f && n.value === value)) notes.push({ id: e.id, s, f, value });
    }
  };

  const level = (steps, parent) => {
    const listed = [], loose = [];
    for (const s of steps) {
      const e = entryOf(s);
      if (e && inOf(e) === parent) {
        if (!listed.includes(e.id)) { listed.push(e.id); if (!members.has(e.id)) members.set(e.id, []); }
        members.get(e.id).push(s);
      } else loose.push(s);
    }
    // Absorb: a copy that differs is an edit of the step.
    const renamed = [];
    for (const id of listed) {
      const e = entries.get(id), mine = members.get(id);
      const named = mine.find((s) => _text(s.name) && _text(s.name) !== _text(e.name));
      if (named) { e.name = _text(named.name); renamed.push(id); }
      if (_get(e, "description") === null) {
        const s = mine.find((x) => _written(x) !== null);
        if (s) e.description = _written(s);
      } else {
        const textOf = (x) => (typeof x.description === "string" ? x.description : "");
        const s = mine.find((x) => textOf(x) !== e.description);
        if (s) e.description = textOf(s);
      }
      for (const f of FIELDS) {
        const was = _get(e, f);
        const s = mine.find((x) => !_same(_value(x, f), was));
        if (s) _set(e, f, _value(s, f));
      }
    }
    // One name, one step: a renamed entry joins the one that has the name.
    for (const id of renamed) {
      if (!listed.includes(id)) continue;
      const e = entries.get(id), name = _nameKey(e.name);
      const other = listed.find((p) => p !== id && _nameKey(entries.get(p).name) === name);
      if (!other) continue;
      const into = entries.get(other);
      take(into, e, members.get(id)[0]);
      for (const s of members.get(id)) s.process_step = other;
      members.set(other, members.get(other).concat(members.get(id)));
      members.delete(id);
      alias.set(id, other);
      into.links = (into.links || []).concat(e.links || []);
      listed.splice(listed.indexOf(id), 1);
      entries.delete(id);
      joined.push({ id: other, name: into.name });
    }
    for (const s of loose) {
      let hit = find(listed, s);
      if (hit) take(entries.get(hit), _saidBy(s), s);
      else {
        const old = s.process_step;
        const reuse = typeof old === "string" && entries.has(old) && !home.has(old) && !members.has(old) ? old : null;
        hit = newEntry(s, parent, reuse).id;
        listed.push(hit);
        if (!members.has(hit)) members.set(hit, []);
      }
      s.process_step = hit;
      members.get(hit).push(s);
    }
    levels.push(steps);
    for (const id of listed) {
      const subs = members.get(id).flatMap((m) => (Array.isArray(m.sub_steps) ? m.sub_steps.filter(_isStep) : []));
      if (subs.length) level(subs, id);
    }
  };
  level((annotations.steps || []).filter(_isStep), null);

  // Links: an entry's go to entries, an occurrence's to step ids.
  const byStep = new Map();
  for (const steps of levels) for (const s of steps) if (typeof s.step_id === "string") byStep.set(s.step_id, s.process_step);
  const known = (id) => {
    let at = id;
    while (alias.has(at)) at = alias.get(at);
    return at === END || (entries.has(at) && (members.get(at) || []).length) ? at : null;
  };
  const add = (list, one) => { if (!list.some((x) => x.to === one.to && x.when === one.when && x.always === one.always)) list.push(one); };
  // A link's own words: `always` (C31) stands in place of a `when`.
  const said = (l) => (l.always === true ? { when: "", always: true } : { when: _text(l.when) });
  const linksOf = (s) => {
    const out = [];
    for (const l of Array.isArray(s.links) ? s.links : []) {
      const to = l && typeof l === "object" ? l.to : null;
      const id = to === END ? END : byStep.get(to);
      if (id && id !== s.process_step) add(out, Object.assign({ to: id }, said(l)));
    }
    return out;
  };
  const writeLinks = (s, links) => {
    const old = (Array.isArray(s.links) ? s.links : []).filter(_isStep);
    const out = links.map((l) => {
      if (l.to === END) return Object.assign({ to: END }, said(l));
      const times = members.get(l.to), ids = times.map((m) => m.step_id);
      const kept = old.find((x) => ids.includes(x.to));
      const seen = times.filter((m) => m.state !== "hidden");
      const caseOf = (m) => (m.case_id === undefined ? null : m.case_id);
      const here = seen.find((m) => caseOf(m) === caseOf(s));
      return Object.assign({ to: kept ? kept.to : (here || seen[0] || times[0]).step_id }, said(l));
    });
    if (out.length) s.links = out; else delete s.links;
  };
  for (const [id, mine] of members) {
    const e = entries.get(id);
    let have = [];
    for (const l of Array.isArray(e.links) ? e.links : []) {
      const to = known(l.to);
      if (to && to !== id) add(have, Object.assign({ to }, said(l)));
    }
    const own = mine.map(linksOf);
    if (!Array.isArray(e.links)) for (const links of own) for (const l of links) add(have, l);
    else have = own.find((links) => !_same(links, have)) || have;
    if (have.length) e.links = have; else delete e.links;
    mine.forEach((s, i) => { if (!_same(own[i], have)) writeLinks(s, have); });
  }

  for (const [id, mine] of members) for (const s of mine) _copy(entries.get(id), s);
  for (const n of notes) {
    if (annotations.analyst_notes === undefined) annotations.analyst_notes = [];
    if (!Array.isArray(annotations.analyst_notes)) continue;
    annotations.analyst_notes.push({ id: newId(), step_id: n.s.step_id === undefined ? null : n.s.step_id,
      text: "Another " + NOTE_WORDS[n.f] + " of this step: " + n.value, at: null, added_at: now() });
  }
  annotations.process_steps = order.filter((id) => entries.has(id) && (members.get(id) || []).length).map((id) => entries.get(id));
  return { joined, notes: notes.length };
}

/* Every time a step was done, hidden ones too, in list order: [step, ...] at
   any depth. Without process steps, the step alone. */
function timesOf(steps, step) {
  const id = step && step.process_step;
  if (typeof id !== "string" || !id) return step ? [step] : [];
  const out = [];
  (function walk(list) {
    for (const s of Array.isArray(list) ? list : []) {
      if (!_isStep(s)) continue;
      if (s.process_step === id) out.push(s);
      walk(s.sub_steps);
    }
  })(steps);
  return out;
}

module.exports = { hasModel, settle, timesOf, END };
