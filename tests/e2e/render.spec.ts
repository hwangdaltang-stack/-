import { expect, test } from '@playwright/test';
import { openWithPhoto, pixel, setCamera } from './helpers';

// grid-1024.png: 32px 체크무늬. (x//32 + y//32) 짝수 = 밝음(230), 홀수 = 어두움(30)
test('격자 사진: scale 1에서 사진 좌표 색이 화면 같은 위치에 나온다', async ({ page }) => {
  await openWithPhoto(page);
  const cam = await setCamera(page, { scale: 1, tx: 0, ty: 0 }); // 세로는 화면보다 작아 가운데 정렬됨
  expect((await pixel(page, cam.tx + 16, cam.ty + 16))[0]).toBeGreaterThan(200); // (0,0) 칸: 밝음
  expect((await pixel(page, cam.tx + 48, cam.ty + 16))[0]).toBeLessThan(60);     // (1,0) 칸: 어두움
});

test('800% 확대: 사진 한 칸(32px)이 화면 256 CSS px, 칸 경계 전환이 8 CSS px 이내', async ({ page }) => {
  await openWithPhoto(page);
  // 사진 (32,0) 경계가 화면 x=100에 오도록
  await setCamera(page, { scale: 8, tx: 100 - 32 * 8, ty: -8 });
  expect((await pixel(page, 100 - 6, 50))[0]).toBeGreaterThan(200); // 경계 왼쪽(밝음)
  expect((await pixel(page, 100 + 6, 50))[0]).toBeLessThan(60);     // 경계 오른쪽(어두움)
  expect((await pixel(page, 100 + 200, 50))[0]).toBeLessThan(60);   // 같은 칸 안
});

test('WebGL2를 못 쓰는 폰 → 안내 문구', async ({ page }) => {
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    // @ts-ignore
    HTMLCanvasElement.prototype.getContext = function (type: string, ...rest: unknown[]) {
      if (type === 'webgl2') return null;
      // @ts-ignore
      return orig.call(this, type, ...rest);
    };
  });
  await page.goto('/');
  await expect(page.getByText('이 폰에서는 보정 화면을 열 수 없어요')).toBeVisible();
});

test('그래픽 컨텍스트 손실 → 안내 문구', async ({ page }) => {
  await openWithPhoto(page);
  await page.evaluate(() => {
    const c = document.querySelector('canvas#view') as HTMLCanvasElement;
    c.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
  });
  await expect(page.getByText('이 폰에서는 보정 화면을 열 수 없어요')).toBeVisible();
});

test('아이폰 크기 스크린샷', async ({ page }) => {
  await openWithPhoto(page);
  await page.screenshot({ path: 'test-results/render-iphone.png' });
});
