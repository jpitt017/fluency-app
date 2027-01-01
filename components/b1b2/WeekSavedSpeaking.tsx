import SavedSpeakingFeedback from './SavedSpeakingFeedback';
import SpeakingRecording from './SpeakingRecording';
import type { WeekSavedSpeakingItem } from '@/lib/curriculum/week-saved-speaking.mjs';

/** Server-loaded speaking for this week, from any device. Nothing when empty. */
export default function WeekSavedSpeaking({ items }: { items: WeekSavedSpeakingItem[] }) {
  if (!items.length) return null;
  return <section aria-label="Saved speaking this week" data-testid="week-saved-speaking" className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/60 p-4">
    <h3 className="font-semibold">Saved speaking this week</h3>
    <p className="text-xs text-stone-600">Saved to your account, on any device.</p>
    <ul className="space-y-3">
      {items.map((item) => <li key={item.id} className="space-y-1">
        <p className="text-sm font-medium text-stone-700">{item.label}{item.createdAt && <span className="font-normal text-stone-500"> · {new Date(item.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>}</p>
        {item.transcript && <p className="text-sm text-stone-700">“{item.transcript}”</p>}
        {item.href && <SpeakingRecording recordingUrl={item.href} deleted={item.deleted} label={item.label} />}
        {item.feedback && <details data-testid="week-saved-feedback" className="rounded-lg border border-stone-200 bg-white px-3 py-1">
          <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-semibold text-indigo-700">See feedback<span className="sr-only">: {item.label}</span></summary>
          <div className="break-words pb-2 pt-1"><SavedSpeakingFeedback feedback={item.feedback} turns={item.turns} heading="h4" /></div>
        </details>}
      </li>)}
    </ul>
  </section>;
}
