/**
 * Task 44 writing fixtures. Every text is synthetic (written for this file);
 * none is a real learner's work. `expected` lists one error per pair, `task`
 * names the authored prompt, and `wordRange` is passed in explicitly so the
 * fixtures do not change when the curriculum range does.
 */
const x = (wrong, ...accepted) => ({ wrong, accepted });

export const W1 = {
  id: 'W1', week: 1, type: 'story', keywords: ['face a challenge', 'get used to', 'since then'], wordRange: [120, 150], target: 16,
  text: `When I move to Madrid last year, I had never live in a big city before. Before that, I live in a very small town. I used to walk to school everyday, and we would play in the street after diner. Life was quiet and easy.

The bigest chalenge I face was the language. At first, I didn't understand nothing at work. It took me a while to get used to wake up early and the noise at night. I felt lonely because my family were far away.

Eventualy, I find a good language exchange. Since then, I made lots of freinds from diferent countries. I have been go to the same gym for six months now, and the people there is very nice.

Now I am very happy here and I can't imagine live anywhere else.`,
  expected: [
    x('When I move', 'When I moved'), x('had never live', 'had never lived'), x('that, I live', 'that, I lived'),
    x('everyday', 'every day'), x('diner', 'dinner'), x('bigest', 'biggest'), x('chalenge', 'challenge'),
    x('I face was', 'I faced was'), x("didn't understand nothing", "didn't understand anything"),
    x('used to wake', 'used to waking'), x('Eventualy', 'Eventually'), x('I find', 'I found'),
    x('I made lots', "I've made lots", 'I have made lots'), x('freinds', 'friends'), x('diferent', 'different'),
    x('have been go', 'have been going'), x('people there is', 'people there are'), x('imagine live', 'imagine living'),
  ],
  mustNotChange: ['my family were far away', 'Life was quiet and easy', 'Now I am very happy here'],
};

export const W2 = {
  id: 'W2', week: 2, type: 'letter', keywords: ['goal', 'intend to', 'career', 'look forward to'], wordRange: [120, 150], target: 13,
  text: `Dear Sam,

My name is Alex. My gole is to change my carear and become a nurse. I intend to studying part-time while I work at my current job. I would like a career in health because I like help people.

I already have a plan. I am start a first-aid course on 3 March. Also, I am going to save some mony every month in order to paying for the classes.

When I will finish the course, I will apply for jobs in hospitals. If I don't get a job strait away, I will volunteer at a local clinick to get experiense.

I am looking forward to start the course, but I am worried about the hard exans. Should I tell my boss now? I look forward to hear your advise.

Thanks,
Alex`,
  expected: [
    x('gole', 'goal'), x('carear', 'career'), x('intend to studying', 'intend to study', 'intend studying'),
    x('like help', 'like helping', 'like to help'), x('am start', 'am starting'), x('mony', 'money'),
    x('to paying', 'to pay'), x('When I will finish', 'When I finish', 'When I have finished'), x('strait', 'straight'),
    x('clinick', 'clinic'), x('experiense', 'experience'), x('forward to start', 'forward to starting'),
    x('exans', 'exams'), x('forward to hear', 'forward to hearing'), x('advise', 'advice'),
  ],
  mustNotChange: ['My name is Alex', 'I already have a plan', 'Should I tell my boss now'],
  ownLines: ['Dear Sam,', 'Thanks,', 'Alex'],
};

export const W3 = {
  id: 'W3', week: 3, type: 'message', keywords: ['get on with', 'arrange', 'routine', 'politely'], wordRange: [120, 150], perfect: true, minOrganisation: 4,
  text: `Hi Alex,

Welcome to the flat! We're thrilled that you're moving in this Saturday and can't wait to meet you properly.

Here's how things work. We have to keep the communal areas tidy, so we can arrange a weekly rota to clean the bathroom and kitchen. Also, you mustn't use the washing machine after 10 p.m. because it's remarkably loud and disturbs the neighbours.

Everyone has a different routine, so you don't have to bring kitchenware—we already share everything. In fact, there's plenty of cupboard space waiting for you. Apart from that, you should simply ask politely before borrowing food.

We all get on with each other effortlessly. Could you let us know what time you'll arrive?

See you on Saturday!`,
  expected: [],
};

