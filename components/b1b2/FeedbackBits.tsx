'use client';

import { useId, useState } from 'react';
import { computeWordDiff } from '@/lib/b1b2/diff';
import { expandContraction, sayItFor, splitContractions, type SayItEntry } from '@/lib/curriculum/say-it';
import { SHOW_SOUND_SYMBOLS_LABEL } from '@/lib/curriculum/learner-messages.mjs';
import { highlightSegments } from '@/lib/curriculum/example-highlight.mjs';
import { speakPhrase } from '@/lib/b1b2/speech';
import { useBritishVoice } from '@/lib/b1b2/use-british-voice';
import type { PerfectFormBox } from '@/lib/curriculum/form-box';

/** One IPA run (…/ˈhæftə/…) or the ordinary text around it. */
type IpaPart = { text?: string; ipa?: string };

/** Split prose on /…/ runs so each symbol can sit behind its own toggle. */
function splitIpaRuns(text: string): IpaPart[] {
  const source = String(text ?? '');
  const parts: IpaPart[] = [];
  let last = 0;
  for (const match of source.matchAll(/\/[^/\n]{1,60}\//g)) {
    const index = match.index ?? 0;
    if (index > last) parts.push({ text: source.slice(last, index) });
    parts.push({ ipa: match[0] });
    last = index + match[0].length;
  }
  if (!parts.length) return [{ text: source }];
  if (last < source.length) parts.push({ text: source.slice(last) });
  return parts;
}

/**
 * Sentence text whose sound symbols are hidden until the learner taps them
 * (task 37 · L3): the words come first, the symbols only on tap. Off by
 * default, one toggle per symbol, accessible name from the #163 catalogue.
 */
export function SoundSymbolText({ text, className = '' }: { text: string; className?: string }) {
  const [open, setOpen] = useState<number[]>([]);
  const parts = splitIpaRuns(text);
  let run = 0;
  return (
    <span className={className}>
      {parts.map((part, index) => {
        if (part.ipa === undefined) return <span key={index}>{part.text}</span>;
        const current = run++;
        const isOpen = open.includes(current);
        return (
          <button
            key={index}
            type="button"
            aria-expanded={isOpen}
            aria-label={isOpen ? 'Hide sound symbols' : SHOW_SOUND_SYMBOLS_LABEL}
            title={isOpen ? 'Hide sound symbols' : SHOW_SOUND_SYMBOLS_LABEL}
            onClick={() => setOpen((list) => (isOpen ? list.filter((i) => i !== current) : [...list, current]))}
            className="mx-0.5 rounded px-0.5 font-medium text-violet-800 underline decoration-dotted underline-offset-2"
          >
            {isOpen ? part.ipa : 'sound'}
          </button>
        );
      })}
    </span>
  );
}

/** The correct sentence with the words the learner missed highlighted. */
export function DiffSentence({ original, corrected, className = '' }: { original: string; corrected: string; className?: string }) {
  const tokens = computeWordDiff(original, corrected).filter((token) => token.type !== 'removed');
  return (
    <span className={className}>
      {tokens.map((token, index) => token.type === 'added' ? (
        <mark key={`${index}:${token.text}`} className="rounded bg-amber-200 px-0.5 text-amber-950">{token.text}</mark>
      ) : (
        <span key={`${index}:${token.text}`}>{token.text}</span>
      )).reduce<React.ReactNode[]>((nodes, node, index) => {
        if (index > 0) nodes.push(' ');
        nodes.push(node);
        return nodes;
      }, [])}
    </span>
  );
}

export function TryLabel({ tries, max = 2 }: { tries: number; max?: number }) {
  return <span className="text-sm text-stone-600">Try {Math.min(Math.max(tries, 1), max)} of {max}</span>;
}

/** Ask the pager to move on after the second wrong try. */
export function NextItemButton({ id }: { id: string }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new CustomEvent('practice:next-item', { detail: { id } }))}
      className="min-h-11 rounded-lg border border-indigo-300 px-4 py-2 text-sm font-semibold text-indigo-700"
    >
      Next item
    </button>
  );
}

