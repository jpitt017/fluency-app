/**
 * Writing-lab task rotation (INP hotfix, issue #186 follow-up).
 *
 * Pure module with no imports, safe to load in the browser: the selector builds
 * one index per rendered task list (a `useMemo` over its props) and then picks
 * the next prompt in constant time — no filtering of the bank, no content
 * validation and no localStorage work during render. The bank itself is indexed
 * once at module load in `writing-lab-tasks.mjs` (server only; the model and
 * the rest of the bank never reach this module).
 *
 * Ring order is the authored bank order, so the rotation stays deterministic
 * and identical to the previous `nextItemId` scan (each type has two tasks per
 * block, so "next" and "first other" always agree).
 */

/** @typedef {{ id: string, type: string }} WritingTaskRef */

/**
 * Build the per-type rings, id positions and id lookup once per task list.
 * @param {WritingTaskRef[]} tasks
 */
export function buildWritingTaskIndex(tasks = []) {
  const byType = new Map();
  const byId = new Map();
  const position = new Map();
  for (const task of tasks) {
    if (!task || typeof task.id !== 'string') continue;
    if (!byId.has(task.id)) byId.set(task.id, task);
    let ring = byType.get(task.type);
    if (!ring) {
      ring = [];
      byType.set(task.type, ring);
    }
    if (!position.has(task.id)) {
      position.set(task.id, ring.length);
      ring.push(task.id);
    }
  }
  return { byType, byId, position };
}

/** True when a type has a task to switch to besides the active one. */
export function writingTaskAvailable(index, type, activeId) {
  const ring = index?.byType?.get(type);
  if (!ring) return false;
  for (const id of ring) if (id !== activeId) return true;
  return false;
}

/**
 * The next task id of `type` in O(1): walk the ring from the active task and
 * skip the recent ids (the recent list is already capped by the caller).
 * Falls back exactly like the old scan — first other task, then the ring's
 * first task when everything else was used recently.
 * @returns {string | null}
 */
export function nextWritingTaskId(index, type, currentId, recentIds = []) {
  const ring = index?.byType?.get(type);
  if (!ring || ring.length === 0) return null;
  const recent = new Set(Array.isArray(recentIds) ? recentIds : []);
  // The position map spans every type, so it may only drive the walk when the
  // current task actually belongs to this ring; otherwise a cross-type switch
  // (review → article) would start mid-ring and skip the type's first task.
  const current = index.byId.get(currentId);
  const start = current && current.type === type && index.position.has(currentId)
    ? index.position.get(currentId)
    : -1;
  const size = ring.length;
  for (let step = 1; step <= size; step += 1) {
    const id = ring[(start + step + size) % size];
    if (id !== currentId && !recent.has(id)) return id;
  }
  const other = ring.find((id) => id !== currentId);
  return other ?? ring[0];
}
