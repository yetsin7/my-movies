const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const {
  VIDEO_EXTENSIONS,
  FRAME_VERSION,
  resolveTitle,
  detectYear,
  probe,
  generateFrames,
  prepareSubtitles
} = require('./media-probe');
const { subtitleKey } = require('./subtitle-probe');
const { JsonStore } = require('./storage');
const { isEpisode, seriesKey } = require('./episodes');

// Raised when the title rules change, so saved titles are read again from the file.
const TITLE_VERSION = 2;
const SKIPPED_FOLDERS = new Set(['$recycle.bin', 'system volume information']);

/**
 * Generates a consistent SHA-1 hash from input string.
 * @param {string} input String to hash.
 * @returns {string} Hexadecimal hash.
 */
function hash(input) {
  return crypto.createHash('sha1').update(input).digest('hex');
}

/**
 * Asynchronously walks a directory tree and collects all matching video files.
 * @param {string} root Base folder path.
 * @returns {Promise<string[]>} List of absolute video file paths.
 */
async function walk(root) {
  const results = [];
  const queue = [root];
  while (queue.length) {
    const current = queue.shift();
    let entries = [];
    try {
      entries = await fsp.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (SKIPPED_FOLDERS.has(entry.name.toLowerCase())) continue;
        queue.push(full);
      } else if (entry.isFile() && VIDEO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        results.push(full);
      }
    }
  }
  return results;
}

/**
 * Normalizes a path for case-insensitive comparison (Windows file systems).
 * @param {string} value Path to normalize.
 * @returns {string} Absolute lowercase path.
 */
function normalizePath(value) {
  return path.resolve(value).toLowerCase();
}

/**
 * Tells whether a file lives inside any of the given folders.
 * @param {string} file Absolute file path.
 * @param {string[]} folders Folder paths.
 * @returns {boolean} True when at least one folder contains the file.
 */
function isInsideAny(file, folders) {
  const target = normalizePath(file);
  return folders.some((folder) => {
    const root = normalizePath(folder);
    return target === root || target.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
  });
}

/**
 * Manages the movie library state, folder discovery, and video indexing.
 */
class Library {
  /**
   * Initializes the Library manager instance.
   * @param {object} options Configuration options.
   * @param {string} options.configPath Path to library.json storage.
   * @param {string} options.cacheDir Directory path for generated previews.
   * @param {string} options.ffmpegPath Path to ffmpeg binary.
   * @param {string} options.ffprobePath Path to ffprobe binary.
   * @param {Function} [options.onProgress] Scan progress callback.
   * @param {Function} [options.onUpdate] Called whenever the movie list changes during a scan.
   * @param {Function} [options.onSubtitles] Called with a movie when its subtitles become available.
   */
  constructor({ configPath, cacheDir, ffmpegPath, ffprobePath, onProgress, onUpdate, onSubtitles } = {}) {
    this.store = new JsonStore(configPath);
    this.offlineFolders = [];
    this.cacheDir = cacheDir;
    this.ffmpegPath = ffmpegPath || 'ffmpeg';
    this.ffprobePath = ffprobePath || 'ffprobe';
    this.onProgress = onProgress || (() => {});
    this.onUpdate = onUpdate || (() => {});
    this.scanPromise = null;
    this.rescanQueued = false;
    this.onSubtitles = onSubtitles || (() => {});
    this.subtitleJobs = new Map();
    this.external = new Map();
    this.state = {
      folders: [],
      movies: [],
      favorites: {},
      progress: {}
    };
  }

  /**
   * Loads persisted library configuration and movie metadata from disk.
   * @returns {Promise<object>} Current library state.
   */
  async load() {
    const saved = await this.store.load();
    if (saved) this.state = { ...this.state, ...saved };
    for (const key of ['folders', 'movies']) if (!Array.isArray(this.state[key])) this.state[key] = [];
    for (const key of ['favorites', 'progress']) this.state[key] ||= {};
    return this.state;
  }

  /**
   * Saves current library configuration and movie list to disk.
   * @returns {Promise<void>}
   */
  async save() {
    await this.store.save(this.state);
  }

