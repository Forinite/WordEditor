import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  (page as Page & { problems?: string[] }).problems = problems;
  await page.goto('./');
  await expect(page.locator('.ink')).toHaveCount(3);
});
test.afterEach(({ page }) => {
  expect((page as Page & { problems?: string[] }).problems).toEqual([]);
});

const said = (page: Page) => page.locator('.char .said').allTextContents();
const value = async (page: Page, i: number) => Number(await page.locator('.pt').nth(i).getAttribute('aria-valuenow'));
const drag = async (page: Page, from: { x: number; y: number }, by: { x: number; y: number }) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x / 2, from.y + by.y / 2, { steps: 4 });
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 4 });
  await page.mouse.up();
};
const centre = async (page: Page, sel: string, n = 0) => {
  const b = (await page.locator(sel).nth(n).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

test('reads a typed name, with surname readings and tone sandhi', async ({ page }) => {
  await page.fill('#name-input', '单小勇');
  await expect(page.locator('.char .said')).toHaveText(['shàn', 'xiáo', 'yǒng']);
  await expect(page.locator('.dict')).toHaveText('written xiǎo');
  await page.fill('#name-input', 'Li Na');
  await expect(page.locator('.name-problem')).toContainText('No tones given');
  await page.fill('#name-input', 'Bob');
  await expect(page.locator('.name-problem')).toContainText('Not a Chinese name yet');
  expect(await said(page)).toEqual(['lī', 'nā']);
});

test('drags, adds and removes pitch points, and undoes each step', async ({ page }) => {
  const before = await value(page, 2);
  await drag(page, await centre(page, '.pt .dot', 2), { x: 0, y: 120 });
  expect(await value(page, 2)).toBeLessThan(before - 1);
  await expect(page.locator('.pt')).toHaveCount(3);
  // Add a point on the curve between the first two.
  const a = await centre(page, '.pt .dot', 0);
  const b = await centre(page, '.pt .dot', 1);
  await drag(page, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, { x: 0, y: -60 });
  await expect(page.locator('.pt')).toHaveCount(4);
  await page.locator('.pt').nth(1).dblclick();
  await expect(page.locator('.pt')).toHaveCount(3);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await value(page, 2)).toBe(before);
  await expect(page.locator('[aria-label=Undo]')).toBeDisabled();
});

test('draws a curve freehand', async ({ page }) => {
  await page.click('.paper-tools button:has-text("Draw")');
  const box = (await page.locator('.canvas').boundingBox())!;
  const col = (await page.locator('.colbg').nth(2).boundingBox())!;
  await page.mouse.move(col.x + col.width * 0.2, box.y + 60);
  await page.mouse.down();
  for (let k = 0; k <= 20; k++) await page.mouse.move(col.x + col.width * (0.2 + k * 0.045), box.y + 60 + k * 8);
  await page.mouse.up();
  await page.click('.paper-tools button:has-text("Points")');
  const n = await page.locator('.pt').count();
  expect(n).toBeGreaterThan(1);
  expect(await value(page, 0)).toBeGreaterThan(4);
  expect(await value(page, n - 1)).toBeLessThan(2.5);
});

test('drags timing bars', async ({ page }) => {
  await page.click('.tabs button:has-text("Shape")');
  const length = page.locator('.slider:has-text("Length") output').first();
  const before = parseInt((await length.textContent())!);
  await drag(page, await centre(page, '.grip:not(.thin) .gripzone', 0), { x: 90, y: 0 });
  expect(parseInt((await length.textContent())!)).toBeGreaterThan(before + 50);
});

test('changes tone, consonant and vowel, including sounds Mandarin lacks', async ({ page }) => {
  await page.locator('.char').nth(2).click();
  await page.keyboard.press('4');
  await expect(page.locator('.said').nth(2)).toHaveText('mìng');
  await page.locator('.snd', { hasText: /^l$/ }).click();
  await expect(page.locator('.said').nth(2)).toHaveText('lìng');
  await page.locator('.snd', { hasText: /^uang$/ }).click();
  await expect(page.locator('.panel .note').first()).toContainText('not a Mandarin syllable');
  await expect(page.locator('.ink')).toHaveCount(3);
});

test('applies an accent and a voice', async ({ page }) => {
  await page.click('.tabs button:has-text("Accent")');
  await page.click('.card:has-text("Taiwan")');
  await expect(page.locator('.said').nth(2)).toHaveText('mín');
  await page.click('.tabs button:has-text("Voice")');
  await page.click('.chip:has-text("Deep")');
  await expect(page.locator('.slider:has-text("Pitch") output').first()).toHaveText('118 Hz');
  await page.click('.card:has-text("Yue Tan")');
  await expect(page.locator('.ink')).toHaveCount(3);
});

test('records an attempt, judges it, and can use it as the voice', async ({ page }) => {
  await page.click('.tabs button:has-text("Practice")');
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  await page.waitForTimeout(2600);
  await page.click('button:has-text("Finish")');
  await expect(page.locator('.attempt li')).toHaveCount(3);
  await expect(page.locator('.verdict').nth(0)).toHaveText('Close');
  await expect(page.locator('.verdict').nth(2)).not.toHaveText('Close');
  await expect(page.locator('.redpen')).toHaveCount(3);
  await page.click('button:has-text("Use my recording")');
  await page.click('.tabs button:has-text("Sound")');
  await expect(page.locator('.panel')).toContainText('uses your own recording');
  // It must still be there after a reload.
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.locator('.panel')).toContainText('uses your own recording');
  await expect(page.locator('.ink')).toHaveCount(3);
});

