import { expect, test } from 'vitest';
import { History, type HistoryEntry } from '../../src/history';

function entry(name: string, bytes: number, log: string[]): HistoryEntry {
  return { bytes, undo: () => log.push('undo ' + name), dispose: () => log.push('dispose ' + name) };
}

test('History: undo는 최근 것부터 1개씩, 비면 false', () => {
  const log: string[] = [];
  const h = new History(1000);
  h.push(entry('a', 10, log));
  h.push(entry('b', 10, log));
  expect(h.undo()).toBe(true);
  expect(h.undo()).toBe(true);
  expect(h.undo()).toBe(false);
  expect(log).toEqual(['undo b', 'dispose b', 'undo a', 'dispose a']);
  expect(h.canUndo).toBe(false);
});

test('History: 상한 초과 시 가장 오래된 항목 dispose되고 undo 불가', () => {
  const log: string[] = [];
  const h = new History(25);
  h.push(entry('a', 10, log));
  h.push(entry('b', 10, log));
  h.push(entry('c', 10, log));
  expect(log).toEqual(['dispose a']);
  expect(h.bytes).toBe(20);
  h.undo(); h.undo();
  expect(h.undo()).toBe(false);
  expect(log).not.toContain('undo a');
});

test('History: 기본 상한 200MB', () => {
  expect(new History().maxBytes).toBe(200 * 1024 * 1024);
});

test('History: clear는 모두 dispose', () => {
  const log: string[] = [];
  const h = new History();
  h.push(entry('a', 1, log)); h.push(entry('b', 1, log));
  h.clear();
  expect(log.sort()).toEqual(['dispose a', 'dispose b']);
  expect(h.canUndo).toBe(false);
});
