/**
 * Task 50: good fixes the code used to throw away. All sentences are invented.
 *
 * `fixed`: [text, the model's suggestions, what the learner must see].
 * A suggestion is [words, new words, reason]. A second `speakingOnly` flag marks
 * a case that only speaking feedback had wrong.
 * `kept`: [text, words, a wrong change of the same kind, the model's reason].
 */
const perfect = 'Use the present perfect with since.';
const wish = 'After wish, use could, not can.';
const comparative = "'Better' is already the comparative form; 'more' is not needed.";
const plural = 'Plural subjects take the base form (places become).';

export const TASK50_RECOVERIES = [
  {
    // Task 50b: the model corrects two mistakes but explains only one.
    id: 'half-explained-agreement',
    // The rule is in speaking only. Writing has no code check for these wrong
    // changes: there only the second opinion can refuse them.
    keptSkills: ['speaking'],
    fixed: [
      ['Some places becomes too full because cheap flights.', [['Some places becomes too full because cheap flights.', 'Some places become too full because of cheap flights.', "Use 'because of' before a noun."]], 'Some places become too full because of cheap flights.'],
      ['He like football and I buyed a ball.', [['He like football and I buyed a ball.', 'He likes football and I bought a ball.', 'The past of buy is bought.']], 'He likes football and I bought a ball.'],
      ['Nobody want to walk when it rain.', [['Nobody want to walk when it rain.', 'Nobody wants to walk when it rains.', "Use 'wants' with nobody."]], 'Nobody wants to walk when it rains.'],
      ['She work in a shop and I eated there.', [['She work in a shop and I eated there.', 'She works in a shop and I ate there.', 'The past of eat is ate.']], 'She works in a shop and I ate there.'],
      ['My friends lives near the sea because the weather.', [['My friends lives near the sea because the weather.', 'My friends live near the sea because of the weather.', "Use 'because of' before a noun."]], 'My friends live near the sea because of the weather.'],
    ],
    kept: [
      ['Does he like football at school?', 'he like', 'he likes', 'Improve this.'],
      ['We watched it rain all day.', 'it rain', 'it rains', 'Improve this.'],
      ['One of my friends lives near the sea.', 'friends lives', 'friends live', 'Improve this.'],
      ['The news makes me sad.', 'news makes', 'news make', 'Improve this.'],
      ['They suggest that he go home early.', 'he go', 'he goes', 'Improve this.'],
    ],
  },
  {
    id: 'contraction-or-full-form',
    fixed: [
      ['I live in this street since then, and I like it.', [['I live in this street since then', "I've lived in this street since then", perfect], ['I live in this street since then, and I like it.', 'I have lived in this street since then, and I like it.', perfect]], 'I have lived in this street since then, and I like it.'],
      ['We know each other since school, and we still talk.', [['We know each other since school', "We've known each other since school", perfect], ['We know each other since school, and we still talk.', 'We have known each other since school, and we still talk.', perfect]], 'We have known each other since school, and we still talk.'],
      ['They work in this shop since May, but they want to leave.', [['They work in this shop since May, but they want to leave.', 'They have worked in this shop since May, but they want to leave.', perfect], ['They work in this shop since May', "They've worked in this shop since May", perfect]], 'They have worked in this shop since May, but they want to leave.'],
    ],
    kept: [
      ["I've lived here since May.", "I've lived", 'I have lived', 'Use the full form.'],
      ['We have known each other since school.', 'We have known', "We've known", 'Use the short form.'],
    ],
  },
  {
    id: 'wish-could',
    fixed: [
      ['I wish I can speak better English.', [['I wish I can speak', 'I wish I could speak', wish]], 'I wish I could speak better English.'],
      ['My sister is far away. I wish she can visit us more often.', [['she can visit', 'she could visit', wish]], 'My sister is far away. I wish she could visit us more often.'],
      ['If only we can stay longer!', [['we can stay', 'we could stay', 'After if only, use could, not can.']], 'If only we could stay longer!'],
    ],
    kept: [
      ['I can speak three languages.', 'I can speak', 'I could speak', 'Use could.'],
      ['I wish I could stay, but I can call you tomorrow.', 'I can call', 'I could call', wish],
      ['I hope you can come on Friday.', 'you can come', 'you could come', 'Use could after hope.'],
    ],
  },
  {
    id: 'explain-to-me',
    fixed: [
      ['The doctor explained me the results.', [['The doctor explained me the results.', 'The doctor explained the results to me.', "Say 'explain something to someone'."]], 'The doctor explained the results to me.'],
      ['My boss explained us the new rules and we was happy.', [['explained us the new rules', 'explained the new rules to us', "Use 'explain something to someone'."], ['we was', 'we were', 'Use were with we.']], 'My boss explained the new rules to us and we were happy.'],
      ['Can you explain me how it works?', [['explain me how', 'explain to me how', "Say 'explain to me how'."]], 'Can you explain to me how it works?'],
      ['She explained them her idea.', [], 'She explained her idea to them.'],
    ],
    kept: [
      ['The doctor explained the results to me.', 'explained the results to me', 'explained me the results', 'Use the shorter form.'],
      ['She told me the results.', 'told me the results', 'told the results to me', 'Word order.'],
      ['He explained her idea to us.', 'explained her idea', 'explained the idea to her', "Use 'explain something to someone'."],
    ],
  },
  {
    id: 'double-comparative',
    fixed: [
      ["If it rains, I'll watch videos to cook more better.", [['more better', 'better', comparative]], "If it rains, I'll watch videos to cook better."],
      ["If I move to the centre, I'll have a more bigger kitchen.", [['more bigger', 'bigger', "'Bigger' is already the comparative form; 'more' is not needed."]], "If I move to the centre, I'll have a bigger kitchen."],
      ["If we leave now, we'll get home more earlier.", [['get home more earlier', 'get home earlier', "'Earlier' is already the comparative form; 'more' is not needed."]], "If we leave now, we'll get home earlier."],
    ],
    kept: [
      ["If I have time, I'll cook more.", 'cook more', 'cook', "Remove 'more'."],
      ["If it rains, I'll wear a warmer coat.", 'a warmer coat', 'a warm coat', "Use 'warm' here."],
    ],
  },
  {
    id: 'because-of-noun',
    fixed: [
      ['Some places becomes too full because cheap flights.', [['Some places becomes too full because cheap flights.', 'Some places become too full because of cheap flights.', `${plural} Use 'because of' before a noun.`]], 'Some places become too full because of cheap flights.'],
      ['We stayed at home because the rain.', [['We stayed at home because the rain.', 'We stayed at home because of the rain.', 'Add the missing word. Because of goes before a noun.']], 'We stayed at home because of the rain.'],
      ['I love this town because the food and the weather.', [['because the food and the weather', 'because of the food and the weather', 'A small change is needed.']], 'I love this town because of the food and the weather.'],
    ],
    kept: [
      ['We stayed at home because the rain was heavy.', 'because the rain', 'because of the rain', "Use 'because of' before a noun."],
      ['I like it because people talk to you.', 'because people', 'because of people', "Use 'because of' before a noun."],
      ['The town is full because cheap flights bring tourists.', 'because cheap flights', 'because of cheap flights', "Use 'because of' before a noun."],
      ['I was late because traffic stopped.', 'because traffic', 'because of traffic', "Use 'because of' before a noun."],
    ],
  },
  {
    id: 'other-parts-of-a-suggestion',
    fixed: [
      ['Many cafe in my street is run by families and I go to shopping on Saturdays.', [['Many cafe in my street is run by families and I go to shopping on Saturdays.', 'Many cafes in my street are run by families and I go shopping on Saturdays.', 'Use the plural after many (cafes), with are.']], 'Many cafes in my street are run by families and I go shopping on Saturdays.'],
      ['He like football and I buyed a ball.', [['He like football and I buyed a ball', 'He likes football and I bought a ball', 'Use likes with he; the past of buy is bought.']], 'He likes football and I bought a ball.'],
      ['Nobody want to walk when it rain.', [['Nobody want to walk when it rain.', 'Nobody wants to walk when it rains.', 'Use wants with nobody and rains with it.']], 'Nobody wants to walk when it rains.'],
    ],
    kept: [
      // The part next to our own fix is wrong, so only our own fix may stay.
      ['Nobody want my old phone.', 'Nobody want my old phone', 'Nobody wants the old phone', 'Use wants with nobody.', 'Nobody wants my old phone.'],
      ['Nobody want cheap shoes.', 'Nobody want cheap shoes', 'Nobody wants expensive shoes', 'Use wants with nobody.', 'Nobody wants cheap shoes.'],
      ['Nobody need my help.', 'Nobody need my help', 'Nobody needs the help', 'Use needs with nobody.', 'Nobody needs my help.'],
    ],
  },
];

/** The correct sentences above, for the correct-English list. */
export const TASK50_KEPT = TASK50_RECOVERIES.flatMap((group) => group.kept.filter((item) => item.length === 4).map(([text]) => text));
