// Regenerates docs/screenshot.png: the LI-HUE editor open on DawnBringer 32.
// Needs the app built (scripts/build-web.sh). Usage: node scripts/screenshot.mjs [channel]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';

const server = spawn(process.execPath, ['scripts/serve.mjs', '4518'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 600));
const browser = await chromium.launch(process.argv[2] ? { channel: process.argv[2] } : {});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await page.goto('http://127.0.0.1:4518/');
  await page.locator('#sheet[data-ready="true"]').waitFor();
  const t = page.locator('.target[data-chart="lihue"][data-index="9"]');
  await t.click({ force: true });
  await page.locator('#pop-lightness').fill('78');
  await page.locator('#pop-lightness').dispatchEvent('input');
  const box = await t.boundingBox();
  await page.mouse.move(box.x - 30, box.y + box.height / 2 + 30);
  await page.locator('main').screenshot({ path: 'docs/screenshot.png' });
} finally {
  await browser.close();
  server.kill();
}
