import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const hexes = (page) => page.evaluate(() => window.censorApp.hexes());

async function ready(page) {
  await page.goto('/');
  await expect(page.locator('#sheet')).toHaveAttribute('data-ready', 'true');
}

async function openPopup(page, chart, index) {
  await page.locator(`.target[data-chart="${chart}"][data-index="${index}"]`).click({ force: true });
  await expect(page.locator('#popup')).toBeVisible();
  await expect(page.locator('#popup')).toHaveAttribute('data-chart', chart);
}

test('renders the sheet with the internal similarity in the header', async ({ page }) => {
  await ready(page);
  const blank = await page.evaluate(() => {
    const c = document.getElementById('sheet');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    return d.every((v, i) => i % 4 === 3 || v === d[i % 4]);
  });
  expect(blank).toBe(false);
  const iss = await page.evaluate(() => window.censorApp.iss());
  expect(iss).toBeGreaterThan(0);
  await expect(page.locator('#sheet')).toHaveAttribute('data-iss', iss.toFixed(2));
});

test('only the LI-HUE plot and the LI/CHR bars are interactive', async ({ page }) => {
  await ready(page);
  await expect(page.locator('.region')).toHaveCount(2);
  await expect(page.locator('.target[data-chart="lihue"]')).toHaveCount(32);
  await expect(page.locator('.target[data-chart="lichr"]')).toHaveCount(32);
});

test('hovering a chart highlights it and the colour under the cursor', async ({ page }) => {
  await ready(page);
  const region = page.locator('.region[data-chart="lihue"]');
  await expect(region).not.toHaveClass(/is-hot/);
  const target = page.locator('.target[data-chart="lihue"][data-index="5"]');
  await target.hover({ force: true });
  await expect(region).toHaveClass(/is-hot/);
  await expect(page.locator('.target.is-hover')).toHaveCount(1);
  await page.mouse.move(2, 2);
  await expect(region).not.toHaveClass(/is-hot/);
});

test('LI-HUE popup edits lightness and hue; Enter applies', async ({ page }) => {
  await ready(page);
  const before = await hexes(page);
  await openPopup(page, 'lihue', 5);
  await expect(page.locator('#pop-lightness')).toBeVisible();
  await expect(page.locator('#pop-hue')).toBeVisible();
  await expect(page.locator('#pop-chroma')).toBeHidden();
  await page.locator('#pop-lightness').fill('40');
  await page.locator('#pop-lightness').press('Enter');
  await expect(page.locator('#popup')).toBeHidden();
  const after = await hexes(page);
  expect(after[5]).not.toBe(before[5]);
  expect(after.filter((h, i) => h !== before[i])).toHaveLength(1);
});

test('Escape closes a popup without changing anything', async ({ page }) => {
  await ready(page);
  const before = await hexes(page);
  await openPopup(page, 'lihue', 7);
  await page.locator('#pop-hue').fill('200');
  await page.keyboard.press('Escape');
  await expect(page.locator('#popup')).toBeHidden();
  expect(await hexes(page)).toEqual(before);
});

test('LI/CHR popup edits lightness and chroma only; the button applies', async ({ page }) => {
  await ready(page);
  await openPopup(page, 'lichr', 9);
  await expect(page.locator('#pop-lightness')).toBeVisible();
  await expect(page.locator('#pop-chroma')).toBeVisible();
  for (const id of ['#pop-hue', '#pop-r', '#pop-g', '#pop-b', '#pop-hex']) {
    await expect(page.locator(id)).toBeHidden();
  }
  await page.locator('#pop-chroma').fill('0');
  await page.locator('#pop-apply').click();
  await expect(page.locator('#popup')).toBeHidden();
  // Chroma 0 is neutral for the analysis white point (D65 by default).
  const grey = (await hexes(page))[9];
  const chroma = await page.evaluate((h) => JSON.parse(window.censorApp.describe(h)).chroma, grey);
  expect(chroma).toBeLessThan(1.5);
});

async function openSwatch(page, index) {
  await page.locator(`#swatch-list button[data-index="${index}"]`).click();
  await expect(page.locator('#popup')).toBeVisible();
  await expect(page.locator('#popup')).toHaveAttribute('data-chart', 'rgb');
}

test('clicking a palette swatch edits only RGB and hex', async ({ page }) => {
  await ready(page);
  await openSwatch(page, 9);
  for (const id of ['#pop-r', '#pop-g', '#pop-b', '#pop-hex']) await expect(page.locator(id)).toBeVisible();
  for (const id of ['#pop-lightness', '#pop-hue', '#pop-chroma']) await expect(page.locator(id)).toBeHidden();
  await page.locator('#pop-r').fill('10');
  await page.locator('#pop-g').fill('120');
  await page.locator('#pop-b').fill('130');
  await expect(page.locator('#pop-hex')).toHaveValue('#0a7882');
  await page.locator('#pop-b').press('Enter');
  expect((await hexes(page))[9]).toBe('0a7882');
  await openSwatch(page, 9);
  await page.locator('#pop-hex').fill('#123456');
  await page.locator('#pop-apply').click();
  expect((await hexes(page))[9]).toBe('123456');
});

