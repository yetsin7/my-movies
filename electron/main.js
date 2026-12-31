const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');
const { app, BrowserWindow, dialog, ipcMain, nativeImage, powerSaveBlocker, screen, shell } = require('electron');
const { Library } = require('./library');
const { createAudioStreamServer } = require('./audio-stream');
const { buildCatalog } = require('./catalog');
const { findHighlight } = require('./highlight');
const { chapterIntro } = require('./intro');
const { isEpisode } = require('./episodes');
const { createFolderWatcher } = require('./folder-watcher');
const { VIDEO_EXTENSIONS, defaultAudioTrack, needsAudioTranscode } = require('./media-probe');

const APP_ID = 'com.mau.movies';
const WINDOW_ICON = path.join(__dirname, '..', 'src', 'assets', 'icon.png');
const IS_MAC = process.platform === 'darwin';

// macOS draws its traffic-light buttons over the top-left corner (Windows draws its controls at the
// top-right, which styles.css already handles): shift the topbar and the player's close button clear of them.
const MAC_WINDOW_CSS = `
  .topbar{padding-left:max(4vw,92px)}
  .player-top{left:96px}
`;

let mainWindow;
let library;
let ffmpegPath;
let audioStream;

app.setAppUserModelId(APP_ID);

// Two instances would fight over the same Chromium cache and library.json.
const hasInstanceLock = app.requestSingleInstanceLock();
if (!hasInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    openFromArgs(argv);
  });
}

// A video handed to us by the OS ("Open with", double click, drag onto the exe).
let pendingOpenPath = null;

function videoPathFromArgs(argv) {
  return argv.slice(app.isPackaged ? 1 : 2).find((arg) =>
    !arg.startsWith('-') && VIDEO_EXTENSIONS.has(path.extname(arg).toLowerCase()) && fs.existsSync(arg)
  ) || null;
}

async function openFromArgs(argv) {
  await openVideoPath(videoPathFromArgs(argv));
}

async function openVideoPath(filePath) {
  if (!filePath) return;
  // Window or library not ready yet: createWindow flushes this after load.
  if (!library || !mainWindow || mainWindow.webContents.isLoading()) {
    pendingOpenPath = filePath;
    return;
  }
  await sendExternalMovie(filePath);
}

// macOS hands "Open with" / double-click / Dock-drop files to the running app through this event, not through argv.
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (!VIDEO_EXTENSIONS.has(path.extname(filePath).toLowerCase()) || !fs.existsSync(filePath)) return;
  if (mainWindow) mainWindow.show();
  openVideoPath(filePath);
});

async function sendExternalMovie(filePath) {
  try {
    const movie = await library.openExternal(filePath);
    if (!movie) return;
    // Its folder becomes its collection: the library may not have it, or may still be scanning.
    const mates = await library.folderMates(movie);
    const { collections } = buildCatalog(mates, [movie.folder], library.state.order);
    const ordered = (collections[0]?.ids || []).map((id) => publicMovie(library.find(id)));
    mainWindow?.webContents.send('player:open-external', publicMovie(movie), ordered);
    library.updateSubtitles(movie.id).catch((error) => console.warn('Could not prepare subtitles:', error.message));
  } catch (error) {
    console.error('Could not open external video:', error);
  }
}

function getFfmpegPath() {
  try {
    const staticPkg = require('ffmpeg-static');
    if (staticPkg) return unpacked(staticPkg);
  } catch {}

  const defaultWinGet = path.join(
    process.env.LOCALAPPDATA || '',
    'Microsoft',
    'WinGet',
    'Links',
    'ffmpeg.exe'
  );
  if (fs.existsSync(defaultWinGet)) return defaultWinGet;
  return findMacBinary('ffmpeg') || 'ffmpeg';
}

function getFfprobePath() {
  try {
    const staticPkg = require('ffprobe-static');
    if (staticPkg && staticPkg.path) return unpacked(staticPkg.path);
  } catch {}

  const defaultWinGet = path.join(
    process.env.LOCALAPPDATA || '',
    'Microsoft',
    'WinGet',
    'Links',
    'ffprobe.exe'
  );
  if (fs.existsSync(defaultWinGet)) return defaultWinGet;
  return findMacBinary('ffprobe') || 'ffprobe';
}

