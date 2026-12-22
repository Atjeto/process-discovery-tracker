#!/usr/bin/env node
/*
 * Which libraries the packaged capture app carries, read from
 * package-lock.json: the production dependencies, without the ones that only
 * run while a library is installed. active-win's installer (node-pre-gyp)
 * unpacks its download with tar or builds it with node-gyp; the app itself
 * loads neither.
 *
 *  - build-package.js packs these and nothing else.
 *  - scripts/preflight.ps1 runs `node shipped-deps.js --audit`: an advisory on
 *    a library that ships stops a release, one on a library that does not is
 *    listed. Both read the same set, so what is excused is never packed.
 */

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { execSync } = require("node:child_process");

/* Add a name here only when nothing the app runs loads it. */
const INSTALL_ONLY = new Set(["tar", "node-gyp"]);

/* Where Node finds `name` from the package at `from` ("" is the app), as a
   package-lock path, or null. */
function resolveIn(packages, from, name) {
  for (let at = from; ;) {
    const p = (at ? at + "/" : "") + "node_modules/" + name;
    if (packages[p]) return p;
    if (!at) return null;
    const cut = at.lastIndexOf("/node_modules/");
    at = cut < 0 ? "" : at.slice(0, cut);
  }
}

/* The package-lock paths ("node_modules/ws") of what ships. */
function shippedPaths(lock, installOnly = INSTALL_ONLY) {
  const packages = lock.packages;
  const out = new Set();
  const queue = [""];
  while (queue.length) {
    const from = queue.pop();
    const pkg = packages[from];
    const optional = { ...pkg.optionalDependencies, ...pkg.peerDependencies };
    for (const name of Object.keys({ ...pkg.dependencies, ...optional })) {
      if (installOnly.has(name)) continue;
      const p = resolveIn(packages, from, name);
      if (!p) {
        if (name in optional) continue;
        throw new Error(`package-lock.json has no ${name}, which ${from || "the app"} needs`);
      }
      if (!out.has(p)) { out.add(p); queue.push(p); }
    }
  }
  return out;
}

/* `npm audit --json` split by what ships: the number of libraries per
   severity, and the names of the ones that do not ship. Only a library with an
   advisory of its own counts: one listed because of a library under it is
   that library's finding. One without a place counts as shipped. */
function splitAudit(audit, shipped) {
  if (!audit || !audit.metadata || !audit.metadata.vulnerabilities || !audit.vulnerabilities) {
    throw new Error("npm audit gave no readable result");
  }
  const RANK = ["low", "moderate", "high", "critical"];
  const r = { critical: 0, high: 0, moderate: 0, low: 0, notShipped: [] };
  for (const [name, v] of Object.entries(audit.vulnerabilities)) {
    const own = (v.via || []).filter((x) => x && typeof x === "object").map((x) => RANK.indexOf(x.severity));
    if (!own.length) continue;
    const severity = RANK[Math.max(...own)] || v.severity;
    const nodes = v.nodes || [];
    if (nodes.length && !nodes.some((n) => shipped.has(n))) r.notShipped.push(`${name} (${severity})`);
    else r[severity] = (r[severity] || 0) + 1;
  }
  return r;
}

const readLock = () => JSON.parse(fs.readFileSync(path.join(__dirname, "package-lock.json"), "utf8"));

function runAudit() {
  let raw;
  try {
    raw = execSync("npm audit --omit=dev --json", { cwd: __dirname, maxBuffer: 32 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  } catch (e) {
    raw = e.stdout;   // npm exits 1 when it finds something
  }
  return splitAudit(JSON.parse(String(raw)), shippedPaths(readLock()));
}

module.exports = { shippedPaths, splitAudit, readLock, INSTALL_ONLY };

if (require.main === module && process.argv.includes("--audit")) {
  console.log(JSON.stringify(runAudit()));
}
