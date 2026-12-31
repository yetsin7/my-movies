/**
 * Crash-safe JSON file: every save goes to a temporary file that then replaces the real one,
 * saves never overlap, and the last good copy is kept as ".bak".
 */
const fsp = require('fs').promises;
const path = require('path');

const RENAME_ATTEMPTS = 6;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** On Windows an antivirus can hold the file for an instant: retry before giving up. */
async function replaceFile(from, to) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fsp.rename(from, to);
    } catch (error) {
      if (attempt >= RENAME_ATTEMPTS) throw error;
      await wait(40 * attempt);
    }
  }
}

function parseObject(raw) {
  const value = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SyntaxError('Unexpected content');
  return value;
}

class JsonStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.backupPath = filePath + '.bak';
    this.writing = null;
    this.pending = null;
  }

  /** @returns {Promise<object|null>} Saved data, the backup if the file is damaged, or null. */
  async load() {
    try {
      const data = parseObject(await fsp.readFile(this.filePath, 'utf8'));
      await fsp.copyFile(this.filePath, this.backupPath).catch(() => {});
      return data;
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.error('Damaged data file, using the backup:', error.message);
        // Keep the damaged file for inspection: the next save must not be the one that destroys it.
        await fsp.rename(this.filePath, this.filePath + '.damaged').catch(() => {});
      }
    }
    try {
      return parseObject(await fsp.readFile(this.backupPath, 'utf8'));
    } catch {
      return null;
    }
  }

  /** Saves requested during a write are merged into one more write with the latest data. */
  save(data) {
    this.pending = data;
    this.writing ??= this.drain().finally(() => { this.writing = null; });
    return this.writing;
  }

  async drain() {
    await fsp.mkdir(path.dirname(this.filePath), { recursive: true });
    const temporary = this.filePath + '.tmp';
    while (this.pending) {
      const content = JSON.stringify(this.pending, null, 2);
      this.pending = null;
      await fsp.writeFile(temporary, content, 'utf8');
      await replaceFile(temporary, this.filePath);
    }
  }

  /** Resolves once nothing is left to write. */
  async flush() {
    await this.writing;
  }
}

module.exports = { JsonStore };