// An app launched from Finder or the Dock does not inherit the shell PATH, so Homebrew and MacPorts
// binaries are invisible to a bare 'ffmpeg': look in their standard install folders instead.
function findMacBinary(name) {
  if (!IS_MAC) return null;
  return ['/opt/homebrew/bin', '/usr/local/bin', '/opt/local/bin']
    .map((dir) => path.join(dir, name))
    .find((candidate) => fs.existsSync(candidate)) || null;
}

function unpacked(binaryPath) {
  if (!binaryPath) return binaryPath;
  return app.isPackaged ? binaryPath.replace('app.asar', 'app.asar.unpacked') : binaryPath;
}

function asFileUrl(filePath) {
  return pathToFileURL(filePath).href;
}

function publicMovie(movie) {
  if (!movie) return null;
  return {
    ...movie,
    mediaUrl: asFileUrl(movie.path),
    requiresAudioTranscode: needsAudioTranscode(movie),
    defaultAudioTrack: defaultAudioTrack(movie),
    episode: isEpisode(movie),
    frames: (movie.frames || []).map(asFileUrl),
    playableSubtitles: (movie.playableSubtitles || []).map((sub) => ({
      ...sub,
      url: asFileUrl(sub.path)
    }))
  };
}

function publicState() {
  const { collections, info } = buildCatalog(library.state.movies, library.state.folders, library.state.order);
  return {
    folders: library.state.folders,
    offlineFolders: library.offlineFolders,
    collections,
    movies: library.state.movies.map((movie) => ({ ...publicMovie(movie), ...info.get(movie.id) }))
  };
}

// Analysing a whole soundtrack takes a while: one movie at a time, remembered in library.json.
let highlightQueue = Promise.resolve();

async function highlightFor(id) {
  const movie = library.find(id);
  if (!movie || movie.pending) return null;
  const saved = library.state.highlights?.[id];
  if (Number.isFinite(saved)) return saved;
  const task = highlightQueue.then(async () => {
    const start = await findHighlight(ffmpegPath, movie.path, movie.duration);
    // A scene picked by the user while the analysis was running wins.
    const picked = library.state.highlights?.[id];
    if (Number.isFinite(picked)) return picked;
    await library.setHighlight(id, start);
    return start;
  });
  highlightQueue = task.catch(() => {});
  return task.catch(() => Math.floor((movie.duration || 0) * 0.4));
}

function sendScanComplete() {
  mainWindow?.webContents.send('library:scan-progress', {
    done: library.state.movies.length,
    total: library.state.movies.length,
    complete: true
  });
}

let updateTimer = null;
const LIBRARY_UPDATE_INTERVAL_MS = 1200;

function sendLibraryUpdate() {
  clearTimeout(updateTimer);
  updateTimer = null;
  mainWindow?.webContents.send('library:updated', publicState());
}

// Throttled: the renderer rebuilds every row on each update, so batch bursts of new movies.
function scheduleLibraryUpdate() {
  if (!updateTimer) updateTimer = setTimeout(sendLibraryUpdate, LIBRARY_UPDATE_INTERVAL_MS);
}

// A quiet scan (startup, folder changes) only speaks up when it finds something new.
let quietScan = false;

function onScanProgress(payload) {
  if (quietScan && (payload.cached !== false)) return;
  mainWindow?.webContents.send('library:scan-progress', payload);
  quietScan = false;
}

// Scans without blocking the IPC reply; the UI follows progress and library:updated events.
function scanInBackground({ quiet = false } = {}) {
  // A silent check that joins a scan the user started must not hide its result.
  quietScan = quiet && (quietScan || !library.scanPromise);
  if (!quiet) mainWindow?.webContents.send('library:scan-progress', { done: 0, total: 0 });
  library.scan()
    .catch((error) => console.error('Library scan failed:', error))
    .finally(() => {
      sendLibraryUpdate();
      if (!quietScan) sendScanComplete();
    });
}

const folderWatcher = createFolderWatcher(() => scanInBackground({ quiet: true }));

async function addFolders(folders) {
  await library.setFolders([...(library.state.folders || []), ...folders]);
  folderWatcher.watch(library.state.folders);
  scanInBackground();
}

// ---- Window position ---------------------------------------------------------

const windowStatePath = () => path.join(app.getPath('userData'), 'window.json');

