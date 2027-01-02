import { savedSpeakingFeedback, savedSpeakingSummary, type SpeakingWorkCard } from '@/lib/curriculum/portfolio-speaking.mjs';

/**
 * The four parts the learner saw when the answer was checked. My work and the
 * week page both show saved feedback with this. `heading` fits the page outline.
 */
export default function SavedSpeakingFeedback({ feedback, turns, heading: Heading = 'h3' }: {
  feedback: SpeakingWorkCard['feedback'];
  turns: { transcript?: string | null }[];
  heading?: 'h3' | 'h4';
}) {
  const saved = savedSpeakingFeedback(feedback);
  const summary = savedSpeakingSummary(feedback, turns);
  const hasParts = saved.fixes.length || saved.better || saved.sounds.length || saved.grammar.length;
  if (!hasParts) return summary ? <p className="text-sm leading-6 text-stone-700">{summary}</p> : null;
  return (
    <div className="space-y-3 text-sm leading-6 text-stone-800" data-testid="saved-speaking-feedback">
      {saved.fixes.length > 0 && (
        <section aria-label="Fix these" className="space-y-2 rounded-lg border border-indigo-200 bg-indigo-50/60 p-3">
          <Heading className="font-semibold text-indigo-950">Fix these</Heading>
          <ul className="space-y-2">
            {saved.fixes.map((fix) => (
              <li key={`${fix.before}-${fix.after}`}>
                <p className="font-semibold">&ldquo;{fix.before}&rdquo; → &ldquo;{fix.after}&rdquo;</p>
                {fix.reason && <p>{fix.reason}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {saved.better && (
        <section aria-label="Better" className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
          <Heading className="font-semibold text-emerald-950">Better</Heading>
          <p className="whitespace-pre-line">{saved.better}</p>
        </section>
      )}
      {saved.sounds.length > 0 && (
        <section aria-label="Sounds" className="rounded-lg border border-violet-200 bg-violet-50/60 p-3">
          <Heading className="font-semibold text-violet-950">Sounds</Heading>
          <p>The app found these words hard to understand. This is practice, not a mark.</p>
          <ul className="list-disc pl-5">
            {saved.sounds.map((item) => <li key={item.word}><strong>{item.word}</strong>{item.sentence ? ` — “${item.sentence}”` : ''}</li>)}
          </ul>
        </section>
      )}
      {saved.grammar.length > 0 && (
        <section aria-label="This week's grammar" className="rounded-lg border border-stone-200 p-3">
          <Heading className="font-semibold">This week&apos;s grammar</Heading>
          <ul>
            {saved.grammar.map((item) => (
              <li key={item.form}>
                {item.tried
                  ? <>You tried <strong>{item.form}</strong> here: “{item.tried}”</>
                  : <>{item.used ? '✓' : 'Not yet used:'} {item.form}{item.quote ? ` — “${item.quote}”` : ''}</>}
              </li>
            ))}
          </ul>
          {saved.grammarTip && <p>{saved.grammarTip}</p>}
        </section>
      )}
    </div>
  );
}
