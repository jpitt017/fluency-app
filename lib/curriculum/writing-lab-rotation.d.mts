export type WritingTaskRef = { id: string; type: string };
export type WritingTaskIndex<T extends WritingTaskRef = WritingTaskRef> = {
  byType: Map<string, string[]>;
  byId: Map<string, T>;
  position: Map<string, number>;
};
export function buildWritingTaskIndex<T extends WritingTaskRef>(tasks?: T[] | null): WritingTaskIndex<T>;
export function writingTaskAvailable(index: WritingTaskIndex | null, type: string, activeId: string): boolean;
export function nextWritingTaskId(
  index: WritingTaskIndex | null,
  type: string,
  currentId: string,
  recentIds?: string[],
): string | null;
