export interface HistoryEntry {
  bytes: number;
  undo(): void;
  dispose(): void;
}

/** 되돌리기 스택. 메모리 상한을 넘으면 가장 오래된 단계부터 버린다. redo 없음. */
export class History {
  private stack: HistoryEntry[] = [];
  private total = 0;
  private listeners = new Set<() => void>();

  constructor(readonly maxBytes = 200 * 1024 * 1024) {}

  get canUndo(): boolean { return this.stack.length > 0; }
  get bytes(): number { return this.total; }

  onChange(fn: () => void): void { this.listeners.add(fn); }
  private emit() { for (const fn of this.listeners) fn(); }

  push(e: HistoryEntry): void {
    this.stack.push(e);
    this.total += e.bytes;
    while (this.total > this.maxBytes && this.stack.length > 0) {
      const old = this.stack.shift()!;
      this.total -= old.bytes;
      old.dispose();
    }
    this.emit();
  }

  undo(): boolean {
    const e = this.stack.pop();
    if (!e) return false;
    this.total -= e.bytes;
    e.undo();
    e.dispose();
    this.emit();
    return true;
  }

  clear(): void {
    for (const e of this.stack) e.dispose();
    this.stack = [];
    this.total = 0;
    this.emit();
  }
}
