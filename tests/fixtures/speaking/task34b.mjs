/** Fixture-only retest inputs. These are not model outputs or evidence of recall. */
export const F6 = {
  week: 2,
  part: 2,
  transcript: "My goal is to learn graphic design because I want change my job. I intend to studying every evening after work. I'm starting an online beginner course in next week, Monday. I already paid for the classes and buyed a new laptop yesterday. As soon as I finish the course, I'll make a portfolio with my best design and I will applying for junior jobs. If it doesn't work out, I'll watch free videos on YouTube to practice more better. If I don't get a place this spring, I'll try again in the autumn. If I have more time, I'd practice five hours a day. I'm really looking forward to start this new adventure and learn creative skills.",
  // Each entry is one acceptance item; alternatives are acceptable realisations.
  expected: [
    ['want change', 'want to change'],
    ['intend to studying', 'intend to study'],
    ['in next week, Monday', 'next Monday', 'on Monday next week'],
    ['I already paid', "I've already paid", 'I have already paid'],
    ['buyed', 'bought'],
    ['my best design', 'my best designs'],
    ['I will applying', "I'll apply", 'I will apply'],
    ['practice more better', 'practise more'],
    ["If I have more time, I'd", "If I had more time, I'd", 'If I had more time, I would'],
    ["I'd practice", "I'd practise", 'I would practise'],
    ['looking forward to start this new adventure and learn', 'looking forward to starting this new adventure and learning'],
  ],
  phrases: ['My goal is to', 'I intend to', "I'm looking forward to", "If I don't get a place this spring, I'll"],
};

export const F7 = {
  week: 4,
  part: 2,
  transcript: "I'm going to tell you about Barcelona, my hometown in Spain. It's a very popular destination in the coast. Every year a big festival called La Mesa is held on September. One local tradition is make human towers on the square. And many people come to watch. A famous building here is the Sagrada Familia. It started in 1882 by the architect Antoni Gaudi. And they are still finish it today. If you visit, you should see the Graffier neighborhood. It's much quieter than the busy city centre and is one of the most nice areas for walk and drink coffee. All in all, I recommend to visit partway because the views are amazing. It is perfect for people who likes art and nature. If you go, set off early because there is always much people.",
  expected: [
    ['in the coast', 'on the coast'],
    ['is held on September', 'is held in September'],
    ['tradition is make', 'tradition is making', 'tradition is to make'],
    ['on the square', 'in the square'],
    ['It started in 1882 by', 'It was started in 1882 by', 'Work on it began in 1882'],
    ['they are still finish it', 'it is still being finished'],
    ['neighborhood', 'neighbourhood'],
    ['the most nice', 'the nicest'],
    ['for walk and drink coffee', 'for walking and having a coffee'],
    ['I recommend to visit', 'I recommend visiting', 'I recommend you visit', 'I recommend that you visit'],
    ['people who likes', 'people who like'],
    ['there is always much people', 'there are always lots of people', 'there are always many people', 'there are always a lot of people'],
  ],
  protectedNames: ['La Mesa', 'Graffier', 'partway'],
};

export const F8 = {
  week: 2,
  part: 1,
  transcript: "This evening I am stay at home because I am very tired from work today. Probably I will cook cooking a simple dinner like pasta and watch a movie in Netflix in my living room. I don't want to go out because the weather is very cold and I need to relax for tomorrow. I prefer planning ahead because I don't like the stress. For example, when I go to restaurant with my friends on the weekend, I always book a table before. If I decide on the day, sometimes the places are full and we don't have nowhere to go. So planning is more easy for me.",
  expected: [
    ['am stay', 'am staying'],
    ['Probably I will cook cooking', "I'll probably cook", 'I will probably cook'],
    ['in Netflix', 'on Netflix'],
    ['movie', 'film'],
    ['go to restaurant', 'go to a restaurant'],
    ['on the weekend', 'at the weekend', 'at weekends'],
    ['book a table before', 'book a table in advance'],
    ["don't have nowhere", "don't have anywhere", 'have nowhere'],
    ['more easy', 'easier'],
  ],
};