function savedWindowState() {
  try {
    const { bounds, maximized } = JSON.parse(fs.readFileSync(windowStatePath(), 'utf8'));
    const { workArea } = screen.getDisplayMatching(bounds);
    // The projector or second screen it was on may be gone.
    const visible = bounds.x < workArea.x + workArea.width - 100 && bounds.x + bounds.width > workArea.x + 100
      && bounds.y >= workArea.y - 20 && bounds.y < workArea.y + workArea.height - 100;
    return { bounds: visible ? bounds : {}, maximized: Boolean(maximized) };
  } catch {
    return { bounds: {}, maximized: false };
  }
}

function saveWindowState() {
  try {
    fs.writeFileSync(windowStatePath(), JSON.stringify({
      bounds: mainWindow.getNormalBounds(),
      maximized: mainWindow.isMaximized()
    }));
  } catch (error) {
    console.warn('Could not save the window position:', error.message);
  }
}

async function createWindow() {
  const saved = savedWindowState();
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 920,
    ...saved.bounds,
    minWidth: 1050,
    minHeight: 680,
    backgroundColor: '#090909',
    ...(IS_MAC
      ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 18 } }
      : {
          titleBarStyle: 'hidden',
          titleBarOverlay: {
            color: '#090909',
            symbolColor: '#f5f5f5',
            height: 42
          }
        }),
    show: false,
    icon: nativeImage.createFromPath(WINDOW_ICON),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  if (saved.maximized) mainWindow.maximize();
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('close', saveWindowState);
  mainWindow.on('closed', () => {
    mainWindow = null;
    keepScreenOn(false);
  });
  // The window only ever shows index.html: a file dropped on it must not replace the app.
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  if (IS_MAC) mainWindow.webContents.on('did-finish-load', () => mainWindow.webContents.insertCSS(MAC_WINDOW_CSS));
  await mainWindow.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
  if (pendingOpenPath) {
    const filePath = pendingOpenPath;
    pendingOpenPath = null;
    await sendExternalMovie(filePath);
  }
}

app.whenReady().then(async () => {
  if (!hasInstanceLock) return;
  // Keep a file that macOS already delivered through "open-file" before the app was ready.
  pendingOpenPath = videoPathFromArgs(process.argv) || pendingOpenPath;
  const userData = app.getPath('userData');
  ffmpegPath = getFfmpegPath();
  audioStream = createAudioStreamServer({
    findMovie: (id) => library?.find(id) || null,
    getFfmpegPath: () => ffmpegPath
  });
  await audioStream.start();
  library = new Library({
    configPath: path.join(userData, 'library.json'),
    cacheDir: path.join(userData, 'preview-cache'),
    ffmpegPath,
    ffprobePath: getFfprobePath(),
    onProgress: onScanProgress,
    onUpdate: scheduleLibraryUpdate,
    onSubtitles: (movie) => mainWindow?.webContents.send('player:subtitles', publicMovie(movie))
  });

  await library.load();
  await createWindow();

  if (library.state.folders.length) {
    folderWatcher.watch(library.state.folders);
    scanInBackground({ quiet: library.state.movies.length > 0 });
  }
});

// Let the last save (progress, favorites) reach the disk before leaving.
let saved = false;
app.on('before-quit', (event) => {
  if (saved || !library) return;
  event.preventDefault();
  Promise.race([library.store.flush(), new Promise((resolve) => setTimeout(resolve, 3000))])
    .catch((error) => console.error('Could not save on exit:', error))
    .finally(() => {
      saved = true;
      folderWatcher.close();
      app.quit();
    });
});

app.on('will-quit', () => audioStream?.stop());

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

ipcMain.handle('library:state', () => publicState());

ipcMain.handle('library:choose', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Selecciona carpetas con películas',
    properties: ['openDirectory', 'multiSelections']
  });
  if (result.canceled || !result.filePaths.length) return publicState();

  await addFolders(result.filePaths);
  return publicState();
});

ipcMain.handle('library:rescan', () => {
  scanInBackground();
  return publicState();
});

ipcMain.handle('library:remove-folder', async (_event, folder) => {
  if (typeof folder === 'string' && folder) await library.removeFolder(folder);
  folderWatcher.watch(library.state.folders);
  return publicState();
});

ipcMain.handle('movie:highlight', (_event, id) => highlightFor(id));