/* Item 11: one per stage, from the app's own practice prompts. */
export const S8 = {
  id: 'S8', week: 8, type: 'formal email', task: 'w05-08-formal-email-01', keywords: ['access', 'support', 'session'],
  text: `Dear Ms Reed,

I am writing to suggest a free session about digital services at the library. Many older people in our town doesn't know how to use online forms, and they has problems when they need to book a docter.

The session could to cover three simple things. First, people would learn how to make an account. After that, they would practise to send emails. If they will have more time, they could also ask questions about there own phones.

I think the library is the more suitable place because everybody know it and the staff are always friendly. The room upstairs is also quiet and has six computers.

I would be happy to help with the first session. I am looking forward to hear from you.

Yours sincerely,
Dani Vidal`,
  expected: [
    x("people in our town doesn't", "people in our town don't"), x('they has', 'they have'), x('docter', 'doctor', 'doctor’s appointment'),
    x('could to cover', 'could cover'), x('practise to send', 'practise sending'), x('If they will have', 'If they have', 'If they had'),
    x('there own', 'their own'), x('the more suitable', 'the most suitable'), x('everybody know', 'everybody knows'), x('forward to hear', 'forward to hearing'),
  ],
  mustNotChange: ['the staff are always friendly', 'I would be happy to help with the first session', 'has six computers'],
  ownLines: ['Dear Ms Reed,', 'Yours sincerely,', 'Dani Vidal'],
};

export const S16 = {
  id: 'S16', week: 16, type: 'essay', task: 'w13-16-essay-01', keywords: ['technology', 'privacy', 'convenient'],
  text: `Technology is part of almost everything we do. Some people beleive that every new device make life better, but I am not completely sure.

On the one hand, technology is very convenient. We can to talk to family in other countries, and we can work from home. It also saves time, because shopping online is more faster than going to the centre.

On the other hand, there are some problems. Many apps collect informations about us, so we lose our privacy. In addition, some people spends too much time looking at a screen and they have less time for speak with their friends. Last year I have stopped using social media for a month, and I felt much calmer.

In conclusion, new technology improves daily life only when we use it carefully. If we would think before we download something, we would avoid many problems.`,
  expected: [
    x('beleive', 'believe'), x('device make', 'device makes'), x('can to talk', 'can talk'), x('more faster', 'faster', 'much faster'),
    x('informations', 'information'), x('people spends', 'people spend'), x('for speak', 'to speak', 'for speaking'),
    x('I have stopped', 'I stopped'), x('If we would think before we download', 'If we thought before we downloaded'),
  ],
  mustNotChange: ['Technology is part of almost everything we do', 'we can work from home', 'I felt much calmer'],
};

export const S24 = {
  id: 'S24', week: 24, type: 'article', task: 'w21-24-article-02', keywords: ['budget', 'leftovers', 'ingredients'],
  text: `Good food on a small budget

Eating well do not have to be expensive. With a little planning, you can to save money and throw away less food.

Start by looking in your cupboards before you go shopping. Then write a list with the ingredients you really need. If you will buy only those things, you spend much less. I started doing this two years ago, and since then I didn't waste a single vegetable.

It is also a good idea to cook more than you need. Leftovers is perfect for lunch the next day, and they are usualy more cheaper than a sandwich from a shop. My favourite is vegetable soup, who takes only twenty minutes.

Finally, avoid to shop when you are hungry. You will buy less snacks, and your wallet will thank you.`,
  expected: [
    x('Eating well do not', 'Eating well does not', "Eating well doesn't"), x('can to save', 'can save'), x('If you will buy', 'If you buy'),
    x('things, you spend', "things, you'll spend", 'things, you will spend'), x("I didn't waste", "I haven't wasted", 'I have not wasted'),
    x('Leftovers is', 'Leftovers are'), x('usualy', 'usually'), x('more cheaper', 'cheaper', 'much cheaper'), x('soup, who', 'soup, which'), x('avoid to shop', 'avoid shopping'),
  ],
  // "less snacks" → "fewer snacks" is a fair extra fix, so it is not counted.
  ignore: ['less snacks'],
  mustNotChange: ['Start by looking in your cupboards', 'I started doing this two years ago', 'your wallet will thank you'],
  ownLines: ['Good food on a small budget'],
};

