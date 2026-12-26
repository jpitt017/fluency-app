import { Ban, CircleAlert, CircleCheck, CircleHelp, CircleX, Lightbulb, Link2, ArrowRight, Check, MessageCircleQuestion, MessageSquareQuote, Square } from 'lucide-react';
import type { FormPictureKind } from '@/lib/curriculum/learner-grammar';

/** Guesses and reported words (from Week 5). "required" is for rules, so a guess with must has its own picture. */
type PictureKind = FormPictureKind | 'almost-sure-yes' | 'maybe-true' | 'almost-sure-no' | 'reported-words';

const NOW = 200;
const Point = ({ x, soft = false }: { x: number; soft?: boolean }) => <circle cx={x} cy={18} r={6} className={soft ? 'fill-white stroke-ink-soft' : 'fill-primary stroke-primary'} strokeWidth={2} />;
const Bar = ({ from, to, dashed = false }: { from: number; to: number; dashed?: boolean }) => <line x1={from} x2={to} y1={18} y2={18} strokeWidth={8} strokeLinecap="round" strokeDasharray={dashed ? '1 13' : undefined} className="stroke-primary/50" />;

/** What each timeline draws, and the same thing in words for a screen reader. */
const TIMELINES: Partial<Record<PictureKind, { text: string; marks: React.ReactNode }>> = {
  'past-finished': { text: 'One finished point in the past.', marks: <Point x={90} /> },
  'past-background': { text: 'A long action in the past, with a short event in the middle.', marks: <><Bar from={50} to={150} /><Point x={100} soft /></> },
  'past-earlier': { text: 'Two points in the past. This form is the earlier one.', marks: <><Point x={60} /><Point x={130} soft /></> },
  'past-to-now': { text: 'A line from the past up to now.', marks: <><Bar from={70} to={NOW} /><Point x={NOW} /></> },
  'past-to-now-going': { text: 'A line from the past up to now that is still going on.', marks: <><Bar from={70} to={NOW} /><Bar from={NOW + 12} to={250} dashed /></> },
  'past-habit': { text: 'The same action many times in the past, but not now.', marks: <>{[40, 70, 100, 130].map((x) => <Point key={x} x={x} />)}</> },
  'future-plan': { text: 'A plan made before now for a time in the future.', marks: <><Point x={140} soft /><Bar from={150} to={258} dashed /><Point x={270} /></> },
  'future-arranged': { text: 'A fixed date in the future.', marks: <><rect x={256} y={6} width={24} height={24} rx={4} className="fill-white stroke-primary" strokeWidth={2} /><path d="M262 18l5 5 8-10" className="fill-none stroke-primary" strokeWidth={3} /></> },
  'future-now': { text: 'A decision or opinion now about the future.', marks: <><Point x={NOW} /><Bar from={NOW + 14} to={270} dashed /></> },
  'future-timetable': { text: 'A fixed time in the future, like a timetable.', marks: <><circle cx={268} cy={18} r={12} className="fill-white stroke-primary" strokeWidth={2} /><path d="M268 11v7h6" className="fill-none stroke-primary" strokeWidth={2.5} /></> },
  'now-regular': { text: 'Something that happens again and again, or is always true.', marks: <>{[110, 155, NOW, 245, 290].map((x) => <Point key={x} x={x} />)}</> },
};

const ICONS: Partial<Record<PictureKind, { text: string; Icon: typeof Ban; words: string }>> = {
  required: { text: 'You need to do it.', Icon: CircleAlert, words: 'necessary' },
  forbidden: { text: 'Do not do it.', Icon: Ban, words: 'not allowed' },
  optional: { text: 'You can choose.', Icon: Square, words: 'your choice' },
  advice: { text: 'A good idea.', Icon: Lightbulb, words: 'a good idea' },
  possible: { text: 'It is possible or allowed.', Icon: Check, words: 'possible' },
  question: { text: 'A question.', Icon: CircleHelp, words: 'asking' },
  receives: { text: 'The action comes from this person or thing.', Icon: ArrowRight, words: 'who did it' },
  joins: { text: 'It joins two ideas about one thing.', Icon: Link2, words: 'one thing + more information' },
  'almost-sure-yes': { text: 'A guess: you are almost sure that it is true.', Icon: CircleCheck, words: 'almost sure: yes' },
  'maybe-true': { text: 'A guess: it is possible, but you are not sure.', Icon: MessageCircleQuestion, words: 'possible' },
  'almost-sure-no': { text: 'A guess: you are almost sure that it is not true.', Icon: CircleX, words: 'almost sure: no' },
  'reported-words': { text: 'You say what another person said.', Icon: MessageSquareQuote, words: 'someone’s words' },
};

const BARS: Partial<Record<PictureKind, { text: string; rows: [string, string][] }>> = {
  chance: { text: 'Zero: always true. First: possible. Second: not likely.', rows: [['0', 'w-full'], ['1', 'w-1/2'], ['2', 'w-1/12']] },
  compares: { text: 'One thing has more than the other; one has the most.', rows: [['', 'w-1/4'], ['-er', 'w-1/2'], ['-est', 'w-full']] },
};

/** The small timeline or picture at the top of a rule box (7.28). */
export default function FormPicture({ kind }: { kind: PictureKind }) {
  const timeline = TIMELINES[kind];
  if (timeline) {
    return (
      <svg viewBox="0 0 320 54" role="img" aria-label={timeline.text} className="block w-full max-w-xs" data-form-picture={kind}>
        <line x1={8} x2={306} y1={18} y2={18} strokeWidth={2} className="stroke-line-strong" />
        <path d="M304 12l9 6-9 6z" className="fill-line-strong" />
        <line x1={NOW} x2={NOW} y1={4} y2={32} strokeWidth={2} className="stroke-ink-soft" />
        {timeline.marks}
        <g aria-hidden="true" className="fill-ink-soft text-[14px]"><text x={8} y={50}>past</text><text x={NOW} y={50} textAnchor="middle">now</text><text x={312} y={50} textAnchor="end">future</text></g>
      </svg>
    );
  }
  const icon = ICONS[kind];
  if (icon) {
    return (
      <p role="img" aria-label={icon.text} data-form-picture={kind} className="flex items-center gap-2 text-small text-ink-soft">
        <icon.Icon aria-hidden="true" className="h-7 w-7 text-primary" /> {icon.words}
      </p>
    );
  }
  const bars = BARS[kind]!;
  return (
    <div role="img" aria-label={bars.text} data-form-picture={kind} className="max-w-xs space-y-1 text-small text-ink-soft">
      {bars.rows.map(([name, width]) => (
        <div key={width} className="flex items-center gap-2"><span className="w-8">{name}</span><span className="h-3 flex-1"><span className={`block h-3 rounded-full bg-primary/60 ${width}`} /></span></div>
      ))}
    </div>
  );
}