test('exports audio, a card, a web page and a project file', async ({ page, context }) => {
  await page.keyboard.press('Control+s');
  const save = async (button: string) => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.click(`dialog button:has-text("${button}")`)]);
    return { name: d.suggestedFilename(), data: await readFile(await d.path()) };
  };
  const mp3 = await save('Save audio');
  expect(mp3.name).toBe('Wang Xiaoming.mp3');
  expect(mp3.data.length).toBeGreaterThan(8000);
  await page.click('dialog button:has-text("WAV")');
  const wav = await save('Save audio');
  expect(wav.data.subarray(0, 4).toString()).toBe('RIFF');
  const card = await save('Save picture card');
  expect(card.data.subarray(1, 4).toString()).toBe('PNG');
  const html = await save('Save web page');
  expect(html.name).toBe('Wang Xiaoming.html');
  const alone = await context.newPage();
  await alone.setContent(html.data.toString());
  expect(await alone.evaluate(async () => {
    const a = document.querySelector('audio')!;
    if (a.readyState < 1) await new Promise((ok) => (a.onloadedmetadata = ok));
    return a.duration;
  })).toBeGreaterThan(0.9);
  await alone.close();
  const file = await save('Save project file');
  expect(JSON.parse(file.data.toString()).app).toBe('mingyin');
});

test('opens a shared link with every edit in place', async ({ page, context }) => {
  await page.keyboard.press('4');
  await page.keyboard.press('Control+s');
  await page.click('dialog button:has-text("Copy link")');
  await expect(page.locator('.toast')).toContainText('Copied the link');
  const url = await page.evaluate(() => navigator.clipboard.readText());
  const other = await context.newPage();
  await other.goto(url);
  await expect(other.locator('.said').first()).toHaveText('wàng');
  await other.close();
});

test('keeps names, and brings back a deleted one', async ({ page }) => {
  await page.fill('#name-input', '张伟');
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.locator('.said')).toHaveText(['zhāng', 'wěi']);
  await page.click('header button:has-text("Names")');
  await page.click('[aria-label="Delete 张伟"]');
  await expect(page.locator('.library li')).toHaveCount(0);
  await page.click('.toast button:has-text("Undo")');
  await expect(page.locator('.library li')).toHaveCount(1);
});

test('works offline after the first visit', async ({ page, context }) => {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok));
  });
  await page.reload();
  await expect(page.locator('.ink')).toHaveCount(3);
  await page.click('.tabs button:has-text("Voice")');
  await page.click('button:has-text("Save everything")');
  await expect(page.locator('.toast')).toContainText('works without a connection', { timeout: 20000 });
  await context.setOffline(true);
  await page.reload();
  await page.fill('#name-input', '欧阳娜');
  await expect(page.locator('.ink')).toHaveCount(3);
  await expect(page.locator('.said')).toHaveText(['ōu', 'yáng', 'nà']);
});

test('fits a phone without sideways scrolling, and edits by touch size', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const text of ['欧阳明月', '王伟', '诸葛孔明']) {
    await page.fill('#name-input', text);
    await expect(page.locator('.ink')).toHaveCount([...text].length);
    for (const tab of ['Sound', 'Shape', 'Voice', 'Accent', 'Practice']) {
      await page.click(`.tabs button:has-text("${tab}")`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${text} ${tab}`).toBeLessThanOrEqual(0);
    }
  }
});
