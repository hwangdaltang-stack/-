import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openWithPhoto, setCamera, pixel } from './helpers';

async function touch(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return (type: string, pts: { x: number; y: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ ...p, id: i })) } as any);
}

test('사진 없을 때는 가운데 큰 불러오기 버튼만', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: '단체사진 불러오기' })).toBeVisible();
  await expect(page.locator('.bottom')).toBeHidden();
});

test('모든 버튼·슬라이더 ≥ 48×48, 화면 아래쪽 40% 안 (위쪽 막대 제외)', async ({ page }) => {
  await openWithPhoto(page);
  for (const tool of ['밀기', '피부']) {
    await page.getByRole('button', { name: tool, exact: true }).click();
    const els = page.locator('.bottom button:visible, .bottom input:visible');
    const n = await els.count();
    expect(n).toBeGreaterThan(3);
    for (let i = 0; i < n; i++) {
      const b = (await els.nth(i).boundingBox())!;
      expect(b.height, `${tool} #${i}`).toBeGreaterThanOrEqual(48);
      expect(b.width).toBeGreaterThanOrEqual(48);
      expect(b.y).toBeGreaterThanOrEqual(844 * 0.6);
    }
  }
  for (const el of await page.locator('.top button').all()) {
    const b = (await el.boundingBox())!;
    expect(b.height).toBeGreaterThanOrEqual(48);
  }
});

test('전후 버튼 누르는 동안 원본, 떼면 보정본, 배율 그대로', async ({ page }) => {
  await openWithPhoto(page);
  const cam = await setCamera(page, { scale: 4, tx: 200 - 64 * 4, ty: 400 - 144 * 4 });
  // 사진 y=144 줄: x 32~63 어두운 칸, x 64~95 밝은 칸. 경계(x=64, 화면 x=200)를 오른쪽으로 밀어 화면 (205,400) 색을 바꿈
  await page.evaluate(() => { const a = (window as any).__app; a.liquify.brushPx = 60; a.liquify.strength = 1; a.settings.offsetPx = 0; });
  const before = (await pixel(page, 205, 400))[0];
  const t = await touch(page);
  await t('touchStart', [{ x: 180, y: 400 }]);
  for (let k = 1; k <= 8; k++) await t('touchMove', [{ x: 180 + 5 * k, y: 400 }]);
  await t('touchEnd', []);
  const edited = (await pixel(page, 205, 400))[0];
  expect(Math.abs(edited - before)).toBeGreaterThan(50);
  const btn = page.getByRole('button', { name: '전후' });
  const box = (await btn.boundingBox())!;
  await t('touchStart', [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]);
  await page.waitForTimeout(50);
  expect(Math.abs((await pixel(page, 205, 400))[0] - before)).toBeLessThan(10);
  expect(await page.evaluate(() => (window as any).__app.camera)).toEqual(cam);
  await t('touchEnd', []);
  await page.waitForTimeout(50);
  expect(Math.abs((await pixel(page, 205, 400))[0] - edited)).toBeLessThan(10);
});

test('되돌리기 버튼: 이력 없으면 비활성, 밀면 활성, 누르면 다시 비활성', async ({ page }) => {
  await openWithPhoto(page);
  const undo = page.getByRole('button', { name: '되돌리기' });
  await expect(undo).toBeDisabled();
  await page.evaluate(() => { (window as any).__app.settings.offsetPx = 0; });
  const t = await touch(page);
  await t('touchStart', [{ x: 200, y: 400 }]);
  await t('touchMove', [{ x: 215, y: 400 }]);
  await t('touchEnd', []);
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(undo).toBeDisabled();
});

test('슬라이더로 붓 크기·세기·띄우기 설정', async ({ page }) => {
  await openWithPhoto(page);
  await page.locator('input[name=size]').fill('0');
  await page.locator('input[name=strength]').fill('0');
  await page.locator('input[name=offset]').fill('0');
  const v = await page.evaluate(() => { const a = (window as any).__app; return [a.liquify.brushPx, a.liquify.strength, a.settings.offsetPx]; });
  expect(v[0]).toBeCloseTo(4, 3);
  expect(v[1]).toBeCloseTo(0.01, 4);
  expect(v[2]).toBe(0);
});

