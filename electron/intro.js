/**
 * Intro range of an episode: the user's own mark, the latest mark of its folder,
 * or a chapter of the file named like an opening.
 */
const { execFile } = require('child_process');

const OPENING = /intro|opening|entrada|cabecera/i;

function chapterIntro(ffprobePath, filePath) {
  return new Promise((resolve) => {
    execFile(ffprobePath, ['-v', 'error', '-show_chapters', '-of', 'json', filePath],
      { windowsHide: true, timeout: 30000 }, (error, stdout) => {
        if (error) return resolve(null);
        try {
          const chapter = (JSON.parse(stdout).chapters || [])
            .find((item) => OPENING.test(item.tags?.title || ''));
          resolve(chapter ? { start: Number(chapter.start_time), end: Number(chapter.end_time) } : null);
        } catch {
          resolve(null);
        }
      });
  });
}

module.exports = { chapterIntro };