test('Ctrl+Z undoes back to the start and Ctrl+Y redoes', async ({ page }) => {
  await ready(page);
  const start = await hexes(page);
  const steps = [];
  for (const [i, l] of [[3, '30'], [12, '70'], [20, '55']]) {
    await openPopup(page, 'lihue', i);
    await page.locator('#pop-lightness').fill(l);
    await page.locator('#pop-lightness').press('Enter');
    steps.push(await hexes(page));
  }
  await expect(page.locator('#undo')).toBeEnabled();
  for (let k = steps.length - 2; k >= -1; k--) {
    await page.keyboard.press('Control+z');
    expect(await hexes(page)).toEqual(k >= 0 ? steps[k] : start);
  }
  await expect(page.locator('#undo')).toBeDisabled();
  for (const s of steps) {
    await page.keyboard.press('Control+y');
    expect(await hexes(page)).toEqual(s);
  }
  await expect(page.locator('#redo')).toBeDisabled();
});

test('a duplicate colour is refused with a message', async ({ page }) => {
  await ready(page);
  const before = await hexes(page);
  await openSwatch(page, 1);
  await page.locator('#pop-hex').fill('#' + before[0]);
  await page.locator('#pop-apply').click();
  await expect(page.locator('#pop-note')).toContainText('already');
  expect(await hexes(page)).toEqual(before);
});

test('exports a 32x PNG and Lospec JSON', async ({ page }) => {
  await ready(page);
  const pal = await hexes(page);
  await page.locator('#palette-name').fill('My palette');

  const [png] = await Promise.all([page.waitForEvent('download'), page.locator('#export-png').click()]);
  expect(png.suggestedFilename()).toBe('my-palette.png');
  const bytes = await readFile(await png.path());
  expect(bytes.readUInt32BE(16)).toBe(32 * pal.length);
  expect(bytes.readUInt32BE(20)).toBe(32);

  const [json] = await Promise.all([page.waitForEvent('download'), page.locator('#export-json').click()]);
  expect(json.suggestedFilename()).toBe('my-palette.json');
  const data = JSON.parse(await readFile(await json.path(), 'utf8'));
  expect(data).toEqual({ name: 'My palette', author: '', colors: pal });
});

test('pasting a hex list loads a new palette, and that is undoable', async ({ page }) => {
  await ready(page);
  const start = await hexes(page);
  await page.locator('#hex-input').fill('#000000, #ff0000\n00ff00 0000ff');
  await page.locator('#load-hex').click();
  expect(await hexes(page)).toEqual(['000000', 'ff0000', '00ff00', '0000ff']);
  await expect(page.locator('.target[data-chart="lihue"]')).toHaveCount(4);
  await page.keyboard.press('Control+z');
  expect(await hexes(page)).toEqual(start);
});

test('opens with the D65 white point', async ({ page }) => {
  await ready(page);
  await expect(page.locator('#white-point')).toHaveValue('6503.51');
  expect(await page.evaluate(() => window.censorApp.temperature())).toBeCloseTo(6503.51, 1);
});

test('the current palette sits directly under the sheet', async ({ page }) => {
  await ready(page);
  await expect(page.locator('#stage + .palette-strip #swatch-list')).toHaveCount(1);
  await expect(page.locator('.palette-strip')).toContainText('Current palette');
  await expect(page.locator('#swatch-list li')).toHaveCount(32);
});

test('popup fields share a row: lightness beside hue, lightness beside chroma', async ({ page }) => {
  await ready(page);
  const top = (sel) => page.locator(sel).evaluate((e) => Math.round(e.getBoundingClientRect().top));
  await openPopup(page, 'lihue', 5);
  expect(await top('#pop-lightness')).toBe(await top('#pop-hue'));
  await page.keyboard.press('Escape');
  await openPopup(page, 'lichr', 5);
  expect(await top('#pop-lightness')).toBe(await top('#pop-chroma'));
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 400, height: 800 } });
  test('the popup opens below the sheet instead of over it', async ({ page }) => {
    await ready(page);
    expect(await page.evaluate(() => { window.scrollTo(500, 0); return window.scrollX; })).toBe(0);
    await openPopup(page, 'lihue', 5);
    const stage = await page.locator('#stage').boundingBox();
    const pop = await page.locator('#popup').boundingBox();
    expect(pop.y).toBeGreaterThanOrEqual(stage.y + stage.height);
    expect(pop.x).toBeGreaterThanOrEqual(0);
    expect(pop.x + pop.width).toBeLessThanOrEqual(400);
  });
});