test('저장: 결과 크기 = 불러온 사진 크기, 밀기 반영', async ({ page }) => {
  await openWithPhoto(page);
  await setCamera(page, { scale: 4, tx: 200 - 64 * 4, ty: 400 - 144 * 4 });
  await page.evaluate(() => { const a = (window as any).__app; a.liquify.brushPx = 60; a.liquify.strength = 1; a.settings.offsetPx = 0; });
  const t = await touch(page);
  await t('touchStart', [{ x: 180, y: 400 }]);
  for (let k = 1; k <= 8; k++) await t('touchMove', [{ x: 180 + 5 * k, y: 400 }]);
  await t('touchEnd', []);
  const r = await page.evaluate(async () => {
    const a = (window as any).__app;
    const blob: Blob = await a.exportPhoto();
    const bmp = await createImageBitmap(blob);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext('2d')!; ctx.drawImage(bmp, 0, 0);
    // 화면 (205,400) = 사진 (65.25, 144): 원래 밝은 칸 → 어두운 칸이 밀려옴
    return { w: bmp.width, h: bmp.height, type: blob.type, px: Array.from(ctx.getImageData(65, 144, 1, 1).data), top: Array.from(ctx.getImageData(16, 16, 1, 1).data) };
  });
  expect([r.w, r.h]).toEqual([1024, 768]);
  expect(r.type).toBe('image/jpeg');
  expect(r.px[0]).toBeLessThan(100);      // 원래 밝은 칸(230)에 어두운 칸이 밀려옴
  expect(r.top[0]).toBeGreaterThan(200);  // 위아래 뒤집히지 않음: (0,0) 칸은 밝음
});

test('피부 모드: 얼굴 탭 → 보정 슬라이더 활성, 하늘 탭 → 안내와 직접 영역 잡기', async ({ page }) => {
  const meta = JSON.parse(readFileSync('tests/fixtures/.cache/group.json', 'utf8'));
  await openWithPhoto(page, '/tests/fixtures/.cache/group.jpg');
  await page.getByRole('button', { name: '피부', exact: true }).click();
  const amount = page.locator('input[name=amount]');
  await expect(amount).toBeDisabled();
  const cam = await page.evaluate(() => (window as any).__app.camera);
  const toScreen = (p: { x: number; y: number }) => ({ x: p.x * cam.scale + cam.tx, y: p.y * cam.scale + cam.ty });
  const t = await touch(page);
  const face = toScreen(meta.faces[0]);
  await t('touchStart', [face]); await t('touchEnd', []);
  await expect(amount).toBeEnabled({ timeout: 15000 });
  expect(await page.evaluate(() => (window as any).__app.skin.edits.length)).toBe(1);

  const sky = toScreen(meta.sky);
  await t('touchStart', [sky]); await t('touchEnd', []);
  await expect(page.getByText('얼굴을 찾지 못했어요')).toBeVisible({ timeout: 15000 });
  await page.getByRole('button', { name: '직접 영역 잡기' }).click();
  expect(await page.evaluate(() => (window as any).__app.skin.selected.mask.kind)).toBe('ellipse');
  await expect(page.locator('.ellipse')).toBeVisible();
  await expect(amount).toBeEnabled();
});

test('직접 잡은 타원: 끌어서 이동, 되돌리기로 원위치', async ({ page }) => {
  await openWithPhoto(page);
  await page.getByRole('button', { name: '피부', exact: true }).click();
  await page.getByRole('button', { name: '직접 영역 잡기' }).click();
  const m0 = await page.evaluate(() => ({ ...(window as any).__app.skin.selected.mask }));
  const cam = await page.evaluate(() => (window as any).__app.camera);
  const c = { x: m0.cx * cam.scale + cam.tx, y: m0.cy * cam.scale + cam.ty };
  const t = await touch(page);
  await t('touchStart', [c]);
  for (let k = 1; k <= 5; k++) await t('touchMove', [{ x: c.x + 4 * k, y: c.y }]);
  await t('touchEnd', []);
  const m1 = await page.evaluate(() => ({ ...(window as any).__app.skin.selected.mask }));
  expect(m1.cx - m0.cx).toBeCloseTo(20 / cam.scale, 1);
  await page.getByRole('button', { name: '되돌리기' }).click();
  const m2 = await page.evaluate(() => ({ ...(window as any).__app.skin.selected.mask }));
  expect(m2.cx).toBeCloseTo(m0.cx, 3);
});
