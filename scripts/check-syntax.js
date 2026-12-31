/** Syntax check of every script, so a new file can never be forgotten. */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const files = ['electron', 'src', 'scripts', 'test'].flatMap((folder) =>
  fs.readdirSync(path.join(root, folder)).filter((name) => name.endsWith('.js')).map((name) => path.join(root, folder, name)));
const failed = files.filter((file) => spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' }).status !== 0);
console.log(`${files.length - failed.length}/${files.length} files OK`);
process.exit(failed.length ? 1 : 0);
