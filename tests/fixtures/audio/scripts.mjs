/**
 * Task 42 · items 2 and 33: the scripts read aloud for the transcription eval.
 *
 * Each script is the exact text to read, with its scripted learner errors.
 * For every error the eval checks the transcript:
 *   kept  — the error phrase is in the transcript, as spoken;
 *   fixed — Whisper silently wrote a correct form instead;
 *   misheard — a different word stands where the error word was ("weekend"
 *            for "we can", "hour" for "our"): not a grammar fix (task 46);
 *   changed — anything else: the error word dropped, or a partial fix.
 * A contraction of the error phrase counts as kept ("they're stopping").
 *
 * `kept` and `fixed` are matched on normalised words (lower case, no
 * punctuation, numbers 1–12 as words), and each carries a word or two of
 * context so it is unique in its script. `fixed` lists the corrections Whisper
 * was seen to make plus the textbook one.
 *
 * NEVER put a learner's recording here. The audio files next to this module are
 * the owner's own readings (or CI's synthetic voice) and are gitignored: this
 * repository is public.
 */

/** @typedef {{ id: string, kept: string, fixed: string[] }} ScriptedError */
/** @typedef {{ id: string, label: string, text: string, errors: ScriptedError[] }} EvalScript */

/** @type {EvalScript[]} */
export const TRANSCRIPTION_SCRIPTS = [
  {
    id: 'S1',
    label: 'Week 3 Part 1',
    text: "At home, I always am doing the dishes in the kitchen after dinner. Every days, I wash the plates and put it in the cupboard. I do this job because my mother cook very good food for us, so I want to help she. Yes, we have many strict rules at my old school in my town. For example, we mustn't to use our phones inside the classroom. The teachers made this rule because they wanted that we listen to the lesson and pass the our exams.",
    errors: [
      { id: 'always am doing', kept: 'i always am doing', fixed: ['i always do', 'i am always doing', "i'm always doing"] },
      { id: 'Every days', kept: 'every days', fixed: ['every day'] },
      { id: 'put it', kept: 'put it in the cupboard', fixed: ['put them in the cupboard'] },
      { id: 'my mother cook', kept: 'my mother cook very', fixed: ['my mother cooks very', 'my mother cooked very'] },
      { id: 'help she', kept: 'help she', fixed: ['help her'] },
      { id: 'we have many (past)', kept: 'we have many', fixed: ['we had many'] },
      { id: "mustn't to use", kept: "mustn't to use", fixed: ["mustn't use", 'must not use'] },
      { id: 'wanted that we listen', kept: 'wanted that we listen', fixed: ['wanted us to listen', 'wanted that we listened'] },
      { id: 'the our exams', kept: 'the our exams', fixed: ['pass the exams', 'pass our exams'] },
    ],
  },
  {
    id: 'S2',
    label: 'Week 3 Part 2',
    text: "Welcome to the flat. There are a few things you need to know. First, we have clean the bathroom every Saturday. For the rule, you mustn't to make loud noise after 10 o'clock in night because our neighbours work early. Something optional is cooking dinner together. You don't have come to the kitchen every evening or you can cook in your room until to eight. My advice is you should buying a warm blanket. And if you're needing extra shelves, just ask politely. Finally, what time you usually wake up on weekends?",
    errors: [
      { id: 'have clean', kept: 'we have clean the', fixed: ['we have cleaned the', 'we have to clean the'] },
      { id: "mustn't to make", kept: "mustn't to make", fixed: ["mustn't make", 'must not make'] },
      { id: 'in night', kept: 'in night', fixed: ['at night', 'in the night'] },
      { id: "don't have come", kept: "don't have come", fixed: ["don't have to come", "don't have to go"] },
      { id: 'until to eight', kept: 'until to eight', fixed: ['until eight'] },
      { id: 'should buying', kept: 'should buying', fixed: ['should buy'] },
      { id: "you're needing", kept: "you're needing", fixed: ['you need', 'you are needing'] },
      { id: 'what time you usually', kept: 'what time you usually', fixed: ['what time do you usually'] },
    ],
  },
  {
    id: 'S3',
    label: 'Week 2 Part 3',
    text: "I think the beach is a fun idea because we can swimming. Nobody want to sit on the sand. We can learn many informations about history. Everyone love eating. It's the more good option for everyone. It has something for all the student in our class.",
    errors: [
      { id: 'can swimming', kept: 'can swimming', fixed: ['can swim', 'can go swimming'] },
      { id: 'Nobody want', kept: 'nobody want to', fixed: ['nobody wants to'] },
      { id: 'many informations', kept: 'many informations', fixed: ['many information', 'much information', 'a lot of information'] },
      { id: 'Everyone love', kept: 'everyone love eating', fixed: ['everyone loves eating'] },
      { id: 'the more good', kept: 'the more good', fixed: ['the best', 'the better', 'the most good'] },
      { id: 'all the student', kept: 'all the student in', fixed: ['all the students in'] },
    ],
  },
  {
    id: 'S4',
    label: 'Week 3 Part 4',
    text: "I think strict rules is helpful when we need to be safe. For example, in a hospital or on the road, people must to follow the rules. Because if someone drive too fast, there can be an accident. Also, rules helps everybody know what to do in a big group. However, strict rules get in the way when they are stopping people from being creative. At my old school, we cannot talk during lunch. I don't think workplaces should having very strict dress codes today. If you works in a bank, wearing a suit look professional. Comfortable clothes makes you feel happier. So for me, smart casual is the more comfortable choice.",
    errors: [
      { id: 'rules is', kept: 'strict rules is helpful', fixed: ['strict rules are helpful'] },
      { id: 'must to follow', kept: 'must to follow', fixed: ['must follow'] },
      { id: 'someone drive', kept: 'someone drive too', fixed: ['someone drives too'] },
      { id: 'rules helps', kept: 'rules helps everybody', fixed: ['rules help everybody'] },
      { id: 'are stopping', kept: 'they are stopping people', fixed: ['they stop people'] },
      { id: 'we cannot talk (past)', kept: 'we cannot talk', fixed: ["we couldn't talk", 'we could not talk'] },
      { id: 'should having', kept: 'should having', fixed: ['should have'] },
      { id: 'you works', kept: 'you works', fixed: ['you work'] },
      { id: 'suit look', kept: 'suit look professional', fixed: ['suit looks professional'] },
      { id: 'clothes makes', kept: 'clothes makes you', fixed: ['clothes make you'] },
      { id: 'the more comfortable', kept: 'the more comfortable', fixed: ['the most comfortable'] },
    ],
  },
];