export const S32 = {
  id: 'S32', week: 32, type: 'review', task: 'w29-32-review-01', keywords: ['feedback', 'practical', 'recommend'],
  text: `Last spring I did a six-week course in basic bike repair at my local community centre. I had never repaired anything before, so I was a bit nervous at the beggining.

Each class lasted two hours and were very practical. The teacher, which had worked in a bike shop for years, explained every step clearly. If I would have known how easy it was, I would have joined sooner. What I liked most was the feedback, because she always telled us what we were doing well.

There were only two problems. The room was too small for twelve people, and we had to sharing the tools. I also wish the course was more longer, because we didn't had enough time to practise at the end.

Despite of this, I would recommend the course to anyone who depends of a bike to get to work. I am now able to fix a flat tyre in ten minutes.`,
  expected: [
    x('beggining', 'beginning'), x('and were very', 'and was very'), x('teacher, which', 'teacher, who'),
    x('If I would have known', 'If I had known', "If I'd known"), x('telled', 'told'), x('had to sharing', 'had to share'),
    x('more longer', 'longer'), x("didn't had", "didn't have"), x('Despite of this', 'Despite this', 'In spite of this'), x('depends of', 'depends on'),
  ],
  mustNotChange: ['I had never repaired anything before', 'What I liked most was the feedback', 'I am now able to fix a flat tyre in ten minutes'],
};

/** A perfect B2 text must get no edits at all. */
export const P1 = {
  id: 'P1', week: 32, type: 'essay', task: 'w29-32-essay-02', keywords: ['green spaces', 'housing', 'residents'], perfect: true,
  text: `Cities are growing quickly, and planners have to decide how to use the little land that is left. Some residents want more homes, while others would rather protect the parks they already have.

New buildings are clearly necessary. In many cities, young people cannot afford to live near their work, so they spend hours travelling every day. Had more flats been built ten years ago, rents might be lower now.

However, green spaces are not a luxury. They keep the air cleaner, reduce the heat in summer and give people somewhere to meet. My family were delighted when a small garden opened on our street, and it is now used by neighbours of all ages.

In my opinion, future cities should not have to choose. If new housing were designed around parks rather than instead of them, everyone would benefit.`,
  expected: [],
};

/* Item 24: one per writing type used in the course (story = W1's task and
 * letter = W2's task with new texts), plus a Writing lab starter article. */
export const T_EMAIL = {
  id: 'T-email', week: 2, type: 'informal email', task: 'w01-04-informal-01', keywords: ['visit', 'market', 'comfortable'],
  text: `Hi Noa,

How are you? I am writing to invite you to visit my town next month. You can stay at my flat, so you don't need to look for a hotel.

On Saturday morning we can going to the market, where they sells fresh fruit and local chese. In the afternoon I would like to show you the old castle. If the weather will be good, we can have a picnic by the river too.

Please bring confortable shoes, because we will to walk a lot. The people here is very kind and I am sure you will love it.

Let me know which weekend is best for you!

See you soon,
Pau`,
  expected: [
    x('can going', 'can go'), x('they sells', 'they sell'), x('chese', 'cheese'), x('If the weather will be', 'If the weather is'),
    x('confortable', 'comfortable'), x('will to walk', 'will walk'), x('people here is', 'people here are'),
  ],
  mustNotChange: ["you don't need to look for a hotel", 'Let me know which weekend is best for you'],
  ownLines: ['Hi Noa,', 'See you soon,', 'Pau'],
};

export const T_REVIEW = {
  id: 'T-review', week: 4, type: 'review', task: 'w01-04-review-01', keywords: ['friendly', 'fresh', 'recommend'],
  text: `The Blue Door is a small café near the train station. I went there last Sunday with two friends, and we have stayed for almost three hours.

The food was delicious. I ordered a tomato soup and my friends choosed the vegetable pie, which is made with fresh ingredients every morning. The cakes is also excellent and they are more cheap than in other cafés.

The waiters were friendly and they never made us to feel in a hurry. The only bad thing was the noise, because the café is next to a bussy road.

I would recommend this café to people who enjoy to eat home-made food in a relaxed place.`,
  expected: [
    x('we have stayed', 'we stayed'), x('choosed', 'chose'), x('cakes is', 'cakes are'), x('more cheap', 'cheaper'),
    x('made us to feel', 'made us feel'), x('bussy', 'busy'), x('enjoy to eat', 'enjoy eating'),
  ],
  mustNotChange: ['The food was delicious', 'which is made with fresh ingredients every morning', 'The waiters were friendly'],
};