/** A small pronunciation box for a week's grammar explanation. */
export function SayItBox({ entries }: { entries: SayItEntry[] }) {
  // Only offer a voice when the device has a British one; otherwise the
  // written form and the tip are the whole lesson (no American substitute).
  const britishVoice = useBritishVoice();
  const [showSymbols, setShowSymbols] = useState(false);
  if (!entries.length) return null;
  const hasSymbols = entries.some((entry) => entry.said || entry.ipa);
  return (
    <section aria-label="Say it" className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold text-indigo-950">Say it</h4>
        {hasSymbols && (
          <button
            type="button"
            onClick={() => setShowSymbols((v) => !v)}
            aria-pressed={showSymbols}
            className="min-h-11 text-xs font-semibold text-indigo-700 underline"
          >
            {showSymbols ? 'Hide sound symbols' : SHOW_SOUND_SYMBOLS_LABEL}
          </button>
        )}
      </div>
      <ul className="space-y-2">
        {entries.map((entry) => (
          <li key={`${entry.written}:${entry.said}`} className="rounded-lg bg-white p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              {britishVoice && (
                <button
                  type="button"
                  onClick={() => { void speakPhrase(entry.written); }}
                  className="min-h-11 shrink-0 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-sm font-semibold text-indigo-800"
                  aria-label={`Listen: ${entry.written}`}
                >
                  ▶ Listen
                </button>
              )}
              <p className="font-medium text-stone-900">{entry.written}</p>
            </div>
            <p className="mt-1 text-stone-700"><SoundSymbolText text={entry.tip} /></p>
            {showSymbols && (entry.said || entry.ipa) && (
              <p className="mt-1 text-sm text-stone-500">
                <span className="sr-only">Sound symbols: </span>
                {entry.ipa || entry.said}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Practice text with tappable contractions. Tapping shows the full form and
 * the matching "Say it" line, so the learner can connect spelling and sound.
 */
export function ContractionText({ text, sayIt, className = '' }: { text: string; sayIt?: SayItEntry[]; className?: string }) {
  const [active, setActive] = useState<number | null>(null);
  const baseId = useId();
  const parts = splitContractions(text);
  const activePart = active === null ? null : parts[active];
  const entry = activePart?.contraction ? sayItFor(sayIt, activePart.text) : null;
  return (
    <span className={className}>
      {parts.map((part, index) => part.contraction ? (
        <button
          key={`${index}:${part.text}`}
          type="button"
          aria-expanded={active === index}
          aria-controls={`${baseId}-contraction`}
          onClick={(event) => {
            // A contraction can sit inside a question's <label>; opening the
            // pronunciation note must not also choose that answer.
            event.preventDefault();
            setActive((current) => current === index ? null : index);
          }}
          className="rounded px-0.5 font-semibold text-indigo-800 underline decoration-dotted underline-offset-2"
        >
          {part.text}
        </button>
      ) : (
        <span key={`${index}:${part.text}`}>{part.text}</span>
      ))}
      {activePart?.contraction && (
        <span id={`${baseId}-contraction`} role="status" className="mt-1 block rounded-lg border border-indigo-200 bg-indigo-50 p-2 text-sm font-normal text-indigo-950">
          <strong>{activePart.text}</strong> = {expandContraction(activePart.text)}
          {entry && (
            <span className="block">
              Say it: {entry.written}{' '}
              <details className="inline-block align-baseline">
                <summary className="cursor-pointer text-xs font-semibold text-indigo-700 underline">{SHOW_SOUND_SYMBOLS_LABEL}</summary>
                <span className="ml-1 text-violet-900">{entry.said}</span>
              </details>
              . <SoundSymbolText text={entry.tip} />
            </span>
          )}
        </span>
      )}
    </span>
  );
}

/** The pattern, three forms and contracted example for a perfect-tense card. */
export function FormBox({ formBox }: { formBox: PerfectFormBox }) {
  const britishVoice = useBritishVoice();
  return (
    <div className="space-y-1 rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-950">
      <p className="font-semibold">Form</p>
      <p>{formBox.line}</p>
      {formBox.like && <p>Like: {formBox.like}.</p>}
      {formBox.sayIt && (
        // A <details> inside <p> is auto-closed by the HTML parser, which
        // desyncs hydration (React #418); a block container keeps the tree.
        <div>
          Say it: <span className="font-medium">{formBox.sayIt.written}</span>{' '}
          <details className="inline-block align-baseline">
            <summary className="cursor-pointer text-xs font-semibold text-indigo-700 underline">{SHOW_SOUND_SYMBOLS_LABEL}</summary>
            <span className="ml-1 text-violet-900">{formBox.sayIt.ipa}</span>
          </details>
          {britishVoice && (
            <button
              type="button"
              onClick={() => { void speakPhrase(formBox.sayIt!.written); }}
              className="ml-2 min-h-11 font-semibold text-indigo-700 underline"
              aria-label={`Listen: ${formBox.sayIt.written}`}
            >
              ▶ Listen
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** A vocabulary example with the key word or phrase (including inflections) bolded. */
export function ExampleWithWord({ example, word, className = '' }: { example: string; word: string; className?: string }) {
  const segments = highlightSegments(example, word);
  return (
    <span className={className}>
      {segments.map((segment, index) => segment.bold
        ? <strong key={index}>{segment.text}</strong>
        : <span key={index}>{segment.text}</span>)}
    </span>
  );
}
