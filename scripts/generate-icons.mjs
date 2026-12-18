import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const iconDir = path.join(root, 'assets', 'icons');
const svg = await readFile(path.join(iconDir, 'icon.svg'), 'utf8');
const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

const chromeCandidates = [
  process.env.CHROME_PATH,
  process.env.BROWSER_PATH,
  process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Google', 'Chrome', 'Application', 'chrome.exe'),
  process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);
const executablePath = chromeCandidates.find((candidate) => existsSync(candidate));
if (!executablePath) throw new Error('No Chrome/Edge executable found');

const browser = await chromium.launch({ executablePath, headless: true });

async function renderIcon(size, target, maskable = false) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  if (maskable) {
    await page.setContent(`
      <!doctype html><html><head><style>
        html,body{margin:0;width:100%;height:100%;background:#111827;overflow:hidden}
        body{display:flex;align-items:center;justify-content:center}
        img{width:72%;height:72%;display:block}
      </style></head><body><img src="${dataUrl}" alt=""></body></html>`);
    await page.screenshot({ path: target, type: 'png' });
  } else {
    await page.setContent(`
      <!doctype html><html><head><style>
        html,body{margin:0;background:transparent;overflow:hidden}
        img{display:block;width:${size}px;height:${size}px}
      </style></head><body><img src="${dataUrl}" alt=""></body></html>`);
    await page.screenshot({ path: target, type: 'png', omitBackground: true });
  }
  await page.close();
}

await renderIcon(192, path.join(iconDir, 'icon-192.png'));
await renderIcon(512, path.join(iconDir, 'icon-512.png'));
await renderIcon(512, path.join(iconDir, 'icon-maskable-512.png'), true);
await browser.close();
console.log('Generated icon-192.png, icon-512.png and icon-maskable-512.png');
