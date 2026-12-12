export interface DiffableText {
  toString(): string;
  delete(index: number, length: number): void;
  insert(index: number, text: string): void;
}

export function applyTextDiff(text: DiffableText, next: string): void {
  const current = text.toString();
  if (current === next) return;
  let start = 0;
  const startLimit = Math.min(current.length, next.length);
  while (start < startLimit && current[start] === next[start]) start += 1;
  let end = 0;
  while (
    end < current.length - start &&
    end < next.length - start &&
    current[current.length - 1 - end] === next[next.length - 1 - end]
  ) {
    end += 1;
  }
  const remove = current.length - start - end;
  if (remove > 0) text.delete(start, remove);
  const insert = next.slice(start, next.length - end);
  if (insert.length > 0) text.insert(start, insert);
}
