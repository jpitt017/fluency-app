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
          {form.forSpanishSpeakers && (
            <p className="text-small text-ink-soft"><span className="font-semibold text-ink">For Spanish speakers: </span>{form.forSpanishSpeakers}</p>
          )}
        </li>
      ))}
    </ul>
  );
}
