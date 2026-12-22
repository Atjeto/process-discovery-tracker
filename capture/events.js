"use strict";

const crypto = require("node:crypto");

function nowIso() {
  return new Date().toISOString();
}

/* The time of an interaction: when it was done, as the recorder says (`at`,
   ms since 1970), as long as that is believable: not ahead of now, and not
   longer ago than an address or a typed value can wait to be written. */
const AT_MAX_AGE_MS = 60_000;
function isoAt(at, now) {
  const t = now === undefined ? Date.now() : now;
  return Number.isFinite(at) && at <= t && t - at <= AT_MAX_AGE_MS ? new Date(at).toISOString() : new Date(t).toISOString();
}

function makeEvent(type, sessionId, data, at) {
  return {
    event_id: crypto.randomUUID(),
    type,
    timestamp: isoAt(at),
    session_id: sessionId,
    data,
  };
}

function activityEvent(sessionId, { app, title, pid, durationMs }) {
  return makeEvent("activity", sessionId, {
    app,
    title,
    pid,
    duration_ms: durationMs,
  });
}

function markerEvent(sessionId, { markerType, label, reason }) {
  return makeEvent("marker", sessionId, {
    marker_type: markerType,
    label: label || null,
    ...(reason ? { reason } : {}),
  });
}

function systemEvent(sessionId, kind, payload, at) {
  return makeEvent("system", sessionId, {
    kind,
    ...(payload || {}),
  }, at);
}

function interactionEvent(sessionId, data, at) {
  if (!data || typeof data.kind !== "string") {
    throw new Error("interactionEvent requires data.kind");
  }
  const allowed = new Set([
    "kind", "control_type", "automation_id", "name", "class_name",
    "framework_id", "window_title", "process_name", "pid",
    "selected_value", "toggle_state", "value",
    // SECURITY: the recorder never sends a password field's value; this
    // flag says one was typed (SCHEMA). Without it here a password entry
    // reached events.jsonl as a value change with no value, read downstream
    // as "Cleared Password" (lane LF-SME, live finding 1).
    "value_redacted",
    // A program's own change, which the recorder writes marked instead of
    // dropping it: without the mark here it reached events.jsonl as the
    // SME's own act (a page's default drop-down value as a typed field).
    "user_acted",
    // E6 / E7 -- recorder-emitted signal-quality fields.
    "coverage_hint", "value_truncated",
    // E8 (§11e) -- desktop-coverage-hardening signal fields. `framework`
    // is the normalized UI-toolkit detection (win32/wpf/winforms/winui/
    // chromium/java/javafx/qt/remote/terminal/unknown), distinct from the
    // raw `framework_id`. `identity_source` is the identity-ladder rung
    // (automation_id/name/class_name/none) and `confidence` is the
    // per-element capture-confidence score in [0,1]. `value_source` flags a
    // value recovered off the primary ValuePattern path (text_pattern).
    // `ocr_text` is a label recovered by the OCR last rung for an
    // otherwise-identityless element (lifts identity_source to "ocr").
    // Without these allowlist entries the recorder's fields are silently
    // dropped before they reach events.jsonl.
    "framework", "identity_source", "confidence", "value_source", "ocr_text",
    // C32 (ADR-0034): what was under the click, in the words on the screen,
    // and where it was. SCHEMA.md says each.
    "name_from", "hint", "column", "row", "chosen_for", "rect", "url", "press", "seen_by",
  ]);
  const shaped = {};
  for (const [k, v] of Object.entries(data)) {
    if (allowed.has(k) && v !== null && v !== undefined) shaped[k] = v;
  }
  return makeEvent("interaction", sessionId, shaped, at);
}

module.exports = { activityEvent, markerEvent, systemEvent, interactionEvent, nowIso, isoAt };
