/**
 * Finds the most intense moment of a movie (loudest sustained audio, which in films
 * usually means an action scene) so the home screen can preview it.
 */
const { execFile } = require('child_process');

const WINDOW_SECONDS = 30;

/** Loudness in dB for each second between start and start+length. */
function loudnessPerSecond(ffmpegPath, filePath, start, length) {
  const filter = 'aresample=8000,asetnsamples=8000,astats=metadata=1:reset=1,'
    + 'ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-';
  const args = ['-v', 'error', '-ss', String(start), '-t', String(length), '-i', filePath,
    '-map', '0:a:0', '-vn', '-sn', '-ac', '1', '-af', filter, '-f', 'null', '-'];
  return new Promise((resolve, reject) => {
    execFile(ffmpegPath, args, { maxBuffer: 64 * 1024 * 1024, windowsHide: true, timeout: 600000 },
      (error, stdout) => {
        if (error) return reject(error);
        resolve([...stdout.matchAll(/RMS_level=(\S+)/g)].map((match) => {
          const value = Number(match[1]);
          return Number.isFinite(value) ? value : -90;
        }));
      });
  });
}

/** Start index of the window with the highest average. */
function loudestWindow(levels, size) {
  let sum = 0;
  let best = -Infinity;
  let bestStart = 0;
  levels.forEach((level, index) => {
    sum += level;
    if (index >= size) sum -= levels[index - size];
    if (index >= size - 1 && sum > best) {
      best = sum;
      bestStart = index - size + 1;
    }
  });
  return bestStart;
}

/**
 * Skips the opening logos and the end credits, where loud music would win.
 * @returns {Promise<number>} Second where the preview should start.
 */
async function findHighlight(ffmpegPath, filePath, duration) {
  const start = Math.floor((duration || 0) * 0.12);
  const length = Math.floor((duration || 0) * 0.76);
  if (length <= WINDOW_SECONDS) return start;
  const levels = await loudnessPerSecond(ffmpegPath, filePath, start, length);
  return start + loudestWindow(levels, WINDOW_SECONDS);
}

module.exports = { findHighlight, loudestWindow, WINDOW_SECONDS };
