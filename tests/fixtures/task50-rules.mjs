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
const stop = 'Use a full stop between two complete sentences.';
const join = 'This is a fragment. Join it to the main clause.';
const from = "Use 'from' to link the noun to its time.";
const then = "After 'ever since' add 'then' to complete the expression.";
const perfectSince = 'Use the present perfect with since.';
const perfectFor = 'Use the present perfect with for and a period of time.';
const activity = 'Add a noun to say what kind of activity it is.';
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
    // The grammar decides, not a list of nouns: none of these is in the code.
    id: 'noun-time-any-noun',
    correct: [
      ['I am writing about your advert last month. I want to apply for the job.', 'I am writing', 'I was writing', past],
      ['I am writing about your advert last month. I want to apply for the job.', 'I am writing', 'I wrote', past],
      ['I am writing about your advert last month. I want to apply for the job.', 'I want', 'I wanted', past],
      ['After our meeting yesterday, I have a better idea of the plan.', 'I have', 'I had', past],
      ['I am writing about the visit last week. There are two things I want to say.', 'There are', 'There were', past],
      ["I have a question about our lesson yesterday. I don't understand the homework.", 'I have', 'I had', past],
      ['After my interview last week, I feel more confident.', 'I feel', 'I felt', past],
      ["I'm calling about my order last week. I have a problem with it.", 'I have', 'I had', past],
      ['I am worried about the delivery yesterday. There is a box missing.', 'I am worried', 'I was worried', past],
      ['Since my appointment last month, I feel much better.', 'I feel', 'I felt', past],
      ['I want to ask you about your talk last night. I am very interested in the topic.', 'I want', 'I wanted', past],
      ['I am replying to your post yesterday. I agree with you.', 'I agree', 'I agreed', past],
      ['Following your offer last week, I have some questions.', 'I have', 'I had', past],
      ['Because of the strike yesterday, there are no trains this morning.', 'there are', 'there were', past],
      ['I am interested in your seminar last month. Is there another one?', 'I am interested', 'I was interested', past],
      ["I'm calling about the repair last week. The heating still doesn't work.", "I'm calling", 'I called', past],
      ['I feel better after our picnic yesterday.', 'I feel', 'I felt', past],
      ['Your blog last week says that the museum is free.', 'says', 'said', past],
    ],
    mistakes: [
      ['Last week I go to Girona. There are many people there.', 'Last week I go to Girona. There are many people there.', 'Last week I went to Girona. There were many people there.', past],
      ['Yesterday I meet my friend and we have dinner.', 'I meet my friend and we have', 'I met my friend and we had', past],
      ['I go to your party last week.', 'I go', 'I went', past],
      ['At my old school there are thirty students in my class.', 'there are', 'there were', past],
      ['After our meeting yesterday, I go home.', 'I go', 'I went', past],
      ['We talk about our trip last week.', 'We talk', 'We talked', past],
      ['I hear about your offer last week.', 'I hear', 'I heard', past],
      ['I have my interview last week.', 'I have', 'I had', past],
      ['I see your post yesterday.', 'I see', 'I saw', past],
      ['Before the interview yesterday, I am nervous.', 'I am', 'I was', past],
    ],
  },
  {
    // The wrong full stop. TASK50_SENTENCE_ENDS has the real mistakes.
    id: 'opening-clause',
    correct: [
      ['Ever since I moved to Lleida, I have slept better.', 'Lleida, I', 'Lleida. I', stop],
      ['Since I moved here, I have more friends.', 'here, I', 'here. I', stop],
      ['Now that I live in Girona, I walk to work.', 'Girona, I', 'Girona. I', stop],
      ['As soon as I arrived, I called my mother.', 'arrived, I', 'arrived. I', stop],
      ['Even though I was tired, I went to the party.', 'Even though I was tired, I went to the party.', 'Even though I was tired. I went to the party.', stop],
      ['The day I moved here, I felt lonely.', 'here, I', 'here. I', stop],
      ['In case it rains, we have a tent.', 'rains, we', 'rains. We', stop],
      ['Since I moved here and I found a job, I have been happier.', 'job, I', 'job. I', stop],
    ],
    mistakes: [
      ['Since I move here, I have slept better.', 'I move', 'I moved', past],
      ['As soon as I arrived, I call my mother.', 'I call', 'I called', past],
      ['Even though I was tired, I go to the party last night.', 'I go', 'I went', past],
    ],
  },
  {
    id: 'noun-time-no-from',
    correct: [
      ["I'm calling about my order last week.", 'my order last week', 'my order from last week', from],
      ["I'm calling about the repair last week. The heating is still cold.", 'the repair last week', 'the repair from last week', from],
      ['I have a question about the lesson yesterday.', 'the lesson yesterday', 'the lesson from yesterday', from],
      ['Thanks for your message last night.', 'your message last night', 'your message from last night', from],
      ['I am writing about your advert last month.', 'your advert last month', 'your advert of last month', from],
      ['After our talk yesterday, I feel better.', 'our talk yesterday', 'our talk of yesterday', from],
    ],
    mistakes: [
      ['This photo is last summer.', 'is last summer', 'is from last summer', "Use 'from' to say when the photo was taken."],
      ['These pictures are last week.', 'are last week', 'are from last week', "Use 'from' to say when the pictures were taken."],
      ['I come Lleida.', 'come Lleida', 'come from Lleida', "Use 'from' with come and a place."],
    ],
  },
  {
    id: 'ever-since',
    correct: [
      ['Ever since, we have been close friends.', 'Ever since, we', 'Ever since then, we', then],
      ['We met at school. Ever since, she has helped me.', 'Ever since, she', 'Since then, she', then],
      ['I moved here in 2019. Ever since, I have walked to work.', 'Ever since, I have walked to work.', 'Ever since then, I have walked to work.', then],
      ['He tried yoga once. Ever since, he has loved it.', 'Ever since,', 'Ever since then,', then],
      ['The shop closed in May. Ever since, the street has been quiet.', 'Ever since', 'Ever since then', then],
    ],
    mistakes: [
      ['Ever since then, I live alone.', 'I live', 'I have lived', "Use 'have lived' with since for a time up to now."],
      ['Ever since, she works at home.', 'she works', 'she has worked', "Use 'has worked' with since for a time up to now."],
      ['I am here since May.', 'I am here', 'I have been here', perfectSince],
    ],
  },
  {
    id: 'since-comparison',
    correct: [
      ['Since I moved here, I have more friends.', 'I have more friends', 'I have had more friends', perfectSince],
      ['Since she changed jobs, she has less free time.', 'she has less', 'she has had less', perfectSince],
      ['Since we got a dog, we are happier.', 'we are happier', 'we have been happier', perfectSince],
      ['Since I started the course, my English is better.', 'is better', 'has been better', perfectSince],
      ['Since they opened the park, the area has fewer cars.', 'has fewer cars', 'has had fewer cars', perfectSince],
      ['Since he stopped smoking, he feels healthier.', 'he feels', 'he has felt', perfectSince],
    ],
    mistakes: [
      ['I have this job since 2019.', 'I have this job', 'I have had this job', "Use 'have had' with since for a time up to now."],
      ['Since 2020 I have the same phone.', 'I have the same phone', 'I have had the same phone', perfectSince],
      ['I have this car since I moved here.', 'I have this car', 'I have had this car', "Use 'have had' with since for a time up to now."],
    ],
  },
  {
    id: 'has-yoga',
    correct: [
      ['She has yoga every Friday morning.', 'has yoga', 'does yoga', 'Make the verb agree with its subject: use does, not has.'],
      ['My son has choir every Thursday.', 'has choir', 'has choir practice', activity],
      ['My son has choir every Thursday.', 'has choir every', 'has choir lessons every', activity],
      ['I have guitar on Mondays.', 'have guitar', 'have guitar lessons', activity],
      ['We have pilates twice a week.', 'We have pilates', 'We do pilates', 'Use do with sports.'],
      ['He has football every Saturday.', 'has football', 'has football practice', activity],
      ['They have drama after school.', 'They have drama', 'They have drama class', activity],
    ],
    mistakes: [
      ['She have yoga every Friday.', 'She have', 'She has', 'Use has with she.'],
      ['He make yoga every Monday.', 'He make', 'He does', 'Use do with yoga.'],
      ['I have shopping every Saturday.', 'have shopping', 'go shopping', 'Use go with shopping.'],
    ],
  },
  {
    id: 'there-is-a-bus-that',
    correct: [
      ['I went to Girona last week. There is a bus that goes to the beach.', 'There is', 'There was', past],
      ['I heard about your offer last week. There is a bus that goes to the office.', 'There is', 'There was', past],
      ['We visited Bath last year. There are many people who speak Spanish.', 'There are', 'There were', past],
      ['I moved last month. There is a woman who helps me.', 'There is', 'There was', past],
      ['Yesterday I found a good gym. There is a teacher who speaks Catalan.', 'There is', 'There was', past],
    ],
    mistakes: [
      ['There is a bus goes to the beach.', 'a bus goes', 'a bus that goes', 'Add a word to join the two parts.'],
      ['I heard about your offer last week. There is a bus goes to the beach.', 'a bus goes', 'a bus that goes', "Use 'that' as the subject of the relative clause."],
      ['There is a woman helps me with my English.', 'a woman helps', 'a woman who helps', 'Join the sentence.'],
      ['There are people live in the old houses.', 'people live', 'people who live', 'Join the sentence.'],
      ['Last week I go to Leeds. There are many people in the street.', 'Last week I go to Leeds. There are', 'Last week I went to Leeds. There were', past],
    ],
  },
  {
    id: 'finished-for-a-time',
    correct: [
      ['I looked for a flat for three months.', 'I looked', 'I have looked', perfectFor],
      ['I looked for a flat for three months. Eventually, I found a small one.', 'I looked for a flat for three months.', 'I have looked for a flat for three months.', perfectFor],
      ['She lived in Paris for two years.', 'She lived', 'She has lived', perfectFor],
      ['We waited for an hour, and then we went home.', 'We waited', 'We have waited', perfectFor],
      ['He worked in a bank for ten years.', 'He worked', 'He has been working', perfectFor],
      ['They stayed with us for a week.', 'They stayed', "They've stayed", perfectFor],
    ],
    mistakes: [
      ['I looked for a flat for three months. Eventually, I find a small one.', 'I find', 'I found', presentToPast],
      ['I lived here for three years and I still like it.', 'I lived', 'I have lived', "Use 'have lived' because you still live there."],
      ['I worked here for two years now.', 'I worked', 'I have worked', "Use 'have worked' with now."],
      ['I studied English since 2019.', 'I studied', 'I have studied', "Use 'have studied' with since."],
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

/** Full stops, writing only: speaking never corrects punctuation. */
export const TASK50_SENTENCE_ENDS = {
  fragments: [
    ['Ever since I moved to Lleida. I have slept better.', 'Lleida. I', 'Lleida, I', join],
    ['Since I moved here. I have more friends.', 'here. I', 'here, I', join],
    ['Now that I live in Girona. I walk to work.', 'Girona. I', 'Girona, I', join],
    ['As soon as I arrived. I called my mother.', 'arrived. I', 'arrived, I', join],
    ['Even though I was tired. I went to the party.', 'tired. I', 'tired, I', join],
    ['I went to the party. Even though I was tired.', 'party. Even', 'party even', join],
    ['I walk to work. Now that I live in Girona.', 'work. Now', 'work now', join],
  ],
  // Two full sentences with only a comma: our own rule corrects these.
  runOns: [
    ['I moved to Lleida, I have slept better.', 'Lleida, I', 'Lleida. I', stop],
    ['I have lived here since May, I like it.', 'May, I', 'May. I', stop],
    ['I feel better now that I live in Girona, I walk to work.', 'Girona, I', 'Girona. I', stop],
    ['The day was long, I was tired.', 'long, I', 'long. I', stop],
  ],
};
