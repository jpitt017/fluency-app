/**
 * Task 49 · 3.2: the Content cap. Two synthetic Week 1 stories, error-free and
 * on task, so length is the only thing that can hold the Content mark down.
 */
const story = `When I moved to Leeds three years ago, I had never lived away from my family before. I used to eat with my parents every evening, so the first weeks were lonely.

The biggest challenge I faced was the language. My colleagues spoke quickly, and I was too shy to ask them to repeat things.

Eventually, I joined a running club and made some very good friends there. Since then, I have felt much more confident.

Now I love my life here. When I look back on it, I am proud of what I did.`;

export const CAP_95 = { id: 'CAP_95', week: 1, type: 'story', keywords: [], wordRange: [120, 150], words: 95, capped: true, text: story, expected: [] };
export const CAP_105 = {
  ...CAP_95, id: 'CAP_105', words: 105, capped: false,
  text: story.replace('good friends there.', 'good friends there. They helped me to practise my English every single week.'),
};
export const LENGTH_CAP_FIXTURES = [CAP_95, CAP_105];
