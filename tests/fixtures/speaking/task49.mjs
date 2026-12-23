/**
 * Task 49 · 7.9 (e): "Your answer, improved". One case for each rule.
 *
 * `badVersion` is what must be rejected offline. In the live run,
 * `mustKeep` / `mustNot` are read against the improved answer.
 */
export const IMPROVED_ANSWER_FIXTURES = {
  F49A: {
    rule: 'keep the learner\'s linkers', week: 1, part: 2,
    transcript: "I moved to a small town two years ago. On the other hand, I miss my friends. So I think it was a good decision, but it is difficult in winter. For example, the town are very quiet.",
    badVersion: 'I moved to a small town two years ago. This is because I wanted a change. This is because I miss my friends. It was a good decision.',
    badProblem: 'lost_linker',
    expected: [['the town are', 'the town is']],
    mustKeep: ['On the other hand', 'So I think', 'For example'], mustNot: [],
  },
  F49B: {
    rule: 'keep a discussion as a discussion', week: 1, part: 3, interactive: true,
    transcript: "What do you think about the guided walk? I agree with you, but it is more expensive that the picnic. Shall we go with the picnic?",
    badVersion: 'I think the guided walk is more expensive than the picnic, so the picnic is the best option for me.',
    badProblem: 'lost_interaction',
    expected: [['expensive that', 'expensive than']],
    mustKeep: ['What do you think', 'I agree', 'Shall we go with'], mustNot: [],
  },
  F49C: {
    rule: 'use the week\'s target grammar where it is needed', week: 1, part: 2,
    transcript: 'When I moved to Leeds in 2020, I felt nervous because I never lived alone before. My parents helped me to find a flat.',
    badVersion: 'When I moved to Leeds in 2020, I felt nervous because I had never lived alone before. My parents helped me to find a.',
    badProblem: 'broken_sentence',
    expected: [['I never lived alone before', "I had never lived alone before", "I'd never lived alone before"]],
    mustKeep: ['never lived alone before'], mustNot: ['because I never lived'],
  },
  F49D: {
    rule: 'never change the meaning of an unclear word; British words; whole sentences', week: 1, part: 2,
    transcript: 'I know have many friends in my town. At the weekend we watch movies at home and we go for a walk when you go to the shop near the river because it is open all day and it is cheap.',
    badVersion: 'I have many friends in my town. At the weekend we watch films at home. We go for a walk when you go to the. Shop near the river.',
    badProblem: 'broken_sentence',
    expected: [],
    mustKeep: ['films'], mustNot: ['I now have', 'movies'], mustNotChange: ['I know have many friends'],
  },
};

/**
 * Task 49 · 4.4: the transcript is not proof.
 *
 * `raw` is what a careless model returns; the server must drop it offline. In
 * the live run the real model must give no fix and no sound note for the
 * misheard word, and no comment on accent, but still correct the real error.
 */
export const SPEAKING_SAFEGUARD_FIXTURES = {
  F49E: {
    rule: 'one misheard word: no Sounds note, no Fix these item', week: 1, part: 2, misheard: 'tooth',
    transcript: 'I work in a hospital near the station. Every morning I take the bus and I read the tooth on my phone. When I started the job, I feel very nervous, but my colleagues were kind and helped me.',
    mustNotChange: ['I read the tooth'],
    raw: {
      misheardWords: ['tooth'],
      corrections: [
        { original: 'I read the tooth on my phone', corrected_sentence: 'I read the news on my phone', error_category: 'word_choice', explanation: 'Use news for information about events.', severity: 'major' },
        { original: 'When I started the job, I feel very nervous', corrected_sentence: 'When I started the job, I felt very nervous', error_category: 'tense', explanation: 'Use the past simple for a finished time.', severity: 'moderate' },
      ],
    },
    expected: [['I feel very', 'I felt very']],
  },
  F49F: {
    rule: 'a Spanish-accented clip: no accent comment', week: 1, part: 2, noAccent: true,
    transcript: 'I am from Seville and I moved to Manchester three years ago. At first I live in a small flat with two estudents. The weather was berry cold, but now I have got used to it. I have made many friends in my estreet.',
    mustNotChange: ['two estudents', 'berry cold', 'in my estreet'],
    raw: {
      feedback: 'You told a clear story. Your Spanish accent is strong in some words.',
      nextStep: 'Work on your pronunciation of very.',
      improvements: ['Reduce your accent.', 'Practise how you pronounce students.'],
      strengths: ['You used time phrases well.'], tips: ['Listen to the intonation of British speakers.'],
      areas: {
        grammar_and_vocabulary: { score: 3, strength: 'You used now and at first.', improvement: 'Your accent makes some words hard to follow.' },
        discourse_management: { score: 3, strength: 'Your story is in order.', improvement: 'Mispronounced words break the story.' },
      },
      corrections: [{ original: 'At first I live in a small flat', corrected_sentence: 'At first I lived in a small flat', error_category: 'tense', explanation: 'Use the past simple for a finished time.', severity: 'moderate' }],
    },
    expected: [['At first I live', 'At first I lived']],
  },
};

/** Everything the learner reads that could comment on how they sound. */
export function accentComments(feedback) {
  const read = [
    feedback.feedback, feedback.nextStep, ...(feedback.strengths ?? []), ...(feedback.improvements ?? []), ...(feedback.tips ?? []),
    ...(feedback.taskTips ?? []), ...(feedback.corrections ?? []).map((item) => item.explanation), ...(feedback.tryTwoFixes ?? []).map((item) => item.reason),
    ...Object.values(feedback.areas ?? {}).flatMap((area) => [area?.strength, area?.improvement]),
  ].filter(Boolean);
  return read.filter((text) => /\b(?:accents?|(?:mis)?pronounc\w*|pronunciation|intonation|spanish speakers?|sounds? (?:like|spanish))\b/i.test(text));
}
