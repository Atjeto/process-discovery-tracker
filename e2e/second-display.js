"use strict";
/*
 * second-display.js: preloaded into the viewer a test launches (Electron's -r,
 * throwaway-profile.js), so its windows open on the second monitor and leave
 * the main one to whoever works there. With one monitor (CI) nothing changes.
 * A window that opens beside another one is on its monitor already.
 */

const { app } = require("electron");

app.on("browser-window-created", (_e, win) => {
  const { screen } = require("electron");   // only usable once the app is ready
  const main = screen.getPrimaryDisplay();
  const other = screen.getAllDisplays().find((d) => d.id !== main.id);
  if (!other || screen.getDisplayMatching(win.getBounds()).id !== main.id) return;
  win.setPosition(other.workArea.x + 20, other.workArea.y + 20);
});
