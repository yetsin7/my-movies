const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, dialog, ipcMain, nativeImage, shell } = require('electron');
const { Library } = require('./library');
const { createAudioStreamServer } = require('./audio-stream');
const { buildCatalog } = require('./catalog');
const { findHighlight } = require('./highlight');
const { VIDEO_EXTENSIONS, createAudioCompatibleCopy, defaultAudioTrack, needsAudioTranscode } = require('./media-probe');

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
let audioCacheDir;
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
    if (movie) mainWindow?.webContents.send('player:open-external', publicMovie(movie));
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
    collections,
    movies: library.state.movies.map((movie) => ({ ...publicMovie(movie), ...info.get(movie.id) }))
  };
}

// Analysing a whole soundtrack takes a while: one movie at a time, remembered in library.json.
let highlightQueue = Promise.resolve();

async function highlightFor(id) {
  const movie = library.find(id);
  if (!movie) return null;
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

// Scans without blocking the IPC reply; the UI follows progress and library:updated events.
function scanInBackground() {
  mainWindow?.webContents.send('library:scan-progress', { done: 0, total: 0 });
  library.scan()
    .catch((error) => console.error('Library scan failed:', error))
    .finally(() => {
      sendLibraryUpdate();
      sendScanComplete();
    });
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 920,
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
      sandbox: false
    }
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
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
  audioCacheDir = path.join(userData, 'audio-cache');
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
    onProgress: (payload) => mainWindow?.webContents.send('library:scan-progress', payload),
    onUpdate: scheduleLibraryUpdate
  });

  await library.load();
  await createWindow();

  if (library.state.folders.length && !library.state.movies.length) {
    scanInBackground();
  }
});

app.on('will-quit', () => audioStream?.stop());

app.on('window-all-closed',() => {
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

  const merged = [...new Set([...(library.state.folders || []), ...result.filePaths])];
  await library.setFolders(merged);
  scanInBackground();
  return publicState();
});

ipcMain.handle('library:rescan', () => {
  scanInBackground();
  return publicState();
});

ipcMain.handle('library:remove-folder', async (_event, folder) => {
  if (typeof folder === 'string' && folder) await library.removeFolder(folder);
  return publicState();
});

ipcMain.handle('movie:highlight', (_event, id) => highlightFor(id));

ipcMain.handle('movie:set-highlight', async (_event, id, seconds) => {
  if (!library.state.movies.some((movie) => movie.id === id)) return null;
  const value = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : null;
  await library.setHighlight(id, value);
  return value;
});

ipcMain.handle('library:set-order', async (_event, name, ids) => {
  if (typeof name === 'string' && Array.isArray(ids)) await library.setOrder(name, ids);
  return publicState();
});

ipcMain.handle('movie:info', async (_event, id) => publicMovie(await library.findForPlayback(id)));

ipcMain.handle('movie:audio-stream-url', (_event, id, trackIndex, startSeconds) => {
  const movie = typeof id === 'string' && /^[a-f0-9]{40}$/.test(id) ? library.find(id) : null;
  if (!movie) throw new Error('La película ya no está en la biblioteca.');
  if (!Number.isInteger(trackIndex) || trackIndex < 0 || trackIndex >= (movie.streams?.audio?.length || 0)) {
    throw new Error('Pista de audio no válida.');
  }
  return audioStream.urlFor(id, trackIndex, Number(startSeconds) || 0);
});

ipcMain.handle('movie:audio-compatible',async (_event, id, trackIndex) => {
  if (typeof id !== 'string' || !/^[a-f0-9]{40}$/.test(id)) {
    throw new Error('Identificador de película no válido.');
  }
  const movie = library.find(id);
  if (!movie) throw new Error('La película ya no está en la biblioteca.');
  if (!needsAudioTranscode(movie)) throw new Error('Esta película no requiere conversión de audio.');
  return asFileUrl(await createAudioCompatibleCopy(movie, trackIndex, audioCacheDir, ffmpegPath));
});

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
