"use strict";

/*
 * user-acted.js: a program's own change in the recording.
 *
 * The recorder tells what the SME did from what a program does by itself (a
 * screen filling its fields as it loads, the Office ribbon echoing the
 * selected cell). It writes the second kind marked, "user_acted": false,
 * instead of dropping it, so a program it misjudges loses nothing in the raw
 * events.jsonl (the owner, 2026-09-26). The pipeline leaves marked
 * interactions out of the steps (recorder_noise.leave_out_not_the_users),
 * and the viewer leaves them out as it loads the recording, so both read the
 * same events.
 */

/* True for an interaction the recorder marked as a program's own change. */
function isProgramsOwnChange(ev) {
  return !!(ev && ev.type === "interaction" && ev.data && ev.data.user_acted === false);
}

/* True for a field's placeholder read back as its value: a value the
   recorder recovered through the text pattern ("value_source":
   "text_pattern") that is the control's own name, which is how a web
   field's hint reaches UI Automation ("Owner" in the filter named Owner, once a
   name is picked and the input shows its hint again). The field is empty,
   nothing was typed. A field the recorder named by its label keeps the hint
   itself as `hint` (C32). The pipeline leaves it out before the coalescing
   (recorder_noise.placeholder). */
function isPlaceholderValue(ev) {
  if (!ev || ev.type !== "interaction" || !ev.data) return false;
  const d = ev.data;
  if (d.kind !== "value_changed" || d.value_source !== "text_pattern") return false;
  const value = typeof d.value === "string" ? d.value.trim() : "";
  const is = (v) => typeof v === "string" && v.trim() === value;
  return !!value && (is(d.name) || is(d.hint));
}

/* True for an interaction the viewer leaves out as it loads the recording,
   as the pipeline does before the coalescing. */
function isLeftOutOnLoad(ev) {
  return isProgramsOwnChange(ev) || isPlaceholderValue(ev);
}

module.exports = { isProgramsOwnChange, isPlaceholderValue, isLeftOutOnLoad };
