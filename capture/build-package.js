#!/usr/bin/env node
/*
 * Wrapper around @electron/packager. See viewer/build-package.js for
 * the full rationale -- summary:
 *
 *  - Programmatic call avoids cmd.exe eating `^` anchors in ignores.
 *  - Packs the libraries shipped-deps.js names (the production ones,
 *    without those that only run at install) and ignores every other
 *    node_modules subtree, without deleting anything on disk.
 *  - Strips non-en-US Chromium locale .pak files.
 */

"use strict";

const path = require("node:path");
const fs = require("node:fs");
const { shippedPaths, readLock } = require("./shipped-deps.js");

const PROJECT_DIR = __dirname;
const OUT_DIR = path.join(PROJECT_DIR, "dist");

const IGNORE = [
  /^[\\/]dist$/,
  /^[\\/]dist[\\/]/,
  /^[\\/]dist-electron$/,
  /^[\\/]dist-electron[\\/]/,
  /^[\\/]recorder[\\/]bin([\\/]|$)/,
  /^[\\/]recorder[\\/]obj([\\/]|$)/,
  /^[\\/]recorder[\\/]publish([\\/]|$)/,
  /^[\\/]node_modules[\\/][^\\/]+[\\/]test([\\/]|$)/,
  /^[\\/]node_modules[\\/][^\\/]+[\\/]tests([\\/]|$)/,
  /^[\\/]node_modules[\\/][^\\/]+[\\/]docs?([\\/]|$)/,
  /^[\\/]node_modules[\\/][^\\/]+[\\/]example(s)?([\\/]|$)/,
  /\.map$/,
];

const KEEP_LOCALES = new Set(["en-US.pak"]);

/* What ships (shipped-deps.js), as paths in the app: "/node_modules/ws". */
function getProdDepDirs() {
  return new Set([...shippedPaths(readLock())].map((p) => "/" + p.toLowerCase()));
}

function buildIgnore(prodDepDirs) {
  const PKG = /\/node_modules\/(?:@[^/]+\/)?[^/]+/g;
  return function ignore(filePath) {
    const norm = filePath.toLowerCase().replace(/\\/g, "/");
    // Every package on the way is judged: one nested in another's
    // node_modules is a package of its own.
    for (const m of norm.startsWith("/node_modules/") ? norm.matchAll(PKG) : []) {
      const pkgPath = norm.slice(0, m.index + m[0].length);
      if (/\/node_modules\/@[^/]+$/.test(pkgPath)) {
        // A scope folder itself ("/node_modules/@mapbox"): keep it when a
        // production dependency lives in it, so its packages are judged one
        // by one. Dropping the folder dropped every scoped runtime package:
        // active-win could not load @mapbox/node-pre-gyp, so the packaged
        // app never saw the foreground window (no app time, no app-switch
        // screenshots), and obs-websocket-js lost @msgpack/msgpack.
        const inScope = pkgPath + "/";
        if (![...prodDepDirs].some((d) => d.startsWith(inScope))) return true;
      } else if (!prodDepDirs.has(pkgPath)) {
        return true; // a development or install-only library: drop
      }
    }
    return IGNORE.some((re) => re.test(filePath));
  };
}

function stripLocales(appDir) {
  const localesDir = path.join(appDir, "locales");
  if (!fs.existsSync(localesDir)) return null;
  let dropped = 0;
  let droppedBytes = 0;
  for (const f of fs.readdirSync(localesDir)) {
    if (KEEP_LOCALES.has(f)) continue;
    const p = path.join(localesDir, f);
    droppedBytes += fs.statSync(p).size;
    fs.unlinkSync(p);
    dropped++;
  }
  return { dropped, mb: (droppedBytes / (1024 * 1024)).toFixed(1) };
}

async function main() {
  const { packager } = require("@electron/packager");
  console.log("[1/3] Reading which libraries ship (shipped-deps.js)...");
  const prodDeps = getProdDepDirs();
  console.log(`    ${prodDeps.size} package(s) ship`);

  console.log("[2/3] Running electron-packager (the other libraries are ignored)...");
  const out = await packager({
    dir: PROJECT_DIR,
    name: "Process Discovery Tracker",
    platform: "win32",
    arch: "x64",
    overwrite: true,
    out: OUT_DIR,
    prune: false,
    ignore: buildIgnore(prodDeps),
    /* shared/tracker-icon.ico ships multi-resolution PNG-compressed
       entries at 16/32/48/64/128/256. Setting it via `icon:` makes
       electron-packager embed it into Process Discovery Tracker.exe
       so taskbar / alt-tab / start menu / window chrome all show the
       brand square rather than the default Electron diamond. The tray
       still loads tray-icon.png at runtime (also brand-derived). */
    icon: path.join(PROJECT_DIR, "..", "shared", "tracker-icon.ico"),
    extraResource: [
      path.join(PROJECT_DIR, "tray-icon.png"),
      path.join(PROJECT_DIR, "recorder", "publish"),
    ],
  });

  console.log("[3/3] Stripping unused Chromium locales...");
  for (const appDir of out) {
    const r = stripLocales(appDir);
    if (r) console.log(`    ${appDir}: dropped ${r.dropped} locale(s), -${r.mb} MB`);
  }

  console.log("Wrote new app to:", out.join(", "));
}

module.exports = { buildIgnore };

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
