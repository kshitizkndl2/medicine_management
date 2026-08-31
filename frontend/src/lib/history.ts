export interface HistoryGroup<T> {
  listNumber: number;
  items: T[];
}

export function groupHistory<T>(
  items: T[],
  getListNumber: (item: T) => number,
): HistoryGroup<T>[] {
  const groups = new Map<number, T[]>();
  for (const item of items) {
    const listNumber = getListNumber(item);
    groups.set(listNumber, [...(groups.get(listNumber) ?? []), item]);
  }
  return [...groups.entries()]
    .sort(([left], [right]) => right - left)
    .map(([listNumber, groupedItems]) => ({ listNumber, items: groupedItems }));
}
