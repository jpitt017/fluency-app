'use client';

import { UNSCORED } from '@/lib/curriculum/week-practice.mjs';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';

type Page = { id: string; content: ReactNode };

/**
 * One question at a time inside a practice step. The page panels stay mounted
 * but hidden, so moving between items or steps never discards a draft or its
 * feedback. The step itself remains separately navigable, including when a
 * learner wants to finish a partial practice.
 */
export default function PracticeItemPager({
  label,
  items,
  initiallyAnswered,
  visibleIds,
  selectedItemId,
  onSelectItem,
  onPositionChange,
  unit = 'Item',
  previousLabel,
  nextLabel,
  showPrevious = true,
  marks,
  navigation = true,
}: {
  label: string;
  items: Page[];
  initiallyAnswered: Record<string, unknown>;
  /** Adaptive items can disappear from navigation without losing their state. */
  visibleIds?: ReadonlySet<string>;
  /** Optional controlled selection for a caller that remembers its position. */
  selectedItemId?: string;
  onSelectItem?: (id: string) => void;
  onPositionChange?: (position: { index: number; total: number; isLast: boolean; id: string }) => void;
  /** "Item" for grammar/vocabulary, "Question" for input, "Word" for the check. */
  unit?: string;
  previousLabel?: string;
  nextLabel?: string;
  showPrevious?: boolean;
  /** Right or not, by item id: shows numbered chips with ✓ and ✗ (7.48). */
  marks?: Record<string, boolean | typeof UNSCORED>;
  /** False when the task bar at the bottom of the screen moves the items. */
  navigation?: boolean;
}) {
  const baseId = useId();
  const unitLower = unit.toLowerCase();
  const previousText = previousLabel ?? `Previous ${unitLower}`;
  const nextText = nextLabel ?? `Next ${unitLower}`;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const visible = visibleIds ? items.filter((item) => visibleIds.has(item.id)) : items;
  const [localSelectedId, setLocalSelectedId] = useState(() =>
    visible.find((item) => !Object.hasOwn(initiallyAnswered, item.id))?.id ?? visible[0]?.id ?? '',
  );
  const [focusRequest, setFocusRequest] = useState(0);
  const selectedIndex = Math.max(0, visible.findIndex((item) => item.id === (selectedItemId ?? localSelectedId)));
  const total = visible.length;
  const isLast = total === 0 || selectedIndex >= total - 1;

  const currentId = visible[selectedIndex]?.id ?? '';

  useEffect(() => {
    onPositionChange?.({ index: selectedIndex, total, isLast, id: currentId });
  }, [onPositionChange, selectedIndex, total, isLast, currentId]);

  // The chips are one row that scrolls sideways on a phone. Keep the open one in
  // view by moving the row only, never the page.
  useEffect(() => {
    if (!marks) return;
    const tab = tabRefs.current[selectedIndex];
    const row = tab?.parentElement;
    if (!tab || !row) return;
    row.scrollLeft = tab.offsetLeft - row.offsetLeft - (row.clientWidth - tab.clientWidth) / 2;
  }, [marks, selectedIndex]);

  // Only an explicit Previous/Next item action moves focus or scrolls. Entering
  // a step still follows the existing step-heading navigation and ordinary
  // visits never move the page. Keep the current item clear of the sticky bar.
  useEffect(() => {
    if (!focusRequest) return;
    const heading = headingRef.current;
    if (!heading) return;
    heading.focus({ preventScroll: true });
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    heading.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'start' });
  }, [focusRequest]);

  function show(index: number, focusHeading = false) {
    const item = visible[index];
    if (!item) return;
    if (onSelectItem) onSelectItem(item.id);
    else setLocalSelectedId(item.id);
    if (focusHeading) setFocusRequest((value) => value + 1);
  }

  // Feedback's "Next item" button belongs to a question, not to the pager.
  // Only the pager that contains that question moves.
  useEffect(() => {
    function onNextItem(event: Event) {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      const index = visible.findIndex((item) => item.id === id);
      if (index >= 0 && index < visible.length - 1) show(index + 1, true);
    }
    function onSelect(event: Event) {
      const detail = (event as CustomEvent<{ id?: string; focus?: boolean }>).detail;
      if (!detail?.id) return;
      const index = visible.findIndex((item) => item.id === detail.id);
      if (index >= 0) show(index, detail.focus ?? true);
    }
    window.addEventListener('practice:next-item', onNextItem);
    window.addEventListener('practice:select-item', onSelect);
    return () => {
      window.removeEventListener('practice:next-item', onNextItem);
      window.removeEventListener('practice:select-item', onSelect);
    };
  });

  // The progress bar is a real tab list: one tab stop, arrow keys to move, and
  // Home/End to jump. A mouse or touch user can tap any segment directly.
  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let next = index;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % total;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index + total - 1) % total;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = total - 1;
    else return;
    event.preventDefault();
    show(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <div className="space-y-2">
      {total > 0 && (
        <>
          <h4 ref={headingRef} tabIndex={-1} aria-live="polite" className="scroll-mt-20 text-sm font-semibold text-stone-700">
            {unit} {selectedIndex + 1} of {total}
          </h4>
          <div
            role="progressbar"
            aria-label={`${label} ${unitLower} position`}
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={selectedIndex + 1}
            aria-valuetext={`${unit} ${selectedIndex + 1} of ${total}`}
            className="sr-only"
          />
          <div
            role="tablist"
            aria-label={`${label} ${unitLower} progress`}
            className={marks ? '-mx-1 flex gap-2 overflow-x-auto px-1 py-1 sm:flex-wrap' : 'grid gap-1'}
            style={marks ? undefined : { gridTemplateColumns: 'repeat(auto-fit, minmax(1.5rem, 1fr))' }}
          >
            {visible.map((item, index) => {
              const panelIndex = items.indexOf(item);
              const mark = marks?.[item.id];
              const selected = index === selectedIndex;
              return (
                <button
                  key={item.id}
                  ref={(node) => { tabRefs.current[index] = node; }}
                  type="button"
                  role="tab"
                  id={`${baseId}-tab-${panelIndex}`}
                  aria-label={`Go to ${unitLower} ${index + 1} of ${total}${mark === undefined ? '' : mark === UNSCORED ? ', done' : mark ? ', right' : ', not right'}`}
                  aria-selected={index === selectedIndex}
                  aria-controls={`${baseId}-panel-${panelIndex}`}
                  tabIndex={index === selectedIndex ? 0 : -1}
                  onClick={() => show(index)}
                  onKeyDown={(event) => onTabKeyDown(event, index)}
                  className={marks
                    ? `inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-full border px-3 text-small font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${selected ? 'ring-2 ring-primary ring-offset-1' : ''} ${
                      mark === undefined || mark === UNSCORED ? (selected ? 'border-primary bg-primary-soft text-primary' : 'border-line-strong bg-white text-ink')
                        : mark ? 'border-success bg-success-soft text-success' : 'border-error bg-error-soft text-error'}`
                    : 'flex min-h-11 min-w-6 items-center rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700'}
                >
                  {marks ? <><span>{index + 1}</span>{mark !== undefined && <span aria-hidden="true">{mark === UNSCORED ? '–' : mark ? '✓' : '✗'}</span>}</> :
                  <span aria-hidden="true" className={`block h-2 w-full rounded-full ${index <= selectedIndex ? 'bg-indigo-600' : 'bg-stone-200'}`} />}
                </button>
              );
            })}
          </div>
        </>
      )}
      {items.map((item, index) => {
        const position = visible.indexOf(item);
        return (
          <div
            key={item.id}
            role="tabpanel"
            id={`${baseId}-panel-${index}`}
            aria-labelledby={position < 0 ? undefined : `${baseId}-tab-${index}`}
            tabIndex={position >= 0 && position === selectedIndex ? 0 : -1}
            hidden={position < 0 || position !== selectedIndex}
          >
            {item.content}
          </div>
        );
      })}
      {navigation && total > 0 && (
        <div role="group" aria-label={`${label} ${unitLower} navigation`} className={`flex gap-2 ${showPrevious ? 'justify-between' : 'justify-end'}`}>
          {showPrevious && (
            <button
              type="button"
              disabled={selectedIndex === 0}
              onClick={() => show(selectedIndex - 1, true)}
              className="min-h-11 rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold disabled:opacity-40"
            >
              {previousText}
            </button>
          )}
          <button
            type="button"
            disabled={isLast}
            onClick={() => show(selectedIndex + 1, true)}
            className={isLast
              ? 'min-h-11 rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-500 disabled:opacity-40'
              : ACTION_BUTTON_CLASS}
          >
            {nextText}
          </button>
        </div>
      )}
    </div>
  );
}
