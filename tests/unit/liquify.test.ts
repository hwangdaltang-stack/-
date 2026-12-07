import { expect, test } from 'vitest';
import { brushRadiusImage, splitSegment } from '../../src/tools/liquify';

test('brushRadiusImage(4, scale 4) === 1', () => {
  expect(brushRadiusImage(4, { scale: 4, tx: 0, ty: 0 })).toBe(1);
});

test('splitSegment: 길이 10, radius 4 → 간격 ≤ 1인 점 10개 이상, 마지막 = to', () => {
  const from = { x: 0, y: 0 }, to = { x: 6, y: 8 };
  const pts = splitSegment(from, to, 4);
  expect(pts.length).toBeGreaterThanOrEqual(10);
  expect(pts.at(-1)).toEqual(to);
  let prev = from;
  for (const p of pts) {
    expect(Math.hypot(p.x - prev.x, p.y - prev.y)).toBeLessThanOrEqual(1 + 1e-9);
    prev = p;
  }
});

test('splitSegment: 움직임 없으면 빈 배열', () => {
  expect(splitSegment({ x: 1, y: 1 }, { x: 1, y: 1 }, 4)).toEqual([]);
});
