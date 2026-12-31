/** Notices videos and subtitles added, changed or removed in the library folders. */
const fs = require('fs');
const path = require('path');
const { VIDEO_EXTENSIONS, SUBTITLE_EXTENSIONS } = require('./media-probe');

// Long enough for a file being copied to go quiet, so it is not analysed over and over half-written.
const QUIET_MS = 10000;

function relevant(name) {
  if (!name) return true;
  const extension = path.extname(String(name)).toLowerCase();
  // No extension: usually a folder that was moved or renamed.
  return !extension || VIDEO_EXTENSIONS.has(extension) || SUBTITLE_EXTENSIONS.has(extension);
}

function createFolderWatcher(onChange, quietMs = QUIET_MS) {
  const watchers = new Map();
  let timer = null;

  function notice(name) {
    if (!relevant(name)) return;
    clearTimeout(timer);
    timer = setTimeout(onChange, quietMs);
  }

  function forget(folder) {
    watchers.get(folder)?.close();
    watchers.delete(folder);
  }

  return {
    /** Watches exactly these folders; one that cannot be watched is simply left to manual scans. */
    watch(folders) {
      for (const folder of [...watchers.keys()]) if (!folders.includes(folder)) forget(folder);
      for (const folder of folders) {
        if (watchers.has(folder)) continue;
        try {
          const watcher = fs.watch(folder, { recursive: true }, (_event, name) => notice(name));
          watcher.on('error', () => forget(folder));
          watchers.set(folder, watcher);
        } catch (error) {
          console.warn('Cannot watch', folder, error.message);
        }
      }
    },
    close() {
      clearTimeout(timer);
      for (const folder of [...watchers.keys()]) forget(folder);
    }
  };
}

module.exports = { createFolderWatcher, relevant };
