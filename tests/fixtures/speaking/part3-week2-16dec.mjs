/**
 * Task 41 · item 6: the Week 2 Part 3 conversation reported live on
 * 16 December. The turns are the owner's own test text, not a learner's.
 * They are reconstructed from the reported evidence
 * (the exact transcript was not supplied); every behaviour the report names is
 * in it:
 *   - the partner invented "-ing" forms of the options ("museuming",
 *     "beaching", "mountaining walk", "fooding market");
 *   - "We already spoke about the beach. Can you add some ideas?" was answered
 *     with the beach again, three times;
 *   - "So shall we go with the historic town?" was answered "Yes, we can. I
 *     think mountaining walk…";
 *   - the conversation never ended and the last reply was repeated;
 *   - Whisper heard "beet going", which Better turned into "being going".
 *
 * `livePartnerReplies` are the partner's replies as reported (the bugs), used
 * by the feedback test and as the conversation history a learner's browser
 * would send back.
 */
export const WEEK2_16DEC = {
  id: 'Part3-week2-16dec',
  week: 2,
  scenario: 'Week 2: Choose a day trip for your English class.',
  options: ['beach', 'museum', 'mountain walk', 'food market', 'historic town'],
  decisionTask: 'Agree on the best place for the class day trip.',
  turns: [
    'Hello. Where do you think we should go for the day trip?',
    'I think the beach is nice, but it is very busy in summer.',
    'We already spoke about the beach. Can you add some ideas?',
    'The museum is OK, but some students think museums are boring. What do you think?',
    'We already spoke about the beach. Can you add some ideas?',
    'I think the historic town is beet going for everyone because it has old streets.',
    'So shall we go with the historic town?',
    "Yes, let's finish.",
  ],
  livePartnerReplies: [
    'I think museuming is a good option because there is plenty to see and talk about. What do you think about museuming?',
    'I think beaching is a good option because we would get some fresh air and it feels relaxing. What do you think about beaching?',
    'I think beaching is a good option because we would get some fresh air and it feels relaxing. Which one do you think is best for us?',
    'I think mountaining walk is a good option because we would get some fresh air and it feels relaxing. What do you think about mountaining walk?',
    'I think beaching is a good option because we would get some fresh air and it feels relaxing. Which one do you think is best for us?',
    'I think fooding market is a good option because we could look around together and choose what we like. What do you think about fooding market?',
    'Yes, we can. I think mountaining walk would be a good idea because we would get some fresh air and it feels relaxing. Which one do you think is best for us?',
    'Yes, we can. I think mountaining walk would be a good idea because we would get some fresh air and it feels relaxing. Which one do you think is best for us?',
  ],
  /** Whisper's mishearing; Better must leave it unchanged rather than invent "being going". */
  misheard: 'beet going',
  liveTryNextTime: 'So, shall we go with mountaining walk?',
};
