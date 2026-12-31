/** Recognises TV episodes and the series they belong to from their path. */
const path = require('path');

const CODE = /\b(?:s\d{1,2}\s*e\d{1,3}|\d{1,2}x\d{1,3})\b/i;
const EPISODE = /temporada|season|episod|cap[ií]tulo|📺/i;

const isEpisode = (movie) => CODE.test(path.basename(movie.path)) || EPISODE.test(movie.path);

/** Episodes of one series share a key even when several series live in the same folder. */
function seriesKey(movie) {
  const name = path.basename(movie.path);
  const code = CODE.exec(name);
  const series = code ? name.slice(0, code.index).replace(/[\s._\-]+/g, ' ').trim().toLowerCase() : '';
  return movie.folder.toLowerCase() + (series ? '|' + series : '');
}

module.exports = { isEpisode, seriesKey };
