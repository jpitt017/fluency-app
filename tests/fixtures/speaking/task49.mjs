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
    mustKeep: ['films'], mustNot: ['I now have', 'movies'],
  },
};