export const T_ESSAY = {
  id: 'T-essay', week: 3, type: 'essay', task: 'w01-04-essay-01', keywords: ['exercise', 'motivation', 'flexible'],
  text: `Many people want to be fit, but is it better to exercise alone or with others?

Exercising alone is flexible. You can choose the time, and you don't have to wait for nobody. It is also a good way to relax after work. However, it is easy to stop when you don't have motivation.

On the other hand, exercising with other people is usually more fun. When my sister and me started running together, she always make me go out, even when it was raining. We also learnt how to stretching correctly. In a group you can meeting new people and make freinds.

In my opinion, it is better to exercise with other people because they helps you to continue.`,
  expected: [
    x('wait for nobody', 'wait for anybody', 'wait for anyone'), x('my sister and me', 'my sister and I'), x('always make me', 'always made me'),
    x('how to stretching', 'how to stretch'), x('can meeting', 'can meet'), x('freinds', 'friends'), x('they helps', 'they help'),
  ],
  mustNotChange: ['Exercising alone is flexible', "when you don't have motivation", 'even when it was raining'],
};

export const T_STORY = {
  id: 'T-story', week: 1, type: 'story', keywords: ['face a challenge', 'get used to', 'since then'], wordRange: [120, 150],
  text: `Two years ago, I decided to change my job. I had worked in an office for ten years, and I was tired of sit in front of a computer.

One day I see an advert for a baker's assistant. I sent my details, and a week later the owner call me. At first it was very hard, because I had to getting up at four in the morning and my hands hurted all the time. Little by little, I got used to the early hours.

Since then, I have learnt how to make more than twenty kinds of bread. Last month I even maked a wedding cake for my cusin.

Now I sleep less than before, but I am much happier.`,
  expected: [
    x('tired of sit', 'tired of sitting'), x('I see an advert', 'I saw an advert'), x('owner call me', 'owner called me'),
    x('had to getting', 'had to get'), x('hurted', 'hurt'), x('maked', 'made'), x('cusin', 'cousin'),
  ],
  mustNotChange: ['I had worked in an office for ten years', 'I got used to the early hours', 'Since then, I have learnt how to make', 'I am much happier'],
};

export const T_LETTER = {
  id: 'T-letter', week: 2, type: 'letter', keywords: ['goal', 'intend to', 'career', 'look forward to'], wordRange: [120, 150],
  text: `Dear Sam,

I work in a hotel and I like my job, but my goal is open my own café one day. I have saved some money and I am going to do a cooking course in January.

I intend to look for a small place near the university, because students drinks a lot of coffee. I am going to ask my brother for help in order to choosing the right equipment. If I will not find a good place, I will start with a stall at the market.

I am meeting a bank manager next Tuesday, and I am a bit nervious. What should I to say about my experience? I look forward to read your reply.

Best wishes,
Irene`,
  expected: [
    x('goal is open', 'goal is to open'), x('students drinks', 'students drink'), x('in order to choosing', 'in order to choose'),
    x('If I will not find', "If I don't find", 'If I do not find'), x('nervious', 'nervous'), x('should I to say', 'should I say'), x('forward to read', 'forward to reading'),
  ],
  mustNotChange: ['I am meeting a bank manager next Tuesday', 'I am going to do a cooking course in January'],
  ownLines: ['Dear Sam,', 'Best wishes,', 'Irene'],
};

export const T_LAB = {
  id: 'T-lab', week: 12, type: 'article', task: 'w09-12-article-01', keywords: ['break', 'concentrate', 'routine'],
  text: `Five minutes that can change your day

Do you ever feel tired by three o'clock? I did, until I started to taking a short walk after lunch.

The habit is simple. When you finish your lunch, you leave your phone on the desk and go outside for five minutes. You don't have to walk fast, and you don't need no special clothes. A short break help you to concentrate, and the fresh air make you feel more awake.

At the begining I forgot it almost every day, so I put a note on my door. After two weeks, it was part of my routine. My collegues noticed the difference, and now three of them comes with me.

Why don't you try it tomorrow? Your body will thank you.`,
  expected: [
    x('started to taking', 'started taking', 'started to take'), x("don't need no", "don't need any"), x('break help', 'break helps'),
    x('air make', 'air makes'), x('begining', 'beginning'), x('collegues', 'colleagues'), x('them comes', 'them come'),
  ],
  mustNotChange: ['The habit is simple', "You don't have to walk fast", "Why don't you try it tomorrow"],
  ownLines: ['Five minutes that can change your day'],
};

export const TASK44_FIXTURES = [W1, W2, W3, S8, S16, S24, S32, P1, T_EMAIL, T_REVIEW, T_ESSAY, T_STORY, T_LETTER, T_LAB];
