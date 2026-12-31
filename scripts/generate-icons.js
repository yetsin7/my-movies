'use strict';

/**
 * Generates the Netplix brand assets from a single SVG definition:
 *   src/assets/logo.svg           in-app logo
 *   src/assets/icon.png           window icon (256 px)
 *   build/icon.ico                Windows executable, installer and shortcuts
 *   build/icon.png                512 px master raster
 *   build/installerSidebar.bmp    NSIS installer/uninstaller sidebar
 *
 * Run with: pnpm run icons  (uses Electron's Chromium to rasterize the SVG).
 */
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow } = require('electron');

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.disableHardwareAcceleration();

const ROOT = path.join(__dirname, '..');
const BUILD_DIR = path.join(ROOT, 'build');
const ASSETS_DIR = path.join(ROOT, 'src', 'assets');
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const DETAIL_MIN_SIZE = 64;

let gradientScope = 0;

/**
 * Builds the Netplix logo from two shapes: a big play button with one corner notched out, which
 * turns it into the first stem and diagonal of an "N", and a red bar that completes the letter.
 * @param {number} size Rendered width/height in pixels.
 * @param {boolean} detailed False opens the notch and the gap, so they survive below ~64 px.
 * @returns {string} SVG markup.
 */
function logoSvg(size, detailed = true) {
  const id = 'n' + (gradientScope += 1);
  const play = detailed
    ? 'M218 236L656 512L534 589L342 468V714L218 792Z'
    : 'M214 236L626 512L520 582L352 470V704L214 792Z';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="${id}-bg" x1="100" y1="0" x2="900" y2="1024" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#8b45ff"/>
      <stop offset=".5" stop-color="#4a1fc4"/>
      <stop offset="1" stop-color="#120b45"/>
    </linearGradient>
    <radialGradient id="${id}-glow" cx="250" cy="120" r="760" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fff" stop-opacity=".28"/>
      <stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${id}-bar" x1="790" y1="200" x2="790" y2="830" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ff5a62"/>
      <stop offset="1" stop-color="#f0162a"/>
    </linearGradient>
  </defs>
  <rect width="1024" height="1024" rx="236" fill="url(#${id}-bg)"/>
  <rect width="1024" height="1024" rx="236" fill="url(#${id}-glow)"/>
  <path d="${play}" fill="#fff" stroke="#fff" stroke-width="72" stroke-linejoin="round"/>
  <path d="M790 266V762" fill="none" stroke="url(#${id}-bar)" stroke-width="134" stroke-linecap="round"/>
</svg>`;
}

const CANVAS_SIZE = 560;
let canvas;

/**
 * Creates the single hidden Chromium window reused for every capture.
 * @returns {Promise<void>}
 */
async function openCanvas() {
  canvas = new BrowserWindow({
    width: CANVAS_SIZE,
    height: CANVAS_SIZE,
    useContentSize: true,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    webPreferences: { backgroundThrottling: false }
  });
  const page = '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent;overflow:hidden}</style><body></body>';
  await canvas.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(page));
}

/**
 * Renders markup in the top-left corner of the canvas and captures that region.
 * @param {string} html Body markup.
 * @param {number} width Capture width.
 * @param {number} height Capture height.
 * @returns {Promise<Electron.NativeImage>} Captured image.
 */
async function render(html, width, height) {
  await canvas.webContents.executeJavaScript(`document.body.innerHTML = ${JSON.stringify(html)}`);
  await new Promise((resolve) => setTimeout(resolve, 250));
  return canvas.webContents.capturePage({ x: 0, y: 0, width, height });
}

/**
 * Packs PNG images into a Windows .ico container.
 * @param {{size: number, png: Buffer}[]} entries Icon images.
 * @returns {Buffer} ICO file contents.
 */
function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = 6 + entries.length * 16;
  const directory = [];
  for (const { size, png } of entries) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += png.length;
    directory.push(entry);
  }
  return Buffer.concat([header, ...directory, ...entries.map((e) => e.png)]);
}

/**
 * Encodes a BGRA bitmap as an opaque 24-bit BMP (the format NSIS requires).
 * @param {Buffer} bitmap BGRA pixels, top-down.
 * @param {number} width Image width.
 * @param {number} height Image height.
 * @returns {Buffer} BMP file contents.
 */
function buildBmp(bitmap, width, height) {
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixels = Buffer.alloc(rowSize * height);
  for (let y = 0; y < height; y++) {
    const target = (height - 1 - y) * rowSize;
    for (let x = 0; x < width; x++) {
      const source = (y * width + x) * 4;
      pixels[target + x * 3] = bitmap[source];
      pixels[target + x * 3 + 1] = bitmap[source + 1];
      pixels[target + x * 3 + 2] = bitmap[source + 2];
    }
  }
  const header = Buffer.alloc(54);
  header.write('BM', 0);
  header.writeUInt32LE(54 + pixels.length, 2);
  header.writeUInt32LE(54, 10);
  header.writeUInt32LE(40, 14);
  header.writeInt32LE(width, 18);
  header.writeInt32LE(height, 22);
  header.writeUInt16LE(1, 26);
  header.writeUInt16LE(24, 28);
  header.writeUInt32LE(pixels.length, 34);
  return Buffer.concat([header, pixels]);
}

function sidebarHtml() {
  return `<div style="width:164px;height:314px;position:relative;overflow:hidden;color:#fff;font-family:'Segoe UI',Arial,sans-serif;background:linear-gradient(180deg,#0b0b0d 0%,#14093a 100%)">
    <div style="position:absolute;inset:0;background:radial-gradient(circle at 15% 105%,rgba(139,69,255,.4),transparent 65%)"></div>
    <div style="position:absolute;left:22px;top:30px">${logoSvg(120, true)}</div>
    <div style="position:absolute;left:22px;top:172px;font-weight:800;letter-spacing:.2em;font-size:15px">NETPLIX</div>
    <div style="position:absolute;left:22px;top:196px;font-size:9px;letter-spacing:.34em;color:#a0a0aa">LOCAL CINEMA</div>
  </div>`;
}

async function main() {
  fs.mkdirSync(BUILD_DIR, { recursive: true });
  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  fs.writeFileSync(path.join(ASSETS_DIR, 'logo.svg'), logoSvg(1024, true) + '\n', 'utf8');
  await openCanvas();

  const rasters = new Map();
  for (const size of [...new Set([...ICO_SIZES, 512])]) {
    const image = await render(logoSvg(size, size >= DETAIL_MIN_SIZE), size, size);
    rasters.set(size, image.toPNG());
  }

  fs.writeFileSync(path.join(BUILD_DIR, 'icon.png'), rasters.get(512));
  fs.writeFileSync(path.join(ASSETS_DIR, 'icon.png'), rasters.get(256));
  fs.writeFileSync(path.join(BUILD_DIR, 'icon.ico'), buildIco(ICO_SIZES.map((size) => ({ size, png: rasters.get(size) }))));

  const sidebar = await render(sidebarHtml(), 164, 314);
  const { width, height } = sidebar.getSize();
  fs.writeFileSync(path.join(BUILD_DIR, 'installerSidebar.bmp'), buildBmp(sidebar.toBitmap(), width, height));

  console.log('Brand assets written to build/ and src/assets/');
}

app.whenReady()
  .then(main)
  .then(() => app.quit())
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