ipcMain.handle('movie:set-highlight', async (_event, id, seconds) => {
  if (!library.state.movies.some((movie) => movie.id === id)) return null;
  const value = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : null;
  await library.setHighlight(id, value);
  return value;
});

ipcMain.handle('movie:intro', async (_event, id) => {
  const movie = library.find(id);
  if (!movie) return null;
  const saved = library.findIntro(movie);
  if (saved) return saved;
  const chapter = await chapterIntro(library.ffprobePath, movie.path);
  return chapter && { ...chapter, source: 'chapter' };
});

ipcMain.handle('movie:set-intro', async (_event, id, range) => {
  const movie = library.find(id);
  if (!movie) return null;
  const valid = Number.isFinite(range?.start) && Number.isFinite(range?.end) && range.start >= 0 && range.end > range.start;
  const source = range?.source === 'learned' ? 'learned' : 'mark';
  // Something learned never replaces what the user marked by hand.
  if (valid && source === 'learned' && library.findIntro(movie)?.source === 'mark') return library.findIntro(movie);
  const value = valid ? { start: range.start, end: range.end, source } : null;
  await library.setIntro(movie, value);
  return value;
});

ipcMain.handle('library:set-order', async (_event, name, ids) => {
  if (typeof name === 'string' && Array.isArray(ids)) await library.setOrder(name, ids);
  return publicState();
});

ipcMain.handle('movie:info', async (_event, id) => {
  const movie = await library.findForPlayback(id);
  if (movie) library.updateSubtitles(id).catch((error) => console.warn('Could not prepare subtitles:', error.message));
  return publicMovie(movie);
});

ipcMain.handle('movie:audio-stream-url', (_event, id, trackIndex, startSeconds) => {
  const movie = typeof id === 'string' && /^[a-f0-9]{40}$/.test(id) ? library.find(id) : null;
  if (!movie) throw new Error('La película ya no está en la biblioteca.');
  if (!Number.isInteger(trackIndex) || trackIndex < 0 || trackIndex >= (movie.streams?.audio?.length || 0)) {
    throw new Error('Pista de audio no válida.');
  }
  return audioStream.urlFor(id, trackIndex, Number(startSeconds) || 0);
});

// Files and folders dropped on the window: folders join the library, a video plays right away.
ipcMain.handle('library:drop', async (_event, paths) => {
  const folders = [];
  let video = null;
  for (const item of Array.isArray(paths) ? paths : []) {
    if (typeof item !== 'string' || !path.isAbsolute(item)) continue;
    const stat = await fs.promises.stat(item).catch(() => null);
    if (stat?.isDirectory()) folders.push(item);
    else if (stat && !video && VIDEO_EXTENSIONS.has(path.extname(item).toLowerCase())) video = item;
  }
  if (folders.length) await addFolders(folders);
  if (video) await openVideoPath(video);
  return { folders: folders.length, video: Boolean(video) };
});

// Without FFmpeg nothing can be analysed: the interface explains it instead of showing empty cards.
ipcMain.handle('app:tools', async () => {
  const works = (binary) => new Promise((resolve) => {
    execFile(binary, ['-version'], { windowsHide: true, timeout: 15000 }, (error) => resolve(!error));
  });
  return (await works(ffmpegPath)) && works(library.ffprobePath);
});

let screenBlocker = null;

function keepScreenOn(active) {
  if (active && screenBlocker === null) screenBlocker = powerSaveBlocker.start('prevent-display-sleep');
  if (!active && screenBlocker !== null) {
    powerSaveBlocker.stop(screenBlocker);
    screenBlocker = null;
  }
}

ipcMain.on('player:playing', (_event, active) => keepScreenOn(Boolean(active)));

ipcMain.handle('movie:watched', (_event, id, watched) => library.setWatched(id, Boolean(watched)));

ipcMain.handle('movie:reveal', (_event, id) => {
  const movie = library.find(id);
  if (movie) shell.showItemInFolder(movie.path);
  return true;
});

ipcMain.handle('movie:favorite', async (_event, id) => {
  const favorite = await library.toggleFavorite(id);
  return { favorite };
});

ipcMain.handle('movie:progress', async (_event, { movieId, seconds, duration }) => {
  return library.setProgress(movieId, seconds, duration);
});