  /**
   * Updates configured video library folders and persists them. Does not scan;
   * call scan() afterwards so the caller decides whether to wait for it.
   * @param {string[]} folders Array of directory paths.
   * @returns {Promise<object>} Updated library state.
   */
  async setFolders(folders) {
    this.state.folders = [...new Set(folders)];
    await this.save();
    return this.state;
  }

  /**
   * Removes a folder from the library and drops the movies only it provided.
   * Files on disk are never touched; favorites and progress are kept in case
   * the folder is added again.
   * @param {string} folder Folder path as stored in state.folders.
   * @returns {Promise<object>} Updated library state.
   */
  async removeFolder(folder) {
    const target = normalizePath(folder);
    this.state.folders = this.state.folders.filter((item) => normalizePath(item) !== target);
    this.state.movies = this.state.movies.filter((movie) => isInsideAny(movie.path, this.state.folders));
    // A scan already walking the removed folder could re-add its movies; queue a pass that prunes them.
    if (this.scanPromise) this.rescanQueued = true;
    await this.save();
    this.onUpdate();
    return this.state;
  }

  /**
   * Scans configured folders without overlapping runs. A request made while a
   * scan is running queues one more pass so newly added folders are not missed.
   * @returns {Promise<object>} Library state once all queued passes finish.
   */
  scan() {
    if (this.scanPromise) {
      this.rescanQueued = true;
      return this.scanPromise;
    }
    this.scanPromise = (async () => {
      try {
        do {
          this.rescanQueued = false;
          await this.runScan();
        } while (this.rescanQueued);
        return this.state;
      } finally {
        this.scanPromise = null;
      }
    })();
    return this.scanPromise;
  }

  /**
   * Inserts or replaces a movie and keeps the list sorted by newest first.
   * @param {object} movie Movie to store.
   */
  upsertMovie(movie) {
    // The user may have changed these while the file was being analysed.
    movie.favorite = Boolean(this.state.favorites[movie.id]);
    movie.progress = this.state.progress[movie.id] || null;
    const index = this.state.movies.findIndex((m) => m.id === movie.id);
    // Subtitles prepared for playback while the frames were being generated.
    const stored = this.state.movies[index];
    if (!movie.playableSubtitles && stored?.playableSubtitles) {
      Object.assign(movie, { playableSubtitles: stored.playableSubtitles, subtitleKey: stored.subtitleKey });
    }
    if (index >= 0) this.state.movies[index] = movie;
    else this.state.movies.push(movie);
    this.state.movies.sort((a, b) => b.modifiedAt - a.modifiedAt);
  }

  /** Metadata of one video file, without frames or subtitles. */
  async describe(filePath, stat, id) {
    const info = await probe(filePath, this.ffprobePath);
    const title = resolveTitle(info.tags?.title, filePath);
    return {
      id,
      path: filePath,
      title,
      titleVersion: TITLE_VERSION,
      filename: path.basename(filePath),
      folder: path.dirname(filePath),
      extension: path.extname(filePath).toLowerCase(),
      modifiedAt: stat.mtimeMs,
      fileSizeOnDisk: stat.size,
      duration: info.duration,
      size: info.size || stat.size,
      bitrate: info.bitrate,
      format: info.format,
      streams: info.streams,
      hdr: info.hdr,
      // A file still being copied or downloaded has no readable video yet.
      unreadable: (!info.streams.video.length && !info.toolMissing) || Boolean(info.truncated),
      year: detectYear(title, path.basename(filePath)),
      favorite: Boolean(this.state.favorites[id]),
      progress: this.state.progress[id] || null,
      frames: [],
      pending: false
    };
  }

