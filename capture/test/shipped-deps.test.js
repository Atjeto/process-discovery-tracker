"use strict";

/* What the packaged app carries, and which advisories stop a release: the
   same set decides both, so a library is excused only when it is not packed. */

const test = require("node:test");
const assert = require("node:assert");
const { shippedPaths, splitAudit, readLock } = require("../shipped-deps.js");
const { buildIgnore } = require("../build-package.js");

const LOCK = { packages: {
  "": { dependencies: { reader: "1", obs: "1" }, devDependencies: { packager: "1" } },
  "node_modules/reader": { dependencies: { pre: "1", "node-gyp": "1" } },
  "node_modules/pre": { dependencies: { tar: "7", semver: "7" } },
  "node_modules/pre/node_modules/tar": { dependencies: { chownr: "1" } },
  "node_modules/semver": {},
  "node_modules/node-gyp": { dependencies: { tar: "7", semver: "7", cacache: "1" } },
  "node_modules/tar": {}, "node_modules/chownr": {}, "node_modules/cacache": {},
  "node_modules/obs": { dependencies: { ws: "8" }, optionalDependencies: { bufferutil: "1" } },
  "node_modules/ws": {},
  "node_modules/packager": {},
} };

test("what ships: the production libraries, without the install-only ones and what only those need", () => {
  assert.deepStrictEqual([...shippedPaths(LOCK)].sort(),
    ["node_modules/obs", "node_modules/pre", "node_modules/reader", "node_modules/semver", "node_modules/ws"]);
});

test("a library the lockfile does not have is an error, an optional one is not", () => {
  assert.throws(() => shippedPaths({ packages: { "": { dependencies: { gone: "1" } } } }), /has no gone/);
});

test("the packager drops an install-only library, also inside a library that ships", () => {
  const ignore = buildIgnore(new Set([...shippedPaths(LOCK)].map((p) => "/" + p)));
  assert.strictEqual(ignore("/node_modules/pre/index.js"), false);
  assert.strictEqual(ignore("/node_modules/pre/node_modules"), false);
  assert.strictEqual(ignore("/node_modules/pre/node_modules/tar/index.js"), true);
  assert.strictEqual(ignore("/node_modules/tar/index.js"), true);
  assert.strictEqual(ignore("/node_modules/cacache"), true);
});

test("an advisory counts when its library ships in any place, or in a place not known", () => {
  const adv = (severity) => ({ severity });
  const r = splitAudit({ metadata: { vulnerabilities: {} }, vulnerabilities: {
    ws: { severity: "high", via: [adv("moderate"), adv("high")], nodes: ["node_modules/ws"] },
    tar: { severity: "high", via: [adv("high")], nodes: ["node_modules/tar", "node_modules/pre/node_modules/tar"] },
    semver: { severity: "critical", via: [adv("critical")], nodes: ["node_modules/cacache/node_modules/semver", "node_modules/semver"] },
    odd: { severity: "high", via: [adv("high")] },
    reader: { severity: "high", via: ["tar"], nodes: ["node_modules/reader"] },
  } }, shippedPaths(LOCK));
  assert.deepStrictEqual(r, { critical: 1, high: 2, moderate: 0, low: 0, notShipped: ["tar (high)"] });
  assert.throws(() => splitAudit({ error: "offline" }, new Set()), /no readable result/);
});

test("the app's own lockfile: what it runs ships, tar and node-gyp do not", () => {
  const s = shippedPaths(readLock());
  for (const p of ["active-win", "@mapbox/node-pre-gyp", "obs-websocket-js", "@msgpack/msgpack", "ws", "js-yaml", "semver", "npmlog", "nopt", "detect-libc"]) {
    assert.ok(s.has("node_modules/" + p), p + " ships");
  }
  assert.deepStrictEqual([...s].filter((p) => /\/(tar|node-gyp|cacache)$/.test(p)), []);
});
