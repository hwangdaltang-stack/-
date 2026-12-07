import { expect, test } from 'vitest';
import { targetSize } from '../../src/image/load';

test('가로 6000x4000 → 4032x2688', () => {
  expect(targetSize({ w: 6000, h: 4000 })).toEqual({ w: 4032, h: 2688 });
});
test('세로 4500x6000 → 3024x4032', () => {
  expect(targetSize({ w: 4500, h: 6000 })).toEqual({ w: 3024, h: 4032 });
});
test('작은 사진 1000x800 → 그대로', () => {
  expect(targetSize({ w: 1000, h: 800 })).toEqual({ w: 1000, h: 800 });
});
test('정확히 4032 → 그대로', () => {
  expect(targetSize({ w: 4032, h: 3024 })).toEqual({ w: 4032, h: 3024 });
});
