import { expect, test } from 'vitest';
import { sizeFromSlider, sliderFromSize, strengthFromSlider, sliderFromStrength } from '../../src/ui/sliders';

test('붓 크기 슬라이더 양 끝 = 4px, 200px', () => {
  expect(sizeFromSlider(0)).toBeCloseTo(4, 6);
  expect(sizeFromSlider(1000)).toBeCloseTo(200, 6);
});
test('붓 크기: 작은 값 쪽이 촘촘함 (슬라이더 절반에서 30px 미만)', () => {
  expect(sizeFromSlider(500)).toBeLessThan(30);
});
test('세기 슬라이더 양 끝 = 1%, 100%, 절반에서 30% 미만', () => {
  expect(strengthFromSlider(0)).toBeCloseTo(0.01, 6);
  expect(strengthFromSlider(1000)).toBeCloseTo(1, 6);
  expect(strengthFromSlider(500)).toBeLessThan(0.3);
});
test('역변환 왕복', () => {
  for (const px of [4, 10, 40, 200]) expect(sizeFromSlider(sliderFromSize(px))).toBeCloseTo(px, 3);
  for (const s of [0.01, 0.1, 0.3, 1]) expect(strengthFromSlider(sliderFromStrength(s))).toBeCloseTo(s, 4);
});
