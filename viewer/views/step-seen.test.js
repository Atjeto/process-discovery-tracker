"use strict";

/*
 * Unit tests for the pure rules of views/step-seen.js: when a step just marked
 * on the Timeline puts the cursor in its name (nameTakesFocus: paused yes,
 * playing never, read only never) and the chips of where a step was seen
 * (chipsHtml); and views/flow-view-video.js isPlaying, which says "playing".
 *
 * step-seen.js wires its page at require() time, so a permissive document
 * and window are installed first; #video answers with a fake player the
 * tests set.
 */

const test = require("node:test");
const assert = require("node:assert/strict");

let fakeVideo = null;
function makeEl() {
  return new Proxy(function () {}, {
    get(_t, p) {
      if (p === "classList") return { add() {}, remove() {}, toggle() {}, contains() { return false; } };
      if (p === "style" || p === "dataset") return {};
      if (p === "children" || p === "childNodes") return [];
      return makeEl();
    },
    apply() { return makeEl(); },
    set() { return true; },
  });
}
global.document = new Proxy({}, {
  get(_t, p) {
    if (p === "querySelectorAll") return () => [];
    if (p === "querySelector" || p === "getElementById") {
      return (sel) => ((sel === "#video" || sel === "video") && fakeVideo ? fakeVideo : makeEl());
    }
    if (p === "createElement") return () => makeEl();
    if (p === "body" || p === "documentElement" || p === "head") return makeEl();
    if (p === "addEventListener" || p === "removeEventListener") return () => {};
    return () => makeEl();
  },
});
global.window = new Proxy({}, { get() { return () => {}; } });

const SP = require("./step-seen.js");
const Video = require("./flow-view-video.js");

test("nameTakesFocus: with the video paused the name of the step just marked takes the focus", () => {
  assert.equal(SP.nameTakesFocus({ playing: false, readOnly: false }), true);
  assert.equal(SP.nameTakesFocus({}), true, "no video playing (a right-click, + Step while paused)");
});

test("nameTakesFocus: while the video plays nothing takes the focus, so the next S marks the next step", () => {
  assert.equal(SP.nameTakesFocus({ playing: true, readOnly: false }), false);
  assert.equal(SP.nameTakesFocus({ playing: true }), false);
});

test("nameTakesFocus: never in a project open read only", () => {
  assert.equal(SP.nameTakesFocus({ playing: false, readOnly: true }), false);
});

const ORIGIN = Date.parse("2026-05-18T09:00:00Z");
const seen = (id, sec, ordinal) => ({ step: { step_id: id, name: "Find", time_range: sec == null ? null : { start: new Date(ORIGIN + sec * 1000).toISOString(), end: null } },
  run: ordinal ? { caseId: "T" + ordinal, ordinal } : null });
const texts = (html) => Array.from(html.matchAll(/>([^<]+)<\/button>/g), (m) => m[1]);

test("Seen in: a chip per time the step was done, its transaction and its moment, the one on screen pressed", () => {
  const html = SP.chipsHtml([seen("a", 14, 1), seen("b", 95, 3)], 3, "b", ORIGIN, "transaction");
  assert.deepEqual(texts(html), ["1 at 0:14", "3 at 1:35"]);
  assert.ok(/data-step-id="a" aria-pressed="false"/.test(html) && /class="sp-occ focus" data-step-id="b" aria-pressed="true"/.test(html));
});

test("Seen in: with one transaction a chip is the moment alone; a step without a time says so", () => {
  assert.deepEqual(texts(SP.chipsHtml([seen("a", 14, 1)], 1, "a", ORIGIN, "transaction")), ["0:14"]);
  assert.deepEqual(texts(SP.chipsHtml([seen("a", null, 1)], 1, "a", ORIGIN, "transaction")), ["no time"]);
  assert.deepEqual(texts(SP.chipsHtml([seen("a", 5, 0)], 2, "a", ORIGIN, "transaction")), ["outside at 0:05"]);
});

test("isPlaying: a video in the player, not paused and not at its end, is playing; paused, ended or none is not", () => {
  fakeVideo = { src: "file:///v.webm", paused: false, ended: false };
  assert.equal(Video.isPlaying(), true);
  fakeVideo = { src: "file:///v.webm", paused: true, ended: false };
  assert.equal(Video.isPlaying(), false);
  fakeVideo = { src: "file:///v.webm", paused: false, ended: true };
  assert.equal(Video.isPlaying(), false);
  fakeVideo = { src: "", paused: false, ended: false };
  assert.equal(Video.isPlaying(), false, "no video in the player");
  fakeVideo = null;
});