  /** Frames and subtitles belong to one exact file: a replaced video must not show the old ones. */
  async refreshCache(id, stat) {
    const folder = path.join(this.cacheDir, id);
    const stampFile = path.join(folder, 'source.txt');
    const stamp = stat.size + ':' + Math.floor(stat.mtimeMs);
    const saved = await fsp.readFile(stampFile, 'utf8').catch(() => null);
    if (saved === stamp) return;
    // Caches made before the stamp existed are valid when they are newer than the video.
    const frame = saved === null ? await fsp.stat(path.join(folder, 'best-0.jpg')).catch(() => null) : null;
    if (!frame || frame.mtimeMs < stat.mtimeMs) await fsp.rm(folder, { recursive: true, force: true });
    await fsp.mkdir(folder, { recursive: true });
    await fsp.writeFile(stampFile, stamp, 'utf8');
  }

  /**
   * Brings one file up to date, reusing whatever is still valid.
   * @returns {Promise<{movie: object, cached: boolean}|null>} Null when there is nothing to show.
   */
  async analyse(filePath, previous) {
    const stat = await fsp.stat(filePath).catch(() => null);
    if (!stat?.size) return null;
    const id = hash(filePath.toLowerCase());
    const sameFile = previous?.titleVersion === TITLE_VERSION &&
      Number(previous.modifiedAt) === Number(stat.mtimeMs) &&
      Number(previous.fileSizeOnDisk || previous.size || 0) === Number(stat.size);
    if (sameFile && previous.unreadable) return { movie: previous, cached: true };
    const unchanged = sameFile && previous.streams?.video?.length;
    const movie = unchanged ? { ...previous } : await this.describe(filePath, stat, id);
    if (movie.unreadable) return { movie, cached: false };

    let cached = Boolean(unchanged);
    if (!unchanged) await this.refreshCache(id, stat);
    if (!movie.frames?.length || movie.framesVersion !== FRAME_VERSION) {
      movie.frames = await generateFrames(movie, this.cacheDir, this.ffmpegPath, 5);
      movie.framesVersion = FRAME_VERSION;
      cached = false;
    }
    return { movie, cached };
  }

  /** What the file name alone tells: enough to list, order and play a video before analysing it. */
  outline(filePath, modifiedAt = 0) {
    const id = hash(filePath.toLowerCase());
    const title = resolveTitle(null, filePath);
    return {
      id,
      path: filePath,
      title,
      filename: path.basename(filePath),
      folder: path.dirname(filePath),
      extension: path.extname(filePath).toLowerCase(),
      modifiedAt,
      duration: 0,
      streams: { video: [], audio: [], subtitles: [] },
      year: detectYear(title, path.basename(filePath)),
      favorite: Boolean(this.state.favorites[id]),
      progress: this.state.progress[id] || null,
      frames: [],
      pending: true
    };
  }

  /**
   * Prepares the subtitles of a movie when they are missing or their files changed. Embedded ones
   * require reading the whole video, so callers never make playback wait for this.
   * @returns {Promise<boolean>} True when the movie got new subtitles.
   */
  updateSubtitles(id) {
    const running = this.subtitleJobs.get(id);
    if (running) return running;
    const job = (async () => {
      const source = this.find(id);
      if (!source?.streams?.video?.length || source.unreadable) return false;
      const key = await subtitleKey(source.path);
      if (source.playableSubtitles && source.subtitleKey === key) return false;
      const playableSubtitles = await prepareSubtitles(source, this.cacheDir, this.ffmpegPath);
      // The entry may have been replaced or analysed again meanwhile.
      const movie = this.find(id);
      if (!movie) return false;
      Object.assign(movie, { playableSubtitles, subtitleKey: key });
      this.onSubtitles(movie);
      return true;
    })().finally(() => this.subtitleJobs.delete(id));
    this.subtitleJobs.set(id, job);
    return job;
  }

