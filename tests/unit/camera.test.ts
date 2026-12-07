import { describe, expect, test } from 'vitest';
import {
  MAX_SCALE,
  clampCamera,
  fitCamera,
  imageToScreen,
  pinchCamera,
  screenToImage,
  type Camera,
} from '../../src/view/camera';

const img = { w: 4032, h: 3024 };
const view = { w: 390, h: 844 };

describe('camera', () => {
  test('왕복 변환 오차 < 0.01px (배율 0.1~8)', () => {
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const scale of [0.1, 0.5, 1, 4, 8]) {
      const cam: Camera = { scale, tx: rnd() * 1000 - 500, ty: rnd() * 1000 - 500 };
      for (let i = 0; i < 100; i++) {
        const p = { x: rnd() * 4032, y: rnd() * 3024 };
        const back = screenToImage(cam, imageToScreen(cam, p));
        expect(Math.abs(back.x - p.x)).toBeLessThan(0.01);
        expect(Math.abs(back.y - p.y)).toBeLessThan(0.01);
      }
    }
  });

  test('fitCamera: 4032x3024를 390x844에 맞추면 scale≈390/4032, 세로 가운데', () => {
    const cam = fitCamera(img, view);
    expect(cam.scale).toBeCloseTo(390 / 4032, 6);
    expect(cam.tx).toBeCloseTo(0, 6);
    const shownH = 3024 * cam.scale;
    expect(cam.ty).toBeCloseTo((844 - shownH) / 2, 6);
  });

  test('pinch: 두 손가락 간격 4배 → scale 4배, 중점 아래 사진 좌표 불변(오차<0.01)', () => {
    const start = fitCamera(img, view);
    const a0 = { x: 180, y: 420 }, b0 = { x: 210, y: 420 };
    const a1 = { x: 135, y: 420 }, b1 = { x: 255, y: 420 };
    const mid = { x: 195, y: 420 };
    const before = screenToImage(start, mid);
    const cam = pinchCamera(start, a0, b0, a1, b1, img, view);
    expect(cam.scale / start.scale).toBeCloseTo(4, 6);
    const after = screenToImage(cam, mid);
    expect(Math.abs(after.x - before.x)).toBeLessThan(0.01);
    expect(Math.abs(after.y - before.y)).toBeLessThan(0.01);
  });

  test('clamp: scale 20 요청 → 8', () => {
    expect(MAX_SCALE).toBe(8);
    const cam = clampCamera({ scale: 20, tx: 0, ty: 0 }, img, view);
    expect(cam.scale).toBe(8);
  });

  test('clamp: 맞춤보다 작게 축소 요청 → 맞춤 배율', () => {
    const fit = fitCamera(img, view);
    const cam = clampCamera({ scale: fit.scale / 3, tx: 0, ty: 0 }, img, view);
    expect(cam.scale).toBeCloseTo(fit.scale, 9);
    expect(cam.tx).toBeCloseTo(fit.tx, 6);
    expect(cam.ty).toBeCloseTo(fit.ty, 6);
  });

  test('clamp: 사진을 화면 밖으로 완전히 밀면 가장자리가 화면 안에 남음', () => {
    const cam = clampCamera({ scale: 2, tx: 100000, ty: -100000 }, img, view);
    // 사진 왼쪽 끝은 화면 왼쪽보다 오른쪽으로 갈 수 없고, 아래 끝은 화면 아래보다 위로 갈 수 없다
    expect(cam.tx).toBeLessThanOrEqual(0);
    expect(cam.ty + img.h * cam.scale).toBeGreaterThanOrEqual(view.h);
    // 화면은 여전히 사진으로 가득
    expect(cam.tx + img.w * cam.scale).toBeGreaterThanOrEqual(view.w);
    expect(cam.ty).toBeLessThanOrEqual(0);
  });
});
