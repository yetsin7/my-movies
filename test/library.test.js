const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Library } = require('../electron/library');
const { JsonStore } = require('../electron/storage');
const { cleanTitle, isTruncated } = require('../electron/media-probe');
const { decodeSubtitle, adjacentSubtitles } = require('../electron/subtitle-probe');
const { buildCatalog } = require('../electron/catalog');
const { isEpisode, seriesKey } = require('../electron/episodes');

async function tempDir(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'netplix-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('titles keep numbers that belong to them', () => {
  const cases = {
    '12. Ant-Man (2015).mp4': 'Ant-Man',
    '39. ⭐ Doctor Strange (2022).mp4': 'Doctor Strange',
    '46. Guardianes Especial (2022) 🆕.mp4': 'Guardianes Especial',
    '21 Jump Street (2012).mkv': '21 Jump Street',
    '1917 (2019).mkv': '1917',
    '300.mkv': '300',
    '01 Cars.mp4': 'Cars',
    'Guardianes de la Galaxia Vol. 3': 'Guardianes de la Galaxia Vol 3',
    'Mr. Nobody': 'Mr Nobody'
  };
  for (const [file, title] of Object.entries(cases)) assert.equal(cleanTitle(file), title);
});

test('overlapping saves leave the latest valid data', async (t) => {
  const file = path.join(await tempDir(t), 'library.json');
  const store = new JsonStore(file);
  const data = { count: 0 };
  await Promise.all(Array.from({ length: 50 }, () => { data.count += 1; return store.save(data); }));
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).count, 50);
});

test('a damaged library is recovered from the backup', async (t) => {
  const file = path.join(await tempDir(t), 'library.json');
  await new JsonStore(file).save({ folders: ['D:\\Cine'] });
  await new JsonStore(file).load();
  await fs.writeFile(file, '{"folders": ["D:');
  assert.deepEqual(await new JsonStore(file).load(), { folders: ['D:\\Cine'] });
  assert.ok(await fs.stat(file + '.damaged'));
});

test('a disconnected folder keeps its movies and a deleted file loses its entry', async (t) => {
  const dir = await tempDir(t);
  const online = path.join(dir, 'online');
  const offline = path.join(dir, 'offline');
  await fs.mkdir(online);
  const library = new Library({ configPath: path.join(dir, 'library.json'), cacheDir: path.join(dir, 'cache') });
  library.state.folders = [online, offline];
  library.state.movies = [
    { id: 'a', path: path.join(online, 'gone.mp4') },
    { id: 'b', path: path.join(offline, 'kept.mp4') }
  ];
  await library.scan();
  assert.deepEqual(library.state.movies.map((movie) => movie.id), ['b']);
  assert.deepEqual(library.offlineFolders, [offline]);
});

test('a new library is listed at once, before the slow analysis', async (t) => {
  const dir = await tempDir(t);
  const media = path.join(dir, 'Marvel');
  await fs.mkdir(media);
  for (const name of ['01. ⭐ Iron Man (2008).mkv', '2. The Incredible Hulk (2008) (opcional).mp4', '10. Guardianes (2014).mp4']) {
    await fs.writeFile(path.join(media, name), 'x');
  }
  let first = null;
  const library = new Library({
    configPath: path.join(dir, 'library.json'), cacheDir: path.join(dir, 'cache'), ffprobePath: 'missing', ffmpegPath: 'missing',
    onUpdate: () => { first ??= library.state.movies.map((movie) => ({ ...movie })); }
  });
  library.state.folders = [media];
  await library.scan();
  const { ids } = buildCatalog(first, [media]).collections[0];
  assert.deepEqual(ids.map((id) => first.find((movie) => movie.id === id).title), ['Iron Man', 'The Incredible Hulk', 'Guardianes']);
});

test('a video opened from outside knows the rest of its folder', async (t) => {
  const dir = await tempDir(t);
  for (const name of ['01. A.mkv', '2. B.mp4', 'notas.txt']) await fs.writeFile(path.join(dir, name), 'x');
  const library = new Library({ configPath: path.join(dir, 'library.json'), cacheDir: path.join(dir, 'cache'), ffprobePath: 'missing' });
  const movie = await library.openExternal(path.join(dir, '01. A.mkv'));
  assert.deepEqual((await library.folderMates(movie)).map((item) => item.title).sort(), ['A', 'B']);
});

test('favorites changed during the analysis are not lost', () => {
  const library = new Library({ configPath: 'unused.json' });
  library.state.favorites.a = true;
  library.state.progress.a = { seconds: 9, duration: 90 };
  library.upsertMovie({ id: 'a', modifiedAt: 1, favorite: false, progress: null });
  assert.equal(library.find('a').favorite, true);
  assert.equal(library.find('a').progress.seconds, 9);
});

test('Windows-1252 and UTF-8 subtitles are both readable', () => {
  assert.equal(decodeSubtitle(Buffer.from('¿Qué pasó, señor?', 'latin1')), '¿Qué pasó, señor?');
  assert.equal(decodeSubtitle(Buffer.from('¿Qué pasó, señor?', 'utf8')), '¿Qué pasó, señor?');
});

test('a movie does not take the subtitles of another with a longer number', async (t) => {
  const dir = await tempDir(t);
  for (const name of ['Rocky 1.srt', 'Rocky 1.es.srt', 'Rocky 10.srt']) await fs.writeFile(path.join(dir, name), '');
  const found = await adjacentSubtitles(path.join(dir, 'Rocky 1.mkv'));
  assert.deepEqual(found.map((item) => item.label).sort(), ['Rocky 1.es.srt', 'Rocky 1.srt']);
});

test('movies on two drives stay in their own collection', { skip: process.platform !== 'win32' }, () => {
  const folders = ['C:\\Users\\me\\Videos\\Marvel', 'D:\\Cine'];
  const movies = [{ id: 'a', path: 'D:\\Cine\\Cars.mp4' }];
  assert.equal(buildCatalog(movies, folders).info.get('a').collection, 'Cine');
});

test('the first film of a saga goes before its numbered sequels', () => {
  const root = path.resolve('media');
  const movies = ['Cars 2.mp4', 'Cars 3.mp4', 'Cars.mp4'].map((name) => ({ id: name, path: path.join(root, name) }));
  assert.deepEqual(buildCatalog(movies, [root]).collections[0].ids, ['Cars.mp4', 'Cars 2.mp4', 'Cars 3.mp4']);
});

test('a half-downloaded MP4 is told apart from a complete one', () => {
  const file = (size) => ({ format: { format_name: 'mov,mp4,m4a', duration: '100', size: String(size) }, streams: [{ bit_rate: '800000' }] });
  assert.equal(isTruncated(file(10000000)), false);
  assert.equal(isTruncated(file(3000000)), true);
});

test('episodes are recognised and grouped by series', () => {
  const folder = path.join('media', 'mix');
  const at = (name) => ({ path: path.join(folder, name), folder });
  assert.ok(isEpisode(at('Loki 1x1 - Un glorioso propósito.mp4')));
  assert.ok(isEpisode(at('Dark S01E02.mkv')));
  assert.ok(!isEpisode(at('Cars 2 1920x1080.mp4')));
  assert.equal(seriesKey(at('Loki 1x1 - A.mp4')), seriesKey(at('Loki 1x2 - B.mp4')));
  assert.notEqual(seriesKey(at('Loki 1x1 - A.mp4')), seriesKey(at('Dark S01E02.mkv')));
});
