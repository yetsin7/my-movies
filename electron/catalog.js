/**
 * Groups movies into collections (Marvel, Tolkien…) and decides their viewing order.
 * Order comes from the number in the file or series-folder name, completed by the
 * order text file of each collection; a manual order saved by the user wins.
 */
const fs = require('fs');
const path = require('path');

const NUMBER = /^\s*(\d{1,3})\s*[.\-_)]\s*/;
const compare = (a, b) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
const leadingNumber = (name) => { const match = NUMBER.exec(name); return match ? Number(match[1]) : null; };
const words = (text) => new Set(
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]{3,}/g) || []
);

/** Reads "12. Title (2015)" lines; headings without a year are ignored. */
function parseOrderText(content) {
  return content.split(/\r?\n/).map((line) => {
    const match = /^\s*(\d{1,3})\.\s*(.+?)\s*\((\d{4})\)/.exec(line);
    return match && { number: Number(match[1]), title: match[2], year: match[3] };
  }).filter(Boolean);
}

function readOrderText(folder) {
  try {
    return fs.readdirSync(folder)
      .filter((name) => name.toLowerCase().endsWith('.txt'))
      .flatMap((name) => parseOrderText(fs.readFileSync(path.join(folder, name), 'utf8')));
  } catch {
    return [];
  }
}

/** Finds where a movie lives relative to the library folder that contains it. */
function locate(movie, folders) {
  const root = folders
    .filter((folder) => {
      const relative = path.relative(folder, movie.path);
      // Between two drives path.relative returns an absolute path instead of "..".
      return !relative.startsWith('..') && !path.isAbsolute(relative);
    })
    .sort((a, b) => b.length - a.length)[0];
  if (!root) return null;
  const dirs = path.relative(root, movie.path).split(path.sep).slice(0, -1);
  const nested = dirs.length > 0 && leadingNumber(dirs[0]) === null;
  const collection = nested ? dirs[0] : path.basename(root);
  const inside = nested ? dirs.slice(1) : dirs;
  const series = inside.find((dir) => leadingNumber(dir) !== null) || inside[0] || null;
  return {
    collection,
    folder: nested ? path.join(root, dirs[0]) : root,
    series,
    number: leadingNumber(series || path.basename(movie.path)),
    // Without the extension: otherwise "Cars.mp4" sorts after "Cars 2.mp4".
    sortName: path.relative(root, movie.path).replace(/\.[^.\\/]+$/, '').slice(nested ? dirs[0].length + 1 : 0)
  };
}

/** Matches by year plus either the same number or mostly the same title words. */
function matchEntry(movie, number, entries) {
  const name = path.basename(movie.path);
  const nameWords = words(name);
  return entries.find((entry) => {
    if (!name.includes(entry.year)) return false;
    if (number !== null) {
      return number === entry.number && [...words(entry.title)].some((word) => nameWords.has(word));
    }
    const titleWords = [...words(entry.title)];
    return titleWords.every((word) => nameWords.has(word));
  });
}

/** Titles listed in the order file that have no video in the collection. */
function missingEntries(entries, items) {
  const listed = new Map(entries.map((entry) => [entry.number, entry]));
  for (const { movie, at } of items) {
    if (at.number !== null) listed.delete(at.number);
    else {
      const entry = matchEntry(movie, null, [...listed.values()]);
      if (entry) listed.delete(entry.number);
    }
  }
  return [...listed.values()].sort((a, b) => a.number - b.number);
}

/** Applies a saved order; movies added later slot in after their automatic predecessor. */
function applyManualOrder(ids, saved) {
  if (!saved?.length) return ids;
  const result = saved.filter((id) => ids.includes(id));
  ids.forEach((id, index) => {
    if (result.includes(id)) return;
    result.splice(index ? result.indexOf(ids[index - 1]) + 1 : 0, 0, id);
  });
  return result;
}

/**
 * @returns {{collections: object[], info: Map<string, {collection: string, number: ?number}>}}
 */
function buildCatalog(movies, folders, savedOrder = {}) {
  const placed = movies.map((movie) => ({ movie, at: locate(movie, folders) })).filter((item) => item.at);
  const texts = new Map();
  for (const { at } of placed) {
    if (!texts.has(at.collection)) texts.set(at.collection, readOrderText(at.folder));
  }
  // Loose files listed in another collection's order file belong to that collection.
  for (const { movie, at } of placed) {
    if (texts.get(at.collection)?.length) {
      at.number ??= matchEntry(movie, null, texts.get(at.collection))?.number ?? null;
      continue;
    }
    for (const [name, entries] of texts) {
      const entry = entries.length && matchEntry(movie, at.number, entries);
      if (!entry) continue;
      at.collection = name;
      at.number = entry.number;
      break;
    }
  }

  const groups = new Map();
  for (const item of placed) {
    if (!groups.has(item.at.collection)) groups.set(item.at.collection, []);
    groups.get(item.at.collection).push(item);
  }
  const info = new Map();
  const collections = [...groups].map(([name, items]) => {
    items.sort((a, b) => (a.at.number ?? 9999) - (b.at.number ?? 9999) || compare(a.at.sortName, b.at.sortName));
    for (const { movie, at } of items) info.set(movie.id, { collection: name, number: at.number, series: at.series });
    return {
      name,
      ordered: items.some((item) => item.at.number !== null),
      manual: Boolean(savedOrder[name]?.length),
      total: (texts.get(name) || []).length,
      missing: missingEntries(texts.get(name) || [], items),
      ids: applyManualOrder(items.map((item) => item.movie.id), savedOrder[name])
    };
  });
  collections.sort((a, b) => Number(b.ordered) - Number(a.ordered) || compare(a.name, b.name));
  return { collections, info };
}

module.exports = { buildCatalog, parseOrderText };
