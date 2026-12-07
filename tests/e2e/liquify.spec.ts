import { expect, test, type Page } from '@playwright/test';
import { openWithPhoto, setCamera } from './helpers';

async function touch(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return (type: string, pts: { x: number; y: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ ...p, id: i })) } as any);
}

/** 변형 맵에서 0이 아닌 칸들의 사진 좌표 */
function nonZero(page: Page): Promise<{ x: number; y: number }[]> {
  return page.evaluate(() => {
    const f = (window as any).__app.field;
    const d = f.readRegion({ x: 0, y: 0, w: f.size.w, h: f.size.h });
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i < d.length / 2; i++) if (d[i * 2] !== 0 || d[i * 2 + 1] !== 0) out.push({ x: (i % f.size.w) + 0.5, y: Math.floor(i / f.size.w) + 0.5 });
    return out;
  });
}

async function setup(page: Page) {
  await openWithPhoto(page);
  // 400% 확대, 사진 (500,400)이 화면 (200,400)에 오도록
  await setCamera(page, { scale: 4, tx: 200 - 500 * 4, ty: 400 - 400 * 4 });
  await page.evaluate(() => { const l = (window as any).__app.liquify; l.brushPx = 4; l.strength = 1; (window as any).__app.settings.offsetPx = 0; });
}

test('400%, 붓 4px: 바뀐 곳은 모두 지나간 길에서 붓 반경(1px)+2px 안', async ({ page }) => {
  await setup(page);
  const t = await touch(page);
  await t('touchStart', [{ x: 200, y: 400 }]);
  for (let k = 1; k <= 4; k++) await t('touchMove', [{ x: 200 + 2 * k, y: 400 }]);
  await t('touchEnd', []);
  const pts = await nonZero(page);
  expect(pts.length).toBeGreaterThan(0);
  // 길: 사진 (500,400) → (502,400)
  for (const p of pts) {
    const dx = p.x < 500 ? 500 - p.x : p.x > 502 ? p.x - 502 : 0;
    expect(Math.hypot(dx, p.y - 400)).toBeLessThanOrEqual(3);
  }
  expect(await page.evaluate(() => (window as any).__app.history.canUndo)).toBe(true);
});

test('되돌리기 → 변형 맵이 밀기 전과 동일', async ({ page }) => {
  await setup(page);
  const t = await touch(page);
  await t('touchStart', [{ x: 200, y: 400 }]);
  for (let k = 1; k <= 4; k++) await t('touchMove', [{ x: 200 + 3 * k, y: 400 + k }]);
  await t('touchEnd', []);
  expect((await nonZero(page)).length).toBeGreaterThan(0);
  await page.evaluate(() => (window as any).__app.undo());
  expect(await nonZero(page)).toEqual([]);
});

test('밀기 중 두 번째 손가락 → 밀기 흔적 없음, 이력 0개', async ({ page }) => {
  await setup(page);
  const t = await touch(page);
  await t('touchStart', [{ x: 200, y: 400 }]);
  for (let k = 1; k <= 3; k++) await t('touchMove', [{ x: 200 + 3 * k, y: 400 }]);
  await t('touchStart', [{ x: 209, y: 400 }, { x: 260, y: 450 }]);
  await t('touchMove', [{ x: 209, y: 400 }, { x: 280, y: 470 }]);
  await t('touchEnd', []);
  expect(await nonZero(page)).toEqual([]);
  expect(await page.evaluate(() => (window as any).__app.history.canUndo)).toBe(false);
});

test('움직이지 않은 탭은 이력에 남지 않음', async ({ page }) => {
  await setup(page);
  const t = await touch(page);
  await t('touchStart', [{ x: 200, y: 400 }]);
  await t('touchEnd', []);
  expect(await page.evaluate(() => (window as any).__app.history.canUndo)).toBe(false);
});

test('밀기 도중 다른 손가락으로 되돌리기를 눌러도 기록이 꼬이지 않음', async ({ page }) => {
  await setup(page);
  const t = await touch(page);
  // 첫 번째 획
  await t('touchStart', [{ x: 200, y: 300 }]);
  for (let k = 1; k <= 4; k++) await t('touchMove', [{ x: 200 + 3 * k, y: 300 }]);
  await t('touchEnd', []);
  // 두 번째 획 도중 되돌리기 버튼 누름
  await t('touchStart', [{ x: 202, y: 300 }]);  // 첫 획과 겹치는 자리
  await t('touchMove', [{ x: 206, y: 300 }]);
  await page.evaluate(() => (document.querySelector('[aria-label=되돌리기]') as HTMLButtonElement).click());
  await t('touchMove', [{ x: 212, y: 300 }]);
  await t('touchEnd', []);
  // 남은 기록을 모두 되돌리면 변형이 하나도 없어야 함
  await page.evaluate(() => { const a = (window as any).__app; while (a.history.canUndo) a.undo(); });
  expect(await nonZero(page)).toEqual([]);
});
