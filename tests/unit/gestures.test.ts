import { beforeEach, expect, test } from 'vitest';
import { GestureRouter, type GestureHandlers } from '../../src/view/gestures';

let log: string[];
let r: GestureRouter;
beforeEach(() => {
  log = [];
  const h: GestureHandlers = {
    strokeStart: () => log.push('strokeStart'),
    strokeMove: () => log.push('strokeMove'),
    strokeEnd: () => log.push('strokeEnd'),
    strokeCancel: () => log.push('strokeCancel'),
    pinchStart: () => log.push('pinchStart'),
    pinchMove: () => log.push('pinchMove'),
    pinchEnd: () => log.push('pinchEnd'),
  };
  r = new GestureRouter(h);
});
const P = (x: number, y = 0) => ({ x, y });

test('한 손가락 down/move/up → strokeStart, strokeMove, strokeEnd', () => {
  r.down(1, P(0)); r.move(1, P(5)); r.up(1);
  expect(log).toEqual(['strokeStart', 'strokeMove', 'strokeEnd']);
});

test('획 중 두 번째 손가락 → strokeCancel, pinchStart 순서', () => {
  r.down(1, P(0)); r.move(1, P(5)); r.down(2, P(50));
  expect(log).toEqual(['strokeStart', 'strokeMove', 'strokeCancel', 'pinchStart']);
  r.move(2, P(60));
  expect(log.at(-1)).toBe('pinchMove');
});

test('핀치 후 한 손가락만 남아 움직여도 stroke 이벤트 없음', () => {
  r.down(1, P(0)); r.down(2, P(50)); r.up(2);
  expect(log).toEqual(['strokeStart', 'strokeCancel', 'pinchStart', 'pinchEnd']);
  r.move(1, P(10)); r.up(1);
  expect(log).toEqual(['strokeStart', 'strokeCancel', 'pinchStart', 'pinchEnd']);
});

test('모두 뗀 뒤 새 한 손가락 → 다시 strokeStart', () => {
  r.down(1, P(0)); r.down(2, P(50)); r.up(1); r.up(2);
  log = [];
  r.down(3, P(0));
  expect(log).toEqual(['strokeStart']);
});

test('pointercancel → 진행 중 획 strokeCancel', () => {
  r.down(1, P(0)); r.move(1, P(3)); r.cancel(1);
  expect(log).toEqual(['strokeStart', 'strokeMove', 'strokeCancel']);
});

test('세 번째 손가락은 무시', () => {
  r.down(1, P(0)); r.down(2, P(50)); log = [];
  r.down(3, P(100)); r.move(3, P(110));
  expect(log).toEqual([]);
});
