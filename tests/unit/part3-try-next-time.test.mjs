import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPart3Feedback } from '../../lib/b1b2/part3-feedback.mjs';

test('E4: Try next time rewrites learner turn with missing phrase (grammatical gerund, no bare option)', () => {
  const r = buildPart3Feedback({
    conversation: [
      { role: 'user', content: 'I think chat to neighbours is good.' },
      { role: 'assistant', content: 'That is a good idea. Which other option do you like?' },
      { role: 'user', content: 'Maybe visit older neighbours.' },
    ],
    options: ['chatting to neighbours', 'visiting older neighbours', 'a group chat'],
    keyPhrases: ['So, shall we go with', 'What do you think?', 'Why do you think that?'],
  });
  assert.match(r.phraseLine, /Try next time:/);
  // Must include the missing phrase
  assert.match(r.phraseLine, /So, shall we go with/);
  // Must be grammatical (gerund, not bare "chat to neighbours")
  assert.match(r.phraseLine, /chatting to neighbours|visiting older neighbours/);
  assert.doesNotMatch(r.phraseLine, /go with chat to neighbours\?/);
  // Must rewrite a learner turn (arrow form)
  assert.match(r.phraseLine, /→/);
});