test.describe('palette strip on a phone', () => {
  test.use({ viewport: { width: 412, height: 860 } });
  test('32 colours fit one row; swatches never get narrower than that; long palettes wrap', async ({ page }) => {
    await ready(page);
    const widths = async () => page.locator('#swatch-list button').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
    let boxes = await widths();
    expect(new Set(boxes.map((b) => Math.round(b.top))).size).toBe(1);
    const many = Array.from({ length: 96 }, (_, i) => (i * 2731 + 65793).toString(16).padStart(6, '0').slice(-6)).join(' ');
    await page.locator('#hex-input').fill(many);
    await page.locator('#load-hex').click();
    await expect(page.locator('#swatch-list button')).toHaveCount(96);
    boxes = await widths();
    expect(Math.min(...boxes.map((b) => b.width))).toBeGreaterThanOrEqual(11.7);
    expect(new Set(boxes.map((b) => Math.round(b.top))).size).toBeGreaterThan(1);
  });
});

test('the footer links to this repository with the GitHub mark, on its own line', async ({ page }) => {
  await ready(page);
  const link = page.locator('.foot a[href="https://github.com/Sebmono/censor-analyzer-interactive"]');
  await expect(link).toHaveCount(1);
  await expect(link.locator('svg')).toHaveCount(1);
  const lines = await page.locator('.foot p').count();
  expect(lines).toBe(2);
});

test('the palette label reads "Click a colour to edit"', async ({ page }) => {
  await ready(page);
  await expect(page.locator('.strip-label span')).toHaveText('Click a colour to edit');
});

test('the colour being edited is outlined in its chart and in the strip', async ({ page }) => {
  await ready(page);
  for (const chart of ['lihue', 'lichr']) {
    await openPopup(page, chart, 7);
    await expect(page.locator(`.target[data-chart="${chart}"][data-index="7"]`)).toHaveClass(/is-editing/);
    await expect(page.locator('.target.is-editing')).toHaveCount(1);
    await expect(page.locator('#swatch-list button[data-index="7"]')).toHaveClass(/is-editing/);
    await page.keyboard.press('Escape');
    await expect(page.locator('.is-editing')).toHaveCount(0);
  }
});

// 128 distinct colours.
const BIG = Array.from({ length: 128 }, (_, i) => (((i * 2654435761) >>> 8) & 0xffffff).toString(16).padStart(6, '0')).join(' ');

for (const [name, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 412, height: 860 }]]) {
  test.describe(`128 colours on ${name}`, () => {
    test.use({ viewport });
    test('every colour is on both charts and the strip, nothing overflows, edits work', async ({ page }) => {
      await ready(page);
      await page.locator('#hex-input').fill(BIG);
      await page.locator('#load-hex').click();
      expect(await page.evaluate(() => window.censorApp.hexes().length)).toBe(128);
      await expect(page.locator('.target[data-chart="lihue"]')).toHaveCount(128);
      await expect(page.locator('.target[data-chart="lichr"]')).toHaveCount(128);
      await expect(page.locator('#swatch-list button')).toHaveCount(128);

      const sw = await page.locator('#swatch-list button').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
      expect(Math.min(...sw.map((b) => b.width))).toBeGreaterThanOrEqual(11.7);
      const strip = await page.locator('#swatch-list').boundingBox();
      for (const b of sw) expect(b.right).toBeLessThanOrEqual(strip.x + strip.width + 0.5);

      expect(await page.evaluate(() => { window.scrollTo(500, 0); return window.scrollX; })).toBe(0);

      // Bar rows stay inside the LI/CHR chart and don't overlap.
      const rows = await page.locator('.target[data-chart="lichr"]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
      const region = await page.locator('.region[data-chart="lichr"]').boundingBox();
      rows.sort((a, b) => a.top - b.top);
      for (let i = 0; i < rows.length; i++) {
        expect(rows[i].bottom).toBeLessThanOrEqual(region.y + region.height + 0.5);
        if (i) expect(rows[i].top).toBeGreaterThanOrEqual(rows[i - 1].bottom - 0.5);
      }

      // Edit the last colour through each editor.
      const before = await hexes(page);
      await openPopup(page, 'lichr', 127);
      await page.locator('#pop-chroma').fill('0');
      await page.locator('#pop-chroma').press('Enter');
      const afterBar = await hexes(page);
      expect(afterBar[127]).not.toBe(before[127]);
      await openSwatch(page, 120);
      await page.locator('#pop-hex').fill('#010203');
      await page.locator('#pop-hex').press('Enter');
      expect((await hexes(page))[120]).toBe('010203');
      const popup = await page.locator('#popup').boundingBox();
      expect(popup).toBeNull();
      await page.keyboard.press('Control+z');
      expect(await hexes(page)).toEqual(afterBar);
    });
  });
}
