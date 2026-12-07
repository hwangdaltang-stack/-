import { expect, test, type Page } from '@playwright/test';
import { openWithPhoto } from './helpers';

async function touch(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return (type: string, pts: { x: number; y: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ ...p, id: i })) } as any);
}

test('터치 중 붓 원이 손가락 70px 위, 지름 = 2×붓 크기, 떼면 사라짐', async ({ page }) => {
  await openWithPhoto(page);
  await page.evaluate(() => { (window as any).__app.liquify.brushPx = 30; });
  const t = await touch(page);
  await t('touchStart', [{ x: 200, y: 500 }]);
  await t('touchMove', [{ x: 205, y: 500 }]);
  const brush = page.locator('.brush');
  await expect(brush).toBeVisible();
  const b = (await brush.boundingBox())!;
  expect(b.x + b.width / 2).toBeCloseTo(205, 0);
  expect(b.y + b.height / 2).toBeCloseTo(430, 0);
  expect(b.width).toBeCloseTo(60, 0);
  await expect(page.locator('.brush-line')).toBeVisible();
  await t('touchEnd', []);
  await expect(brush).toBeHidden();
});

test('띄운 붓 위치가 실제로 밀리는 곳', async ({ page }) => {
  await openWithPhoto(page);
  const cam = await page.evaluate(() => (window as any).__app.setCamera({ scale: 2, tx: 200 - 500 * 2, ty: 430 - 400 * 2 }));
  await page.evaluate(() => { const l = (window as any).__app.liquify; l.brushPx = 10; l.strength = 1; });
  const t = await touch(page);
  await t('touchStart', [{ x: 200, y: 500 }]);   // 붓은 화면 (200,430) = 사진 (500,400)
  await t('touchMove', [{ x: 204, y: 500 }]);
  await t('touchEnd', []);
  const center = await page.evaluate(() => (window as any).__app.field.readRegion({ x: 500, y: 400, w: 1, h: 1 })[0]);
  const fingerSpot = await page.evaluate(() => (window as any).__app.field.readRegion({ x: 500, y: 435, w: 1, h: 1 })[0]);
  expect(cam.scale).toBe(2);
  expect(Math.abs(center)).toBeGreaterThan(0.5);
  expect(fingerSpot).toBe(0);
});

test('손가락이 화면 맨 위 근처여도 오류 없이 붓은 화면 안', async ({ page }) => {
  await openWithPhoto(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.evaluate(() => { (window as any).__app.settings.offsetPx = 120; });
  const t = await touch(page);
  await t('touchStart', [{ x: 200, y: 90 }]);   // 위쪽 막대 바로 아래, 붓은 화면 밖으로 나가려 함
  await t('touchMove', [{ x: 210, y: 95 }]);
  const b = (await page.locator('.brush').boundingBox())!;
  expect(b.y + b.height / 2).toBeCloseTo(0, 0);
  await t('touchEnd', []);
  expect(errors).toEqual([]);
});

test('확대하면 배율 표시', async ({ page }) => {
  await openWithPhoto(page);
  const t = await touch(page);
  await t('touchStart', [{ x: 180, y: 420 }, { x: 210, y: 420 }]);
  await t('touchMove', [{ x: 150, y: 420 }, { x: 240, y: 420 }]);
  await t('touchEnd', []);
  await expect(page.locator('.zoom')).toHaveText(/\d+%/);
});
