/**
 * Task 50: correct English that was changed, and real mistakes of the same kind
 * that must still be corrected. All sentences are invented.
 *
 * `correct`: [text, words, the wrong change, the model's reason].
 * `mistakes`: [text, words, the right change, the model's reason].
 */
const past = 'Use the past simple for a finished past time.';
const presentToPast = 'Use the past simple because the action is finished in the past.';
const optionalThat = "The clause needs the conjunction 'that' to link it.";
const than = "A comparative needs a verb after 'than'.";
const continuous = 'For repeated actions over a period up to now, use the present perfect continuous (have been + -ing).';
const article = 'Singular countable nouns need an article (a/an).';

export const TASK50_RULES = [
  {
    id: 'noun-time',
    correct: [
      ['Thank you for your help last week. There are two things I need to tell you.', 'There are', 'There were', past],
      ['Thanks for your email yesterday. There are two questions I want to ask.', 'I want to ask', 'I wanted to ask', past],
      ['I have been thinking about our conversation last weekend.', 'I have been thinking about our conversation last weekend.', 'I was thinking about our conversation last weekend.', 'Do not use the present perfect with a specific past time; use the past.'],
      ["Thanks for your message last night. I am free on Friday, and I'd love to come.", 'I am free', 'I was free', past],
      ['Thank you for the lovely dinner last Saturday. We have some photos for you.', 'We have some photos', 'We had some photos', past],
      ['I am writing about our meeting last month. There is a problem with the date.', 'There is a problem', 'There was a problem', past],
      ['Thanks for coming to my party yesterday. You are a great friend.', 'You are', 'You were', past],
      ['Since our chat last week, I feel much calmer.', 'I feel', 'I felt', past],
    ],
    mistakes: [
      ['Last week I need help with my homework.', 'I need', 'I needed', past],
      ['Yesterday there are two problems at work.', 'there are', 'there were', past],
      ['Thanks for your email yesterday. Last night I read it and then I go to bed.', 'I go', 'I went', past],
      ['I go to the party last night.', 'I go', 'I went', past],
      ['We have our last exam yesterday.', 'We have', 'We had', past],
    ],
  },
  {
    id: 'optional-that',
    correct: [
      ['I lost my job in March. In the end, I am happy it happened.', 'I am happy it happened.', 'I am happy that it happened.', optionalThat],
      ['Finally, I have a job I like.', 'a job I like', 'a job that I like', optionalThat],
      ['I think you are right about the flat.', 'I think you are right', 'I think that you are right', optionalThat],
      ['We are glad the neighbours are quiet.', 'We are glad the neighbours', 'We are glad that the neighbours', optionalThat],
      ['She told me she was tired.', 'She told me she was tired.', 'She told me that she was tired.', optionalThat],
      ["I'm sorry you couldn't come.", 'sorry you', 'sorry that you', optionalThat],
    ],
    mistakes: [
      ['I have a friend lives in Leeds.', 'a friend lives', 'a friend that lives', "Use 'that' as the subject of the relative clause."],
      ['The book what I bought is very long.', 'The book what I bought', 'The book that I bought', "Use 'that' in a relative clause, not 'what'."],
      ['There is a bus goes to the beach.', 'a bus goes', 'a bus that goes', "Use 'that' as the subject of the relative clause."],
    ],
  },
  {
    id: 'than-last-year',
    correct: [
      ['She is taller than last year.', 'She is taller than last year.', 'She is taller than she was last year.', than],
      ['My English is better than last summer.', 'than last summer', 'than it was last summer', than],
      ['The flat is more expensive than two years ago.', 'than two years ago', 'than it was two years ago', than],
      ['I feel much happier than before.', 'happier than before', 'happier than I was before', than],
      ['The buses are fuller than last month.', 'fuller than last month', 'fuller than they were last month', than],
      ['Our street is quieter than ten years ago.', 'than ten years ago', 'than it was ten years ago', than],
    ],
    mistakes: [
      ['She is more tall than last year.', 'more tall', 'taller', "Use the short comparative form: taller, not 'more tall'."],
      ['My flat is cheaper that last year.', 'cheaper that', 'cheaper than', "Use 'than' after a comparative, not 'that'."],
      ['Food is more expensive that last year.', 'more expensive that', 'more expensive than', "Use 'than' after a comparative, not 'that'."],
    ],
  },
  {
    id: 'perfect-continuous',
    correct: [
      ['We have cleaned the kitchen every day this week.', 'We have cleaned the kitchen every day this week.', 'We have been cleaning the kitchen every day this week.', continuous],
      ['I have studied English for three years.', 'have studied', 'have been studying', continuous],
      ['She has worked from home since January.', 'She has worked', 'She has been working', continuous],
      ["I've cooked dinner every night this week.", "I've cooked", "I've been cooking", continuous],
      ['They have lived in Bilbao since 2019.', 'They have lived', 'They have been living', continuous],
      ['He has written to me every month this year.', 'has written', 'has been writing', continuous],
    ],
    mistakes: [
      ['We have been clean the kitchen all morning.', 'have been clean', 'have been cleaning', 'Use have been + -ing.'],
      ['I am studying English since three years.', 'I am studying English since three years', 'I have been studying English for three years', 'Use the present perfect continuous with for and a period of time.'],
      ['She has been work here for two years.', 'has been work', 'has been working', 'Use has been + -ing.'],
    ],
  },
  {
    id: 'regular-activity',
    correct: [
      ['We have book club every Monday.', 'We have book club every Monday.', 'We have a book club every Monday.', article],
      ['My daughter has football practice twice a week.', 'football practice', 'a football practice', article],
      ['I have English class on Tuesdays.', 'I have English class', 'I have an English class', article],
      ['My son has choir every Thursday.', 'has choir', 'has a choir', article],
      ['We have band practice after school.', 'We have band practice', 'We have a band practice', article],
      ['She has yoga every Friday morning.', 'has yoga', 'has a yoga', article],
    ],
    mistakes: [
      ['I have bike and I use it every day.', 'I have bike', 'I have a bike', article],
      ['We have exam every month.', 'We have exam', 'We have an exam', article],
      ['There is book club in my town.', 'There is book club', 'There is a book club', article],
      ['I have dog.', 'I have dog', 'I have a dog', article],
    ],
  },
  {
    id: 'at-first-habit',
    correct: [
      ['At first, I find new places difficult, but I get used to them.', 'At first, I find new places difficult, but I get used to them.', 'At first, I found new places difficult, but I got used to them.', presentToPast],
      ['I was a shy child. At first, I find it hard to talk to new people, but I relax quickly.', 'I find it hard to talk to new people, but I relax quickly', 'I found it hard to talk to new people, but I relaxed quickly', presentToPast],
      ['I came to Leeds alone. At first, I feel nervous with new people, but I soon enjoy the conversation.', 'I feel', 'I felt', presentToPast],
      ['At first, she finds new songs boring, but then she loves them.', 'she finds', 'she found', presentToPast],
      ['At first, we usually get lost, but we find the way.', 'we usually get', 'we usually got', presentToPast],
      ['At first, I feel shy when I meet people, but I soon relax.', 'I feel', 'I felt', presentToPast],
      ['At first, he always finds other countries strange, but then he enjoys them.', 'he always finds', 'he always found', presentToPast],
    ],
    mistakes: [
      ['At first, I find the job hard, but then I got used to it.', 'I find', 'I found', presentToPast],
      ['I moved to Leeds in 2020. At first, I feel lonely, but I made friends.', 'I feel', 'I felt', presentToPast],
      ['Last year I started a new job. At first, I find new people difficult, but they were kind.', 'I find', 'I found', presentToPast],
    ],
  },
  {
    id: 'eventually-have-to',
    correct: [
      ['I moved here in 2020. It was hard. Eventually, I have to find a better flat.', 'Eventually, I have to find a better flat.', 'Eventually, I will have to find a better flat.', "Use 'will have to' for a future obligation after 'eventually'."],
      ['I moved here in 2020. It was hard. Eventually, I have to find a better flat.', 'I have to find', 'I had to find', presentToPast],
      ['My room is small. Eventually, we have to move.', 'we have to move', 'we will have to move', "Use 'will have to' for a future obligation."],
      ['I like my job. In the end, I need to earn more money.', 'I need to earn', 'I will need to earn', "Use 'will need to' for the future."],
      ['The car is old. Eventually, she has to buy another one.', 'she has to buy', 'she will have to buy', "Use 'will have to' for a future obligation."],
      ['The rent was high. Eventually, they have to leave.', 'they have to leave', 'they had to leave', presentToPast],
      ['We love this house. Eventually, we need to fix the roof.', 'we need to fix', 'we will need to fix', "Use 'will need to' for the future."],
    ],
    mistakes: [
      ['We missed the last bus. Eventually, we walk home.', 'we walk', 'we walked', presentToPast],
      ['I looked for a flat for three months. Eventually, I find a small one.', 'I find', 'I found', presentToPast],
      ['Eventually, I will to find a better flat.', 'I will to find', 'I will find', "After will, use the base verb without 'to'."],
    ],
  },
];

/** The new correct sentences, each once, for the correct-English list. */
export const TASK50_CORRECT = [...new Set(TASK50_RULES.flatMap((rule) => rule.correct.map(([text]) => text)))];
