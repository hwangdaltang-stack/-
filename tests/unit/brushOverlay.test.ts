import { expect, test } from 'vitest';
import { brushPoint } from '../../src/ui/brushOverlay';

const view = { w: 390, h: 844 };
test('손가락보다 offset만큼 위', () => {
  expect(brushPoint({ x: 100, y: 300 }, 70, view)).toEqual({ x: 100, y: 230 });
});
test('화면 위쪽 끝을 넘지 않음', () => {
  expect(brushPoint({ x: 100, y: 30 }, 70, view)).toEqual({ x: 100, y: 0 });
});
test('offset 0이면 손가락 위치 그대로', () => {
  expect(brushPoint({ x: 100, y: 300 }, 0, view)).toEqual({ x: 100, y: 300 });
});
