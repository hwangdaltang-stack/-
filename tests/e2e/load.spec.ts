import { expect, test } from '@playwright/test';

async function load(page: import('@playwright/test').Page, url: string) {
  await page.goto('/');
  return page.evaluate(async (u) => {
    const { loadPhoto } = await import('/src/image/load.ts');
    const blob = await (await fetch(u)).blob();
    const c = await loadPhoto(blob);
    const ctx = c.getContext('2d')!;
    const tl = Array.from(ctx.getImageData(10, 10, 1, 1).data);
    const tr = Array.from(ctx.getImageData(c.width - 10, 10, 1, 1).data);
    return { w: c.width, h: c.height, tl, tr };
  }, url);
}

test('EXIF 회전 사진이 세로 300x400으로, 빨간 표시가 오른쪽 위에 온다', async ({ page }) => {
  const r = await load(page, '/tests/fixtures/rotated-exif6.jpg');
  expect([r.w, r.h]).toEqual([300, 400]);
  expect(r.tr[0]).toBeGreaterThan(200);
  expect(r.tr[1]).toBeLessThan(60);
  expect(r.tl[1]).toBeGreaterThan(200); // 왼쪽 위는 흰색
});

test('6000x4000 사진은 4032x2688로 줄어든다', async ({ page }) => {
  const r = await load(page, '/tests/fixtures/grid-6000x4000.jpg');
  expect([r.w, r.h]).toEqual([4032, 2688]);
});

test('사진이 아닌 파일 → "사진을 열 수 없어요"', async ({ page }) => {
  await page.goto('/');
  const msg = await page.evaluate(async () => {
    const { loadPhoto } = await import('/src/image/load.ts');
    try { await loadPhoto(new Blob(['hello'], { type: 'text/plain' })); return 'ok'; }
    catch (e) { return (e as Error).message; }
  });
  expect(msg).toBe('사진을 열 수 없어요');
});
