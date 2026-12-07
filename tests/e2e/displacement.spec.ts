import { expect, test } from '@playwright/test';
import { openWithPhoto } from './helpers';

/** 페이지 안에서 256x256 변형 맵을 만들어 fn을 실행 */
async function run<T>(page: import('@playwright/test').Page, body: string): Promise<T> {
  await openWithPhoto(page);
  return page.evaluate(async (src) => {
    const { DisplacementField } = await import('/src/render/displacement.ts');
    const r = (window as any).__app.renderer;
    const f = new DisplacementField(r.gl, { w: 256, h: 256 }, r.caps);
    const at = (x: number, y: number) => {
      const d = f.readRegion({ x, y, w: 1, h: 1 });
      return [d[0], d[1]];
    };
    const maxAbs = (a: Float32Array) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    // eslint-disable-next-line no-new-func
    return await new Function('f', 'at', 'maxAbs', `return (async () => { ${src} })()`)(f, at, maxAbs);
  }, body);
}

test('push 후 붓 반경 밖의 D는 모두 0', async ({ page }) => {
  const out = await run<number[]>(page, `
    f.push({x:128,y:128},{x:4,y:0},20,1);
    const all = f.readRegion({x:0,y:0,w:256,h:256});
    let worst = 0;
    for (let y=0;y<256;y++) for (let x=0;x<256;x++) {
      const dx=x+0.5-128, dy=y+0.5-128;
      if (Math.hypot(dx,dy) > 20.5) worst = Math.max(worst, Math.abs(all[(y*256+x)*2]), Math.abs(all[(y*256+x)*2+1]));
    }
    return [worst];`);
  expect(out[0]).toBe(0);
});

test('push 중심의 D ≈ −s·v (오차 2%)', async ({ page }) => {
  const d = await run<number[]>(page, `f.push({x:128.5,y:128.5},{x:4,y:-2},20,0.5); return at(128,128);`);
  expect(d[0]).toBeCloseTo(-2, 1);
  expect(Math.abs(d[0] + 2)).toBeLessThan(0.04);
  expect(Math.abs(d[1] - 1)).toBeLessThan(0.02);
});

test('세기 0.01이면 중심 이동량이 세기 1의 1%', async ({ page }) => {
  const d = await run<number[]>(page, `
    f.push({x:128.5,y:128.5},{x:10,y:0},20,1); const a = at(128,128)[0];
    const g = new (f.constructor)(f.gl, {w:256,h:256}, f.caps);
    g.push({x:128.5,y:128.5},{x:10,y:0},20,0.01);
    const b = g.readRegion({x:128,y:128,w:1,h:1})[0];
    return [a,b];`);
  expect(d[1] / d[0]).toBeCloseTo(0.01, 3);
});

test('사진 모서리(0,0)에서 push → 반환 Rect가 사진 안, 오류 없음', async ({ page }) => {
  const r = await run<{ x: number; y: number; w: number; h: number }>(page, `return f.push({x:0,y:0},{x:3,y:3},30,1);`);
  expect(r.x).toBeGreaterThanOrEqual(0);
  expect(r.y).toBeGreaterThanOrEqual(0);
  expect(r.x + r.w).toBeLessThanOrEqual(256);
  expect(r.y + r.h).toBeLessThanOrEqual(256);
  expect(r.w).toBeGreaterThan(0);
});

test('beginStroke → push 3회 → takeStrokePatch → restore → D가 시작 전과 일치', async ({ page }) => {
  const worst = await run<number>(page, `
    f.push({x:100,y:100},{x:5,y:0},25,1);               // 이전 획
    const before = f.readRegion({x:0,y:0,w:256,h:256});
    f.beginStroke();
    const r1 = f.push({x:110,y:100},{x:3,y:1},25,1);
    const r2 = f.push({x:113,y:101},{x:3,y:1},25,1);
    const r3 = f.push({x:116,y:102},{x:3,y:1},25,1);
    const x0=Math.min(r1.x,r2.x,r3.x), y0=Math.min(r1.y,r2.y,r3.y);
    const x1=Math.max(r1.x+r1.w,r2.x+r2.w,r3.x+r3.w), y1=Math.max(r1.y+r1.h,r2.y+r2.h,r3.y+r3.h);
    const patch = f.takeStrokePatch({x:x0,y:y0,w:x1-x0,h:y1-y0});
    if (maxAbs(f.readRegion({x:0,y:0,w:256,h:256}).map((v,i)=>v-before[i])) === 0) return -1; // 획이 아무것도 안 바꿈
    f.restore(patch);
    const after = f.readRegion({x:0,y:0,w:256,h:256});
    return maxAbs(after.map((v,i)=>v-before[i]));`);
  expect(worst).toBeGreaterThanOrEqual(0);
  expect(worst).toBeLessThan(1e-3);
});

test('cancelStroke → 획 시작 전과 일치', async ({ page }) => {
  const worst = await run<number>(page, `
    const before = f.readRegion({x:0,y:0,w:256,h:256});
    f.beginStroke();
    const r = f.push({x:60,y:60},{x:6,y:6},20,1);
    f.cancelStroke(r);
    return maxAbs(f.readRegion({x:0,y:0,w:256,h:256}).map((v,i)=>v-before[i]));`);
  expect(worst).toBeLessThan(1e-3);
});
