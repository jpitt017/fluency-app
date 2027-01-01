/**
 * Eight invented answers for the marks test (Week 1: a change in my life).
 * Nobody said or wrote these. `mistakes` are the wrong parts of a middle answer.
 */
const slips = (text) => text.split(' | ');

export const MARKS_ANSWERS = Object.freeze([
  {
    id: 'speaking-weak', skill: 'speaking', level: 'weak',
    text: 'Before change I am in the town of my fathers, I no work, all day same. Then I go the city the last year for my sister she have house. Very difficult is the people speak and I no understand nothing, the bus I lost me two time. For the paper of work they say me come other day and other. Help me one woman of the shop, she explain me how is. Now is more better, I working and the house is for two and I go class for speak more.',
  },
  {
    id: 'speaking-middle', skill: 'speaking', level: 'middle',
    text: "Last year I moved from a small village to Barcelona because I find a job in a hotel. Before, I lived with my parents and I was knowing everybody in my village. The first month was difficult. I didn't had friends and my flat was very small and noisy. Also I had to get up at six every day, and I am not used to get up early. My cousin helped me a lot because she live here since five years. She showed me the city and she present me to her friends. At work I speak with peoples from many countries, and it help me to improve my English. Now I feel more happy and I have a good friends. In the weekends we go to the beach or we cook together.",
    mistakes: slips("I find a job | I was knowing | I didn't had | used to get up | she live here | since five years | she present me | peoples | it help me | more happy | a good friends | In the weekends"),
  },
  {
    id: 'speaking-strong', skill: 'speaking', level: 'strong',
    text: "The biggest change in my life was becoming a nurse. I was working in a clothes shop and I felt bored, although my colleagues were lovely. One winter my grandfather was in hospital, and I watched how calmly the nurses looked after him. That same month I applied for a nursing course. Studying again was tough: I had exams every few weeks, hardly any free time and very little money. My partner cooked most evenings, and my study group shared notes and jokes, which kept me going. Now I work on a busy children's ward. The shifts are exhausting, but I go home feeling useful, and I have never regretted my decision. If you are thinking about a new career, my advice is simple: talk to someone who already does the job, and then be brave.",
  },
  {
    // Two small mistakes, both in harder grammar: they must not cost much.
    id: 'speaking-strong-harder', skill: 'speaking', level: 'strong',
    text: "If somebody had told me five years ago that I would be running my own bakery, I wouldn't have believed them. I had been working in an office for almost a decade, and I was so used to the routine that I had stopped asking myself whether I enjoyed it. Then the company was sold, and half of us were made redundant. I remember wondering what would I do next. What helped me most was a course run by a retired baker, who insisted that I practise every single day. Had I listened to my doubts, I would never open the shop. The hardest part was the early mornings, and there were weeks when I barely covered the rent. These days I'm surrounded by the smell of fresh bread, and two people I trained now have jobs of their own. I only wish I had started sooner.",
    mistakes: slips('wondering what would I do | I would never open'),
  },
  {
    id: 'writing-weak', skill: 'writing', level: 'weak',
    text: 'My change was the work. Before I am in factory with my brother and the boss no good, always he say more and more. The day 3 of may I leave because my back it hurt and the doctor say me is not possible continue.\n\nThen was very hard. I send papers to all place and nothing call. My wife she work more and I with the childs and the house, I am shame. One friend of the gym he have taxi and he said why no you.\n\nFor taxi is exam, I study the streets in the night, two times no and the three yes. Now I drive and I speak with the people all day, is better for the head. The money similar but the childs see me more.',
  },
  {
    id: 'writing-middle', skill: 'writing', level: 'middle',
    text: "Two years ago I changed my life because I moved to the countryside. Before, I was living in the centre of Madrid and I use to spend two hours in the metro every day. I was always tired and I didn't saw my children a lot.\n\nOne day my wife finded a small house in a village, and we decided to buy it. At the beginning it was hard. The house was very cold and we didn't knew nobody. Also my son was sad because he missed to his friends.\n\nOur neighbours helped us very much. They gave us vegetables and they explained us how to light the fire. Since then, we have make a lot of friends.\n\nNow I work from home and I am more calm. My childrens play outside every day. Sometimes I miss the cinemas and the restaurants, but I prefer live here.",
    mistakes: slips("I use to spend | in the metro | I didn't saw | finded | didn't knew | knew nobody | missed to his friends | explained us | have make | more calm | childrens | prefer live"),
  },
  {
    id: 'writing-strong', skill: 'writing', level: 'strong',
    text: "Three years ago I could not swim, and I was too embarrassed to tell anyone. Every summer my friends jumped off the rocks while I stayed on the beach and pretended to read.\n\nThen my daughter asked me to teach her, and I decided that it was time to learn. The first lessons were awful. I swallowed half the pool, and a group of cheerful six-year-olds overtook me every week. The hardest thing was not the water but my own fear.\n\nMy teacher, Rosa, was patient and funny. She never rushed me, and she celebrated every small step. Eventually, I swam my first length, and the whole class clapped.\n\nNow I swim twice a week, and my daughter is much faster than me. When I look back on those summers, I feel sorry for that quiet man with his book, and very grateful to Rosa.",
  },
  {
    // Two small mistakes, both in harder grammar: they must not cost much.
    id: 'writing-strong-harder', skill: 'writing', level: 'strong',
    text: "If my flight hadn't been cancelled, I would probably still be living in Valencia. I had been offered a summer job in Edinburgh, and I was only supposed to stay for six weeks.\n\nBy the time a new flight was found, the hotel had asked me if would I consider a permanent contract. I had never lived abroad before, and I was terrified of letting everyone down. What made it harder was the accent: for weeks I nodded politely at things I hadn't understood.\n\nEventually, I was taken under the wing of Morag, the head chef, whose jokes were as sharp as her knives. She insisted that I eat with the team every night, which did more for my English than any course could have done.\n\nSince then, I've been promoted twice. Had I caught that first plane, none of this would happen, and I would have missed the best years of my life.",
    mistakes: slips('asked me if would I consider | none of this would happen'),
  },
]);
