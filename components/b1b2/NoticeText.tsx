'use client';

import { useState, type Ref } from 'react';
import { splitNotice } from '@/lib/curriculum/notice-forms.mjs';

/**
 * The See it text with this week's forms on a soft background (7.52). Tap one
 * and its name opens beside it, inside the line, so nothing covers the text.
 */
export default function NoticeText({ text, forms, textRef }: { text: string; forms: { text: string; form: string }[]; textRef?: Ref<HTMLParagraphElement> }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="space-y-2">
      <p ref={textRef} id="grammar-examples" tabIndex={-1} className="scroll-mt-20 whitespace-pre-line rounded-control border border-line bg-white p-4 text-body leading-[1.7]">
        {splitNotice(text, forms).map((part, index) => part.form ? (
          <span key={index}>
            <button
              type="button"
              aria-expanded={open === index}
              onClick={() => setOpen(open === index ? null : index)}
              onKeyDown={(event) => { if (event.key === 'Escape') setOpen(null); }}
              className="inline rounded-sm bg-primary-soft px-0.5 text-left font-medium leading-[inherit] text-ink underline decoration-primary decoration-dotted underline-offset-4"
            >
              {part.text}
            </button>
            {open === index && <span role="status" className="mx-1 inline-block whitespace-nowrap rounded-sm bg-primary px-1.5 py-0.5 text-small font-semibold text-white">{part.form}</span>}
          </span>
        ) : <span key={index}>{part.text}</span>)}
      </p>
      <p className="text-small text-ink-soft">Tap a marked phrase to see the name of the form.</p>
    </div>
  );
}
