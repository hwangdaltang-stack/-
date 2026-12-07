import { expect, test } from '@playwright/test';
import { openWithPhoto } from './helpers';

test('두 손가락 벌리기 → 4배 확대, 중점 아래 사진 위치 유지', async ({ page }) => {
  await openWithPhoto(page);
  const cdp = await page.context().newCDPSession(page);
  const before = await page.evaluate(() => (window as any).__app.camera);
  const mid = { x: 195, y: 420 };
  const imgMid = { x: (mid.x - before.tx) / before.scale, y: (mid.y - before.ty) / before.scale };
  const touch = (type: string, pts: { x: number; y: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ ...p, id: i })) } as any);
  await touch('touchStart', [{ x: 180, y: 420 }, { x: 210, y: 420 }]);
  for (let k = 1; k <= 10; k++) {
    const half = 15 + (45 * k) / 10; // 15 → 60 (간격 30 → 120 = 4배)
    await touch('touchMove', [{ x: 195 - half, y: 420 }, { x: 195 + half, y: 420 }]);
  }
  await touch('touchEnd', []);
  const after = await page.evaluate(() => (window as any).__app.camera);
  expect(after.scale / before.scale).toBeGreaterThan(3.9);
  expect(after.scale / before.scale).toBeLessThan(4.1);
  const imgMidAfter = { x: (mid.x - after.tx) / after.scale, y: (mid.y - after.ty) / after.scale };
  expect(Math.abs(imgMidAfter.x - imgMid.x)).toBeLessThan(1);
  expect(Math.abs(imgMidAfter.y - imgMid.y)).toBeLessThan(1);
});
