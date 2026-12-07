import type { Page } from '@playwright/test';

export async function openWithPhoto(page: Page, url = '/tests/fixtures/grid-1024.png') {
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__app);
  await page.evaluate((u) => (window as any).__app.loadUrl(u), url);
}

export function setCamera(page: Page, cam: { scale: number; tx: number; ty: number }) {
  return page.evaluate((c) => (window as any).__app.setCamera(c), cam);
}

/** 화면 CSS 좌표의 픽셀 색 [r,g,b,a] */
export function pixel(page: Page, x: number, y: number): Promise<number[]> {
  return page.evaluate(([px, py]) => (window as any).__app.renderer.readScreenPixel({ x: px, y: py }), [x, y]);
}