  /**
   * Walks configured folders, extracts metadata, frames, and subtitles, and
   * publishes each movie as soon as it is ready.
   * @returns {Promise<object>} Updated library state with sorted movies.
   */
  async runScan() {
    const all = [];
    const offline = [];
    for (const folder of this.state.folders) {
      const reachable = await fsp.readdir(folder).then(() => true, () => false);
      if (reachable) all.push(...await walk(folder));
      else offline.push(folder);
    }
    this.offlineFolders = offline;
    const unique = [...new Map(all.map((filePath) => [filePath.toLowerCase(), filePath])).values()];
    // In viewing order, so the first films of a saga are also the first ones ready.
    unique.sort((a, b) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' }));
    const previous = new Map(this.state.movies.map((movie) => [movie.path.toLowerCase(), movie]));
    const found = new Set(unique.map((filePath) => filePath.toLowerCase()));
    // Drop entries whose file is gone. A disconnected drive is not a deletion: its movies stay.
    this.state.movies = this.state.movies.filter((movie) =>
      found.has(movie.path.toLowerCase()) || isInsideAny(movie.path, offline));
    // Everything shows up at once and can already be played; the analysis fills in the rest.
    for (const filePath of unique) {
      if (previous.has(filePath.toLowerCase())) continue;
      const stat = await fsp.stat(filePath).catch(() => null);
      if (stat?.size) this.state.movies.push(this.outline(filePath, stat.mtimeMs));
    }
    this.state.movies.sort((a, b) => b.modifiedAt - a.modifiedAt);
    let done = 0;
    let analysed = 0;
    this.onProgress({ done, total: unique.length });
    this.onUpdate();

    for (const filePath of unique) {
      // One damaged video or a full disk must not stop the rest of the library.
      const result = await this.analyse(filePath, previous.get(filePath.toLowerCase())).catch((error) => {
        console.error('Could not analyse', filePath, error.message);
        return null;
      });
      done += 1;
      if (!result) {
        this.state.movies = this.state.movies.filter((movie) => !movie.pending || movie.path !== filePath);
        continue;
      }
      this.onProgress({ done, total: unique.length, title: result.movie.title, cached: result.cached });
      if (result.cached) continue;
      this.upsertMovie(result.movie);
      this.onUpdate();
      analysed += 1;
      if (analysed % 10 === 0) await this.save();
    }
    await this.save();

    // Last, because it reads each video from end to end.
    for (const { id } of [...this.state.movies]) {
      if (await this.updateSubtitles(id).catch(() => false)) {
        this.onUpdate();
        await this.save();
      }
    }
    return this.state;
  }

  /**
   * Finds a movie in memory by its unique hash ID.
   * @param {string} id Unique movie hash.
   * @returns {object|null} Movie object if found.
   */
  find(id) {
    return this.state.movies.find((movie) => movie.id === id) || this.external.get(id) || null;
  }

  /**
   * Refreshes entries saved by an earlier scanner that lost their stream metadata.
   * Playback can recover without a full library scan.
   */
  async findForPlayback(id) {
    const movie = this.find(id);
    if (!movie || movie.streams?.video?.length) return movie;
    return await this.openExternal(movie.path) || movie;
  }

  /**
   * Prepares a single video opened from outside the library (Explorer's
   * "Open with", drag onto the exe, command line). It is played and its
   * progress is remembered, but it is not added to the library or its folders.
   * @param {string} filePath Absolute path of the video.
   * @returns {Promise<object|null>} Movie ready to play, or null if unreadable.
   */
  async openExternal(filePath) {
    const resolved = path.resolve(filePath);
    const stat = await fsp.stat(resolved).catch(() => null);
    if (!stat || !stat.isFile() || !VIDEO_EXTENSIONS.has(path.extname(resolved).toLowerCase())) return null;

    const id = hash(resolved.toLowerCase());
    const known = this.state.movies.find((movie) => movie.id === id);
    if (known?.streams?.video?.length) return known;
    const opened = this.external.get(id);
    if (opened?.streams?.video?.length) return opened;

    const movie = await this.describe(resolved, stat, id);
    if (known && !movie.streams.video.length) return Object.assign(known, { unreadable: movie.unreadable, pending: false });
    await this.refreshCache(id, stat);
    const libraryEntry = this.state.movies.find((entry) => entry.id === id);
    if (libraryEntry) {
      if (libraryEntry.streams?.video?.length) return libraryEntry;
      Object.assign(libraryEntry, movie, {
        favorite: Boolean(this.state.favorites[id]),
        progress: this.state.progress[id] || null
      });
      return libraryEntry;
    }
    this.external.set(id, movie);
    return movie;
  }

  /**
   * Videos sharing the folder of one opened from outside the library, itself included, so that
   * "next" and "previous" also work for it.
   * @param {object} movie Movie returned by openExternal.
   * @returns {Promise<object[]>} Library entries or outlines.
   */
  async folderMates(movie) {
    const names = await fsp.readdir(movie.folder).catch(() => []);
    return names.filter((name) => !name.startsWith('.') && VIDEO_EXTENSIONS.has(path.extname(name).toLowerCase())).map((name) => {
      const filePath = path.join(movie.folder, name);
      const id = hash(filePath.toLowerCase());
      if (!this.find(id)) this.external.set(id, this.outline(filePath));
      return this.find(id);
    });
  }

  /**
   * Saves the viewing order chosen for a collection; an empty list restores the automatic one.
   * @param {string} name Collection name.
   * @param {string[]} ids Movie ids in viewing order.
   */
  async setOrder(name, ids) {
    const order = { ...this.state.order };
    if (ids.length) order[name] = ids.filter((id) => typeof id === 'string');
    else delete order[name];
    this.state.order = order;
    await this.save();
  }

  /**
   * Stores where the home preview of a movie starts; null forgets it so it is analysed again.
   * @param {string} id Unique movie hash.
   * @param {number|null} seconds Start of the preview.
   */
  async setHighlight(id, seconds) {
    const highlights = { ...this.state.highlights };
    if (seconds === null) delete highlights[id];
    else highlights[id] = seconds;
    this.state.highlights = highlights;
    await this.save();
  }

  /** Intro of a movie; episodes also share the latest one saved in their series. */
  findIntro(movie) {
    return this.state.intros?.[movie.id]
      || (isEpisode(movie) && this.state.intros?.[seriesKey(movie)]) || null;
  }

  /**
   * Stores the intro range for a movie and its series; null removes both.
   * @param {object} movie Movie the range was marked on.
   * @param {{start: number, end: number}|null} range Seconds.
   */
  async setIntro(movie, range) {
    const intros = { ...this.state.intros };
    // A film's intro must never apply to its neighbours: it could skip dialogue.
    for (const key of isEpisode(movie) ? [movie.id, seriesKey(movie)] : [movie.id]) {
      if (range) intros[key] = range;
      else delete intros[key];
    }
    this.state.intros = intros;
    await this.save();
  }

  /**
   * Toggles the favorite status for a movie.
   * @param {string} id Unique movie hash.
   * @returns {Promise<boolean>} New favorite state.
   */
  async toggleFavorite(id) {
    this.state.favorites[id] = !this.state.favorites[id];
    const movie = this.find(id);
    if (movie) movie.favorite = this.state.favorites[id];
    await this.save();
    return Boolean(this.state.favorites[id]);
  }

  /**
   * Marks a movie as watched, or forgets its progress so it leaves "continue watching".
   * @param {string} id Unique movie hash.
   * @param {boolean} watched New state.
   * @returns {Promise<object|null>} Updated progress record.
   */
  async setWatched(id, watched) {
    const movie = this.find(id);
    if (!movie) return null;
    if (watched) return this.setProgress(id, movie.duration || 1, movie.duration || 1);
    delete this.state.progress[id];
    movie.progress = null;
    await this.save();
    return null;
  }

  /**
   * Records playback timestamp progress for resuming.
   * @param {string} id Unique movie hash.
   * @param {number} seconds Current playback position in seconds.
   * @param {number} duration Total movie duration in seconds.
   * @returns {Promise<object>} Updated progress record.
   */
  async setProgress(id, seconds, duration) {
    this.state.progress[id] = {
      seconds: Number(seconds || 0),
      duration: Number(duration || 0),
      updatedAt: Date.now()
    };
    const movie = this.find(id);
    if (movie) movie.progress = this.state.progress[id];
    await this.save();
    return this.state.progress[id];
  }
}

module.exports = { Library };
