import type { LearnItForm } from '@/lib/curriculum/learner-grammar';
import FormPicture from './FormPicture';

/** Step 2: one rule box for each form of the week (7.28). */
export default function LearnItBoxes({ forms }: { forms: LearnItForm[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2" data-testid="learn-it">
      {forms.map((form) => (
        <li key={form.form} className="space-y-2 rounded-card border border-line bg-white p-4">
          <h3 className="text-subheading font-semibold">{form.form}</h3>
          <FormPicture kind={form.picture} />
          <p className="text-body">{form.use}.</p>
          <p className="text-body"><span className="font-semibold">Form: </span>{form.pattern}</p>
          <p className="rounded-control bg-info-soft px-3 py-2 text-body">{form.example}</p>
          {typeof form.forSpanishSpeakers === 'string' && (
            <p className="text-small text-ink-soft"><span className="font-semibold text-ink">For Spanish speakers: </span>{form.forSpanishSpeakers}</p>
          )}
          {Array.isArray(form.forSpanishSpeakers) && (
            <div className="space-y-1 text-small">
              <p className="font-semibold">For Spanish speakers:</p>
              {form.forSpanishSpeakers.map(({ wrong, right, note }) => (
                <div key={wrong} data-testid="wrong-right">
                  <p><span aria-hidden="true" className="font-semibold text-error">✗ </span><span className="sr-only">Wrong: </span>{wrong}</p>
                  <p><span aria-hidden="true" className="font-semibold text-success">✓ </span><span className="sr-only">Right: </span>{right}</p>
                  {note && <p className="text-ink-soft">{note}</p>}
                </div>
              ))}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
