import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const meta = JSON.parse(readFileSync('tests/fixtures/.cache/group.json', 'utf8')) as {
  faces: { x: number; y: number; width: number }[]; sky: { x: number; y: number };
};

async function open(page: Page) {
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__app);
  await page.evaluate(() => (window as any).__app.loadUrl('/tests/fixtures/.cache/group.jpg'));
}

function detect(page: Page, p: { x: number; y: number }, viewRadius = 2000) {
  return page.evaluate(async ([pt, vr]) => {
    const { initFaceDetector, detectFaceAt } = await import('/src/tools/faceDetect.ts');
    await initFaceDetector();
    return detectFaceAt((window as any).__app.photo, pt, vr);
  }, [p, viewRadius] as const);
}

function inPoly(p: { x: number; y: number }, poly: { x: number; y: number }[]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

test('사진 폭 5% 얼굴 탭 → 얼굴 반환, 윤곽이 탭 점 포함', async ({ page }) => {
  await open(page);
  for (const f of meta.faces.filter((f) => f.width >= 200)) {
    const face = await detect(page, f);
    expect(face, `face at ${f.x},${f.y}`).not.toBeNull();
    expect(inPoly(f, face!.oval)).toBe(true);
    expect(face!.exclude.length).toBe(5);
  }
});

test('더 작은 얼굴(2.5%, 3.75%)도 잡힌다', async ({ page }) => {
  await open(page);
  for (const f of meta.faces.filter((f) => f.width < 200)) {
    const face = await detect(page, f);
    expect(face, `face at ${f.x},${f.y}`).not.toBeNull();
    expect(inPoly(f, face!.oval)).toBe(true);
  }
});

test('800% 확대 상태(보이는 반지름 ~53px)에서 얼굴 탭 → 얼굴 반환', async ({ page }) => {
  await open(page);
  const f = meta.faces[0];
  const face = await detect(page, f, 844 / 2 / 8);
  expect(face).not.toBeNull();
  expect(inPoly(f, face!.oval)).toBe(true);
});

test('배경(하늘) 탭 → null', async ({ page }) => {
  await open(page);
  expect(await detect(page, meta.sky)).toBeNull();
});

async function skinRegion(page: Page, r: { x: number; y: number; w: number; h: number }, which: 'skin' | 'photo') {
  return page.evaluate(([rect, w]) => (window as any).__app.skinLayer.readRegion(rect, w), [r, which] as const);
}

/** 5x5 평균을 뺀 고주파 분산 (밝기) */
function hfVariance(px: number[], w: number, h: number) {
  const L = (x: number, y: number) => { const i = (y * w + x) * 4; return 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; };
  let s = 0, n = 0;
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    let m = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) m += L(x + dx, y + dy);
    const d = L(x, y) - m / 25; s += d * d; n++;
  }
  return s / n;
}

test('보정 100: 볼 피부 고주파 30% 이상 감소, 눈·마스크 밖은 그대로', async ({ page }) => {
  await open(page);
  const f = meta.faces[0];
  const face = await detect(page, f);
  await page.evaluate((fc) => {
    const s = (window as any).__app.skin;
    const e = s.select({ kind: 'face', face: fc });
    s.setAmount(e.id, 100); s.commitAmount(e.id);
  }, face);
  const cheek = { x: Math.round(f.x - 62), y: Math.round(f.y - 12), w: 24, h: 24 }; // 왼쪽 볼 (입꼬리·주름 피함)
  const before = hfVariance(await skinRegion(page, cheek, 'photo'), 24, 24);
  const after = hfVariance(await skinRegion(page, cheek, 'skin'), 24, 24);
  expect(after).toBeLessThan(before * 0.7);

  const eyeCenters = [face!.exclude[0], face!.exclude[1]].map((poly) => ({
    x: Math.round(poly.reduce((a, p) => a + p.x, 0) / poly.length),
    y: Math.round(poly.reduce((a, p) => a + p.y, 0) / poly.length),
  }));
  for (const c of [...eyeCenters, { x: Math.round(f.x), y: Math.round(f.y + 500) }, meta.sky]) {
    const r = { x: c.x, y: c.y, w: 1, h: 1 };
    const a = await skinRegion(page, r, 'photo'), b = await skinRegion(page, r, 'skin');
    for (let i = 0; i < 3; i++) expect(Math.abs(a[i] - b[i]), `at ${c.x},${c.y}`).toBeLessThanOrEqual(1);
  }
});

test('보정본 화면은 피부 레이어를 보여준다 (원본 모드와 다름)', async ({ page }) => {
  await open(page);
  const f = meta.faces[0];
  const face = await detect(page, f);
  await page.evaluate((fc) => {
    const s = (window as any).__app.skin;
    const e = s.select({ kind: 'face', face: fc }); s.setAmount(e.id, 100); s.commitAmount(e.id);
  }, face);
  const diff = await page.evaluate(({ x, y }) => {
    const app = (window as any).__app;
    app.setCamera({ scale: 4, tx: 200 - x * 4, ty: 400 - y * 4 });
    let total = 0;
    for (let k = -20; k <= 20; k += 4) {
      app.renderer.setMode('edited');
      const a = app.renderer.readScreenPixel({ x: 200 + k, y: 400 });
      app.renderer.setMode('original');
      const b = app.renderer.readScreenPixel({ x: 200 + k, y: 400 });
      total += Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
    }
    app.renderer.setMode('edited');
    return total;
  }, { x: f.x - 50, y: f.y });
  expect(diff).toBeGreaterThan(0);
});

test('사진 처리 중 외부 도메인 요청 0건', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (u.protocol.startsWith('http') && u.hostname !== 'localhost') external.push(r.url()); });
  await open(page);
  await detect(page, meta.faces[0]);
  expect(external).toEqual([]);
});
