import { expect, test } from 'vitest';
import { History } from '../../src/history';
import { SkinTool, maskBounds, maskContains, type SkinMask } from '../../src/tools/skin';
import type { Rect } from '../../src/types';

const ellipse: SkinMask = { kind: 'ellipse', cx: 100, cy: 200, rx: 30, ry: 40, rot: 0 };

function fakeLayer() {
  const calls: { n: number; dirty: Rect }[] = [];
  return { calls, update: (edits: unknown[], dirty: Rect) => calls.push({ n: edits.length, dirty }) };
}

test('maskBounds(ellipse)가 타원과 깃털 여유를 포함', () => {
  const b = maskBounds(ellipse);
  expect(b.x).toBeLessThan(70);
  expect(b.y).toBeLessThan(160);
  expect(b.x + b.w).toBeGreaterThan(130);
  expect(b.y + b.h).toBeGreaterThan(240);
});

test('maskContains: 타원 안/밖', () => {
  expect(maskContains(ellipse, { x: 100, y: 200 })).toBe(true);
  expect(maskContains(ellipse, { x: 100, y: 245 })).toBe(false);
});

test('maskContains: 얼굴 윤곽 안, 눈 영역도 얼굴로 본다', () => {
  const face: SkinMask = { kind: 'face', face: {
    box: { x: 0, y: 0, w: 100, h: 100 },
    oval: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }],
    exclude: [[{ x: 20, y: 20 }, { x: 40, y: 20 }, { x: 40, y: 30 }]],
  } };
  expect(maskContains(face, { x: 50, y: 50 })).toBe(true);
  expect(maskContains(face, { x: 35, y: 22 })).toBe(true);
  expect(maskContains(face, { x: 150, y: 50 })).toBe(false);
});

test('select: 새 보정(기본 50) 생성, 이력 1개, undo → 보정 없음', () => {
  const layer = fakeLayer();
  const h = new History();
  const tool = new SkinTool(layer, h, () => {});
  const e = tool.select(ellipse);
  expect(e.amount).toBe(50);
  expect(tool.edits.length).toBe(1);
  expect(h.canUndo).toBe(true);
  h.undo();
  expect(tool.edits.length).toBe(0);
  expect(layer.calls.at(-1)!.n).toBe(0);
});

test('setAmount 반복 후 commitAmount → 이력 1개, undo → 이전 amount', () => {
  const h = new History();
  const tool = new SkinTool(fakeLayer(), h, () => {});
  const e = tool.select(ellipse);
  const h0 = (h as any).stack.length;
  tool.setAmount(e.id, 60);
  tool.setAmount(e.id, 80);
  tool.commitAmount(e.id);
  expect((h as any).stack.length).toBe(h0 + 1);
  expect(tool.edits[0].amount).toBe(80);
  h.undo();
  expect(tool.edits[0].amount).toBe(50);
});

test('이미 보정한 얼굴을 다시 누르면 같은 보정을 고른다', () => {
  const tool = new SkinTool(fakeLayer(), new History(), () => {});
  const e = tool.select(ellipse);
  expect(tool.editAt({ x: 100, y: 200 })?.id).toBe(e.id);
  expect(tool.editAt({ x: 500, y: 500 })).toBeNull();
});

test('바뀐 영역만 다시 계산 (dirty = maskBounds)', () => {
  const layer = fakeLayer();
  const tool = new SkinTool(layer, new History(), () => {});
  tool.select(ellipse);
  expect(layer.calls.at(-1)!.dirty).toEqual(maskBounds(ellipse));
});
