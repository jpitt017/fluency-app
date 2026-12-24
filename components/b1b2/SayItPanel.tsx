'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, Mic, Play, Square } from 'lucide-react';
import { SOUND_KEY, sayItHasAudio, sayItNoteParts, type SayItCheck, type SayItEntry } from '@/lib/curriculum/say-it';
import { CHOOSE_FIRST_HINT, SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import { SHOW_SOUND_SYMBOLS_LABEL, verdictPanelClass } from '@/lib/curriculum/learner-messages.mjs';
import { AI_VOICE_LABEL } from '@/lib/curriculum/listening-audio';
import { resolveAudioUrl } from '@/lib/b1b2/audio';
import { playRecordedAudio, stopActiveAudio } from '@/lib/b1b2/speech';
import { PLAYBACK_RATES } from './AudioTransportControls';
import { VerdictLabel } from './LearnerFeedback';
import OptionCards from './OptionCards';
import { useSelfRecording } from './useSelfRecording';

const [SLOW, NORMAL] = PLAYBACK_RATES;
const SMALL_BUTTON = `${SECONDARY_ACTION_BUTTON_CLASS} gap-1.5`;

function ListenButtons({ url, text }: { url: string; text: string }) {
  const [failed, setFailed] = useState(false);
  const play = async (rate: number) => {
    setFailed(false);
    setFailed(await playRecordedAudio(url, rate) === 'unavailable');
  };
  return (
    <>
      <button type="button" onClick={() => void play(NORMAL)} aria-label={`Listen: ${text}`} className={SMALL_BUTTON}><Play aria-hidden="true" className="h-4 w-4" />Listen</button>
      <button type="button" onClick={() => void play(SLOW)} aria-label={`Slow: ${text}`} className={SMALL_BUTTON}>Slow</button>
      {failed && <p role="status" className="order-last w-full text-small text-error">This audio could not play. Please try again later.</p>}
    </>
  );
}

function SayItLine({ entry, showSymbols }: { entry: SayItEntry; showSymbols: boolean }) {
  const { recording, seconds, url, error, start, stop } = useSelfRecording();
  const [checked, setChecked] = useState<string[]>([]);
  const audio = resolveAudioUrl(entry.audioUrl);
  const symbols = entry.ipa || entry.said;
  const selfChecks = ['I said the important words more strongly.', 'I copied the sound in the note.'];
  return (
    <li className="space-y-2 rounded-control border border-line bg-white p-3">
      <p className="text-body font-semibold">{entry.written}</p>
      <p className="text-body">{sayItNoteParts(entry.tip).map((part, index) => part.bold ? <strong key={index}>{part.text}</strong> : part.text)}</p>
      {showSymbols && symbols && <p className="text-body text-ink-soft"><span className="sr-only">Sound symbols: </span>{symbols}</p>}
      <div className="flex flex-wrap gap-2">
        {audio && <ListenButtons url={audio} text={entry.written} />}
        {recording ? (
          <button type="button" onClick={stop} className={SMALL_BUTTON}><Square aria-hidden="true" className="h-4 w-4" />Stop ({seconds}s)</button>
        ) : (
          <button type="button" onClick={() => { stopActiveAudio(); setChecked([]); void start(); }} aria-label={`${url ? 'Record again' : 'Record yourself'}: ${entry.written}`} className={SMALL_BUTTON}>
            <Mic aria-hidden="true" className="h-4 w-4" />{url ? 'Record again' : 'Record yourself'}
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-small text-error">{error}</p>}
      {url && !recording && (
        <div className="space-y-1">
          <audio controls src={url} aria-label={`Your recording: ${entry.written}`} className="h-11 w-full" />
          {selfChecks.map((label) => (
            <label key={label} className="flex min-h-11 items-center gap-3 text-small">
              <input
                type="checkbox"
                checked={checked.includes(label)}
                onChange={() => setChecked((list) => list.includes(label) ? list.filter((item) => item !== label) : [...list, label])}
                className="h-5 w-5 shrink-0 accent-primary"
              />
              {label}
            </label>
          ))}
        </div>
      )}
    </li>
  );
}

function QuickCheck({ check, week, signedIn }: { check: SayItCheck; week: number; signedIn: boolean }) {
  const [answer, setAnswer] = useState('');
  const [result, setResult] = useState<{ correct: boolean; correctAnswer: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Already an address on this site: it must not be turned into a clip address.
  const audio = check.audioUrl;

  async function mark() {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/week/grammar/say-it-check', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ week, id: check.id, answer }),
      });
      if (!response.ok) throw new Error(String(response.status));
      setResult(await response.json());
    } catch (failure) {
      console.error('[say-it] check failed:', failure);
      setError('We could not check your answer. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-answer-item className="space-y-3 rounded-control border border-line bg-white p-3">
      <p id={`${check.id}-question`} className="text-body font-semibold">{check.question}</p>
      {audio && <div className="flex flex-wrap gap-2"><ListenButtons url={audio} text={check.question} /></div>}
      <OptionCards name={check.id} options={check.options} value={answer} onChange={setAnswer} disabled={busy || Boolean(result)} labelledBy={`${check.id}-question`} result={result} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void mark()} disabled={!signedIn || !answer || busy || Boolean(result)} className={SMALL_BUTTON}>{busy ? 'Checking…' : 'Check'}</button>
        {signedIn && !answer && <span className="text-small text-ink-soft">{CHOOSE_FIRST_HINT}</span>}
      </div>
      {result && <p role="status" className={verdictPanelClass(result.correct ? 'correct' : 'wrong')}><VerdictLabel verdict={result.correct ? 'correct' : 'wrong'} /></p>}
      {error && <p role="alert" className="text-small text-error">{error}</p>}
    </div>
  );
}

/**
 * "Say it", under the rule boxes in Learn it (7.28, 7.41, 7.45); "Listen and
 * say" once the week has its recordings. It is optional and closed at first. Listen appears only beside a line that has a
 * recorded British clip; the device's own voice is never used.
 */
export default function SayItPanel({ entries, checks, week, signedIn }: { entries: SayItEntry[]; checks: SayItCheck[]; week: number; signedIn: boolean }) {
  const [showSymbols, setShowSymbols] = useState(false);
  useEffect(() => () => stopActiveAudio(), []);
  if (!entries.length) return null;
  return (
    <details className="group rounded-card border border-line bg-info-soft" data-testid="say-it">
      <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-2 px-4 py-3 text-body text-primary"><span className="min-w-0"><span className="font-semibold">{sayItHasAudio(entries) ? 'Listen and say' : 'Say it'}</span> <span className="whitespace-nowrap text-small">(optional, {entries.length} lines)</span></span><ChevronDown aria-hidden="true" className="h-5 w-5 shrink-0 transition group-open:rotate-180 motion-reduce:transition-none" /></summary>
      <div className="space-y-3 px-4 pb-4">
        {/* One key for the whole panel; symbols show only behind the button. */}
        <p className="text-small">
          <span className="font-semibold">Sound key: </span>
          {SOUND_KEY.map((sound, index) => (
            <span key={sound.spelling}>{index > 0 && ' · '}“{sound.spelling}” as in {sound.word}{showSymbols && ` ${sound.ipa}`}</span>
          ))}
        </p>
        {sayItHasAudio(entries) && <p className="text-small text-ink-soft">{AI_VOICE_LABEL}</p>}
        <button type="button" onClick={() => setShowSymbols((value) => !value)} aria-pressed={showSymbols} className="min-h-11 text-small font-semibold text-primary underline">
          {showSymbols ? 'Hide sound symbols' : SHOW_SOUND_SYMBOLS_LABEL}
        </button>
        <ul className="space-y-3">{entries.map((entry) => <SayItLine key={entry.written} entry={entry} showSymbols={showSymbols} />)}</ul>
        {checks.length > 0 && (
          <section aria-label="Quick check" className="space-y-3">
            <h3 className="text-subheading font-semibold">Quick check</h3>
            {checks.map((check) => <QuickCheck key={check.id} check={check} week={week} signedIn={signedIn} />)}
          </section>
        )}
      </div>
    </details>
  );
}
