/**
 * Phrase-level error finders for EVERY plan line and key phrase (task 34e · A2).
 *
 * The model misses the week's own plan lines and key phrases in real answers
 * because the grammar pass only sees structure names. This module turns each
 * plan line / key phrase into high-precision candidate finders that flag the
 * common Spanish-speaker errors INSIDE that phrase (used to + -ing, never had
 * wrong order, take... to getting used to, since + period, look forward to +
 * base verb, I am agree, etc.).
 *
 * The finders only PROPOSE spans — they never edit text. The verifier and the
 * guards still decide. Generated from the week data (pronunciation key phrases
 * for all 32 weeks, plus route frames and notice phrases for weeks 1-4).
 */
import pronunciationJson from '../../supabase-b1-b2/content/curriculum/pronunciation-weeks-01-32.json' with { type: 'json' };
import { speakingSupport as supportJson } from './content/speaking-support.mjs';
import { planLinesForWeek } from './plan-lines.mjs';

// Browser code imports plan-lines.mjs, not this module: the speaking support
// read here holds the focus answers and the model answer.
export { planLinesForWeek };

const supportByWeek = new Map((supportJson.weeks ?? []).map((row) => [row.week, row]));
const pronunciationByWeek = new Map((pronunciationJson.weeks ?? []).map((row) => [row.week, row]));

function norm(value) {
  return String(value ?? '').trim().toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ');
}

function dedupe(items) {
  const seen = new Set();
  return items.filter((item) => {
    const key = JSON.stringify(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * A "typical error" example for a phrase pattern, plus the finder patterns that
 * must flag it. Each entry: { typicalError, finders:[{kind,pattern,flags}] }.
 */
function rulesForPhrase(phrase) {
  const p = norm(phrase);
  const out = [];

  // --- used to / would (past habits) ---
  if (/\bused to\b/.test(p)) {
    out.push({
      typicalError: 'I used to living there',
      finders: [
        { kind: 'used to + base verb', pattern: '\\bused\\s+to\\s+[a-z]+(?:ing|ed)\\b', flags: 'gi' },
        { kind: 'used to + base verb', pattern: '\\buse\\s+to\\s+[a-z]+\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bget used to\b/.test(p) || p === 'get used to') {
    out.push({
      typicalError: 'It took me a while to get used to live alone',
      finders: [
        { kind: 'get used to + -ing', pattern: '\\bget(?:ting)?\\s+used\\s+to\\s+(?:go|live|work|study|eat|sleep|drive|walk|speak|use|do|be|have|make|pay|sit|stand|wake|cook|travel|spend|deal|meet)\\b', flags: 'gi' },
        { kind: 'get used to + -ing', pattern: "\\bget\\s+use\\s+to\\b", flags: 'gi' },
      ],
    });
  }
  if (/\bwould\b/.test(p) && /\bused to\b/.test(p)) {
    out.push({
      typicalError: 'we would eating dinner together',
      finders: [
        { kind: 'would + base verb', pattern: '\\bwould\\s*,?\\s*[a-z]+ing\\b', flags: 'gi' },
      ],
    });
  }

  // --- present perfect / since / for ---
  if (/\bsince then\b/.test(p) || p === 'since then') {
    out.push({
      typicalError: 'I live here since two years',
      finders: [
        { kind: 'present perfect', pattern: "\\b(?:i|you|we|they)\\s+(?:live|work|study|know|have|am|wait|stay)\\b[^,.!?]{0,50}\\bsince\\s+\\w+", flags: 'gi' },
        { kind: 'since + period', pattern: '\\bsince\\s+(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|a)\\s+(?:day|days|week|weeks|month|months|year|years)\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bi'?ve\b/.test(p) || /\bi have\b/.test(p) || /\bsince then, i'?ve\b/.test(p)) {
    out.push({
      typicalError: 'Since then, I am living here for one year',
      finders: [
        { kind: 'present perfect', pattern: '\\bsince then\\s*,?\\s*(?:i am|i\\\'?m)\\s+[a-z]+ing\\b', flags: 'gi' },
        { kind: 'present perfect', pattern: "\\b(?:i|you|we|they)\\s+(?:live|work|study|know|wait|stay)\\b[^,.!?]{0,50}\\bfor\\s+(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|a)\\s+(?:day|days|week|weeks|month|months|year|years)\\b", flags: 'gi' },
      ],
    });
  }
  if (/\bi'?ve been\b/.test(p) || /\bfor\.\.\./.test(p) || /…ing for/.test(p)) {
    out.push({
      typicalError: "I've been study here for two years",
      finders: [
        { kind: 'present perfect continuous', pattern: "\\b(?:have|has|'ve|'s)\\s+been\\s+[a-z]+(?!ing)\\b", flags: 'gi' },
      ],
    });
  }

  // --- past perfect / never ... before ---
  if (/\bnever\b/.test(p) && /\bbefore\b/.test(p)) {
    out.push({
      typicalError: 'I never had lived alone before',
      finders: [
        { kind: 'past perfect', pattern: '\\b(?:i|you|he|she|it|we|they)\\s+never\\s+had\\s+[a-z]+(?:ed|en|t|n)\\b', flags: 'gi' },
        // Wrong order + base form: "I never had live abroad before"
        { kind: 'past perfect', pattern: '\\b(?:i|you|he|she|it|we|they)\\s+never\\s+had\\s+(?:live|go|be|see|have|meet|visit|try|eat|do|make|come|take|speak|work|study|move|know|get|leave|start|find)\\b', flags: 'gi' },
        { kind: 'past perfect', pattern: '\\b(?:i|you|he|she|it|we|they)\\s+never\\s+(?!had\\b)(?:lived|worked|been|seen|tried|visited|met|had|eaten|gone|done|studied|played|moved)\\b[^,.!?]{0,50}\\bbefore\\b', flags: 'gi' },
      ],
    });
  }

  // --- take time to get used to (key phrase frame) ---
  if (/\btook me\b/.test(p) || (/\btake\b/.test(p) && /\bget used to\b/.test(p))) {
    out.push({
      typicalError: 'It take me a long time to getting used to the busy streets',
      finders: [
        { kind: 'key phrase: took time to get used to', pattern: '\\b(?:it\\s+)?take(?:s)?\\s+me\\b[^,.!?]{0,40}\\bto\\s+get(?:ting)?\\s+used\\s+to\\b', flags: 'gi' },
        { kind: 'key phrase: took time to get used to', pattern: '\\b(?:it\\s+)?take(?:s)?\\s+me\\b[^,.!?]{0,40}\\bto\\s+getting\\s+used\\s+to\\b', flags: 'gi' },
        { kind: 'key phrase: took time to get used to', pattern: '\\b(?:it\\s+)?takes?\\s+me\\b[^,.!?]{0,60}\\bget\\s+used\\s+to\\b', flags: 'gi' },
      ],
    });
  }

  // --- look forward to ---
  if (/\blook(?:ing)? forward to\b/.test(p)) {
    out.push({
      typicalError: "I'm looking forward to start the course",
      finders: [
        { kind: 'look forward to + -ing', pattern: "\\blook(?:ing)?\\s+forward\\s+to\\s+(?:go|start|see|meet|hear|do|be|have|make|visit|study|work|travel|learn|live|move|try|finish|come|get|spend|play|eat|run|speak|talk)\\b", flags: 'gi' },
      ],
    });
  }

  // --- present perfect wrong base form ("I've make", "I've go") ---
  if (/\b(?:have|has|never|ever|already|just|yet)\b/.test(p) || /\bpresent perfect\b/.test(p) || /\bsince\b/.test(p) || /\bfor\b/.test(p)) {
    out.push({
      typicalError: "I've make some good friends now",
      finders: [
        { kind: 'present perfect form', pattern: "\\b(?:have|has|'ve|'s)\\s+(?:make|take|do|go|come|see|eat|give|write|know|speak|break|choose|forget|drive|ride|wear|begin|drink|swim|run|sing|sit|stand|sleep|keep|leave|feel|meet|find|buy|bring|think|teach|catch|fight|build|send|spend|lose|pay|say|tell|sell|hear|become|grow|show|throw|draw|fly|fall|wear)\\b(?!\\s+to\\b)", flags: 'gi' },
      ],
    });
  }

  // --- subject-verb after "who" (plural subject) ---
  if (/\bwho\b/.test(p) || /\bpeople\b/.test(p) || /\bfamilies\b/.test(p) || /\bthose\b/.test(p)) {
    out.push({
      typicalError: 'people who loves history',
      finders: [
        { kind: 'subject-verb agreement', pattern: "\\b(?:people|families|friends|students|those|visitors|tourists|children)\\s+who\\s+(?:loves|enjoys|likes|wants|needs|lives|works|has|goes|makes|takes|prefers)\\b", flags: 'gi' },
      ],
    });
  }

  // --- recommend/suggest + to-infinitive (should be -ing) ---
  if (/\brecommend\b/.test(p) || /\bsuggest\b/.test(p)) {
    out.push({
      typicalError: 'I recommend to visit the old church',
      finders: [
        { kind: 'verb pattern', pattern: "\\b(?:recommend|suggest)\\s+to\\s+[a-z]+\\b", flags: 'gi' },
      ],
    });
  }

  // --- modal + -ing (should be base verb) ---
  if (/\bshould\b/.test(p) || /\bwould\b/.test(p) || /\bcan\b/.test(p) || /\bcould\b/.test(p) || /\bmust\b/.test(p) || /\bmight\b/.test(p)) {
    out.push({
      typicalError: 'you should setting off early',
      finders: [
        { kind: 'modal + base verb', pattern: "\\b(?:should|could|would|might|must|can)\\s+(?:setting|getting|going|coming|doing|making|taking|having|being|seeing|visiting|eating|living|working|studying|playing|starting|leaving|meeting)\\b", flags: 'gi' },
      ],
    });
  }

  // --- would / modal + to (wrong infinitive) ---
  if (/\bwould\b/.test(p) || /\b(?:can|could|should|might|must)\b/.test(p)) {
    out.push({
      typicalError: 'I would to meet new friends there',
      finders: [
        { kind: 'modal + base verb', pattern: '\\bwould\\s+to\\s+[a-z]+\\b', flags: 'gi' },
        { kind: 'modal + base verb', pattern: "\\b(?:can|could|should|might|must)\\s+to\\s+[a-z]+\\b", flags: 'gi' },
      ],
    });
  }

  // --- collocation: face a challenge ---
  if (/\bface a challenge\b/.test(p) || /\bchallenge\b/.test(p) || /\bfaced?\b/.test(p)) {
    out.push({
      typicalError: 'I had to make a challenge every day',
      finders: [
        { kind: 'collocation', pattern: '\\b(?:make|do|take|have)\\s+a\\s+(?:big\\s+)?challenge\\b', flags: 'gi' },
      ],
    });
  }

  // --- past simple needed (narrative finished time) ---
  if (/\bago\b/.test(p) || /\bmoved\b/.test(p) || /\bstarted\b/.test(p) || /\bbefore\b/.test(p)) {
    out.push({
      typicalError: 'Three years ago, I move to Bristol for work',
      finders: [
        { kind: 'past simple', pattern: "\\b(?:three|two|four|five|six|ten|[0-9]+)\\s+years?\\s+ago\\s*,?\\s*(?:i|he|she|we|they|it)\\s+(?:move|start|live|go|come|arrive|decide|begin|change|want|need|try|work|study|play|watch|like|love|hate)\\b", flags: 'gi' },
        { kind: 'past simple', pattern: "\\b(?:last\\s+(?:year|month|week|summer|winter|night|monday|tuesday|wednesday|thursday|friday|saturday|sunday))\\s*,?\\s*(?:i|he|she|we|they|it)\\s+(?:move|start|live|go|come|arrive|decide|begin|change|want|need|try|work|study|play|watch|like|love|hate)\\b", flags: 'gi' },
      ],
    });
  }

  // --- going to ---
  if (/\bgoing to\b/.test(p)) {
    out.push({
      typicalError: "I going to visit my friend",
      finders: [
        { kind: 'going to future', pattern: "\\b(?:i|we|they|you|he|she|it)\\s+going\\s+to\\s+[a-z]+\\b", flags: 'gi' },
        { kind: 'going to future', pattern: "\\b(?:am|is|are|'m|'re|'s)\\s+going\\s+to\\s+[a-z]+(?:ed)\\b", flags: 'gi' },
      ],
    });
  }

  // --- modals: have to / don't have to / must / can / should ---
  if (/\bdon't have to\b/.test(p) || /do not have to/.test(p)) {
    out.push({
      typicalError: "You don't have to to come early",
      finders: [
        { kind: 'modal + base verb', pattern: "\\bdon't\\s+have\\s+to\\s+to\\s+[a-z]+\\b", flags: 'gi' },
        { kind: 'modal + base verb', pattern: "\\bdon't\\s+must\\b", flags: 'gi' },
      ],
    });
  }
  if (/\bhave to\b/.test(p) && !/don't/.test(p)) {
    out.push({
      typicalError: 'We have to to wear a uniform',
      finders: [
        { kind: 'modal + base verb', pattern: "\\bhave\\s+to\\s+to\\s+[a-z]+\\b", flags: 'gi' },
        { kind: 'modal + base verb', pattern: "\\bhas\\s+to\\s+to\\s+[a-z]+\\b", flags: 'gi' },
      ],
    });
  }
  if (/\bmust be\b/.test(p)) {
    out.push({
      typicalError: 'It must to be true',
      finders: [
        { kind: 'modal + base verb', pattern: '\\bmust\\s+to\\s+be\\b', flags: 'gi' },
        { kind: 'modal + base verb', pattern: '\\bmust\\s+been\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bcan't be\b/.test(p) || /cannot be/.test(p)) {
    out.push({
      typicalError: "It can't to be right",
      finders: [
        { kind: 'modal + base verb', pattern: "\\bcan'?t\\s+to\\s+be\\b", flags: 'gi' },
      ],
    });
  }
  // --- Week 5 speaking phrases ---
  if (/\bit was strange because\b/.test(p)) {
    out.push({
      typicalError: 'Was strange because I never buy things online',
      finders: [
        // Only at the start of a sentence: "The email was strange because…" is correct.
        { kind: 'missing subject', pattern: '(?<=^|[.!?\\n]\\s{0,3})(?:was|is)\\s+(?:very\\s+|really\\s+|so\\s+)?strange\\s+because\\b', flags: 'gi' },
      ],
    });
  }
  if (/\btold me that\b/.test(p)) {
    out.push({
      // "She said me that…" has its finder in the reported statements profile.
      typicalError: 'My friend told to me that it was a scam',
      finders: [
        // Not after "was", and not before a time: "the story she told to me that night" is correct.
        { kind: 'say/tell', pattern: '(?<!\\b(?:was|were|been|is|are)\\s+)\\btold\\s+to\\s+(?:me|us|him|them)\\s+that\\b(?!\\s+(?:day|night|morning|afternoon|evening|week|weekend|month|year|summer|winter|time)\\b)', flags: 'gi' },
      ],
    });
  }
  if (/\bturned out to be\b/.test(p)) {
    out.push({
      typicalError: 'It turned out be a joke',
      finders: [{ kind: 'turn out + to', pattern: '\\bturned\\s+out\\s+be\\b', flags: 'gi' }],
    });
  }

  // --- Week 5 pronunciation phrases ---
  if (/\bevery video\b/.test(p)) {
    out.push({
      typicalError: 'I watched every videos',
      finders: [
        { kind: 'every + singular noun', pattern: '\\bevery\\s+videos\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bnew device\b/.test(p)) {
    out.push({
      typicalError: 'They bought news devices',
      finders: [
        { kind: 'adjective form', pattern: '\\bnews\\s+devices\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bshould have\b/.test(p)) {
    out.push({
      typicalError: 'I should to have studied more',
      finders: [
        { kind: 'modal perfect', pattern: '\\bshould\\s+to\\s+have\\b', flags: 'gi' },
        { kind: 'modal perfect', pattern: "\\bshould\\s+have\\s+(?:go|do|eat|see|make|take|come|write|give|buy|say|tell|think|know|find|leave|begin|speak|break|choose|drive|forget|get|give|grow|hear|lose|meet|pay|read|run|sell|send|sit|sleep|stand|teach|understand|win)\\b", flags: 'gi' },
      ],
    });
  }

  // --- passive: was/were/is/are + participle ---
  if (/\bwas built\b/.test(p)) {
    out.push({
      typicalError: 'It was build in 1500',
      finders: [
        { kind: 'passive participle', pattern: '\\bwas\\s+build\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bis held\b/.test(p)) {
    out.push({
      typicalError: 'A festival is hold every year',
      finders: [
        { kind: 'passive participle', pattern: '\\bis\\s+hold\\b', flags: 'gi' },
        { kind: 'passive participle', pattern: '\\bwas\\s+hold\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bwere answered\b/.test(p)) {
    out.push({
      typicalError: 'The questions were answer quickly',
      finders: [
        { kind: 'passive participle', pattern: '\\bwere\\s+answer\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bpublished\b/.test(p) && p.length < 20) {
    out.push({
      typicalError: 'The book was publish last year',
      finders: [
        { kind: 'passive participle', pattern: '\\bwas\\s+publish\\b(?!ed)', flags: 'gi' },
      ],
    });
  }

  // --- verb patterns: forget/remember to, suggest doing, admit that ---
  if (/\bforget to\b/.test(p)) {
    out.push({
      typicalError: 'I forget to went to the shop',
      finders: [
        { kind: 'verb pattern', pattern: "\\bforget(?:s)?\\s+to\\s+(?:went|did|made|saw|took|had|got|bought|came|ate|wrote|gave|found|thought|knew|told|said)\\b", flags: 'gi' },
      ],
    });
  }
  if (/\bremember to\b/.test(p)) {
    out.push({
      typicalError: 'Remember to brought your passport',
      finders: [
        { kind: 'verb pattern', pattern: "\\bremember(?:s)?\\s+to\\s+(?:went|did|made|saw|took|had|got|bought|came|ate|wrote|gave|found|thought|knew|told|said|brought)\\b", flags: 'gi' },
      ],
    });
  }
  if (/\bsuggest doing\b/.test(p) || /\bsuggest starting\b/.test(p) || /\bsuggest a\b/.test(p) || /\bsuggest\b/.test(p)) {
    out.push({
      typicalError: 'I suggest to start earlier',
      finders: [
        { kind: 'verb pattern', pattern: '\\bsuggest(?:s|ed)?\\s+to\\s+[a-z]+\\b', flags: 'gi' },
      ],
    });
  }
  if (/\badmit that\b/.test(p)) {
    out.push({
      typicalError: 'He admit that he was wrong',
      finders: [
        { kind: 'reporting verb', pattern: "\\b(?:he|she|it)\\s+admit\\s+that\\b", flags: 'gi' },
      ],
    });
  }

  // --- linkers / clauses ---
  if (/\bbecause of\b/.test(p)) {
    out.push({
      typicalError: 'I stayed home because of it was raining',
      finders: [
        { kind: 'because of + noun', pattern: '\\bbecause\\s+of\\s+(?:it|he|she|they|we|i)\\s+(?:was|were|is|are|had|have)\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bso that\b/.test(p)) {
    out.push({
      typicalError: 'I studied so that I can to pass',
      finders: [
        { kind: 'so that clause', pattern: '\\bso\\s+that\\s+(?:i|we|you|he|she|they)\\s+(?:can|could|will|would)\\s+to\\s+[a-z]+\\b', flags: 'gi' },
      ],
    });
  }
  if (/\beven though\b/.test(p)) {
    out.push({
      typicalError: 'Even though but it was late, I stayed',
      finders: [
        { kind: 'linker', pattern: '\\beven\\s+though\\s+but\\b', flags: 'gi' },
        { kind: 'linker', pattern: '\\balthough\\s+but\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bas long as\b/.test(p)) {
    out.push({
      typicalError: 'You can come as long as you will call first',
      finders: [
        { kind: 'conditional linker', pattern: '\\bas\\s+long\\s+as\\s+(?:i|you|we|they|he|she|it)\\s+will\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bprovided that\b/.test(p)) {
    out.push({
      typicalError: 'I will help provided that you will pay me',
      finders: [
        { kind: 'conditional linker', pattern: '\\bprovided\\s+that\\s+(?:i|you|we|they|he|she|it)\\s+will\\b', flags: 'gi' },
      ],
    });
  }

  // --- comparisons / agreement / word choice ---
  if (/\bas big as\b/.test(p)) {
    out.push({
      typicalError: 'The room is as bigger as mine',
      finders: [
        { kind: 'comparison', pattern: '\\bas\\s+[a-z]+(?:er|est)\\s+as\\b', flags: 'gi' },
        { kind: 'comparison', pattern: '\\bas\\s+more\\s+[a-z]+\\s+as\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bdepend on\b/.test(p)) {
    out.push({
      typicalError: 'It depend of the weather',
      finders: [
        { kind: 'preposition', pattern: '\\bdepend(?:s|ed)?\\s+of\\b', flags: 'gi' },
        { kind: 'preposition', pattern: "\\b(?:it|this|that|he|she)\\s+depend\\s+on\\b", flags: 'gi' },
      ],
    });
  }
  if (/\bi believe\b/.test(p)) {
    out.push({
      typicalError: 'I am believe it is true',
      finders: [
        { kind: 'verb form', pattern: "\\b(?:i\\s+am|i'm)\\s+believe\\b", flags: 'gi' },
        { kind: 'verb form', pattern: "\\b(?:i\\s+am|i'm)\\s+agree\\b", flags: 'gi' },
      ],
    });
  }
  if (/\bwould rather\b/.test(p)) {
    out.push({
      typicalError: 'I would rather to stay home',
      finders: [
        { kind: 'verb pattern', pattern: '\\bwould\\s+rather\\s+to\\s+[a-z]+\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bit's time\b/.test(p) || /it is time/.test(p)) {
    out.push({
      typicalError: "It's time we will go",
      finders: [
        { kind: 'verb pattern', pattern: "\\bit'?s\\s+time\\s+(?:i|you|we|they|he|she)\\s+will\\b", flags: 'gi' },
      ],
    });
  }
  if (/\bbound to be\b/.test(p)) {
    out.push({
      typicalError: 'It is bound be difficult',
      finders: [
        { kind: 'verb pattern', pattern: '\\bbound\\s+be\\b', flags: 'gi' },
      ],
    });
  }

  // --- tense/word-form for common single-word key phrases ---
  // "opened", "worked hard", "finished the course", "stopped", "scored the goal",
  // "explained", "accepted", "practised", "confirmed", "published" (standalone) and
  // "I lived" are past-form key phrases.
  if (/\b(?:opened|worked hard|finished the course|stopped|scored the goal|explained|accepted|practised|confirmed|lived)\b/.test(p)) {
  const token = p.match(/\b(opened|worked|finished|stopped|scored|explained|accepted|practised|confirmed|lived)\b/)?.[1];
    const base = { opened: 'open', worked: 'work', finished: 'finish', stopped: 'stop', scored: 'score', explained: 'explain', accepted: 'accept', practised: 'practise', confirmed: 'confirm', lived: 'live' }[token];
    if (base) {
      out.push({
        typicalError: `Yesterday I ${base} it`,
        finders: [
          { kind: 'past tense', pattern: `\\b(?:yesterday|last\\s+(?:week|year|month|night|summer|winter|spring|autumn)|ago)\\b[^,.!?]{0,40}\\b${base}\\b`, flags: 'gi' },
          { kind: 'past tense', pattern: `\\b${base}\\b[^,.!?]{0,40}\\b(?:yesterday|last\\s+(?:week|year|month|night|summer|winter|spring|autumn)|ago)\\b`, flags: 'gi' },
        ],
      });
    }
  }

  // --- collocation / common Spanish-speaker word errors ---
  if (/\bhave a test\b/.test(p)) {
    out.push({
      typicalError: 'I need to make a test tomorrow',
      finders: [
        { kind: 'collocation', pattern: '\\b(?:make|do)\\s+a\\s+test\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bfeel better\b/.test(p)) {
    out.push({
      typicalError: 'I feel more better now',
      finders: [
        { kind: 'comparison', pattern: '\\bfeel\\s+more\\s+better\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bthe facts\b/.test(p)) {
    out.push({
      typicalError: 'We need to check the informations',
      finders: [
        { kind: 'word form', pattern: '\\binformations\\b', flags: 'gi' },
      ],
    });
  }
  if (/\badvice\b/.test(p)) {
    out.push({
      typicalError: 'She gave me an advice',
      finders: [
        { kind: 'countable/uncountable', pattern: '\\b(?:an|one|many)\\s+advices?\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bvegetable\b/.test(p)) {
    // A common Spanish-speaker grammar/word error around the same topic/word.
    out.push({
      typicalError: 'I eat much vegetables every day',
      finders: [
        { kind: 'countable/uncountable', pattern: '\\bmuch\\s+vegetables\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bthe world\b/.test(p)) {
    out.push({
      typicalError: 'People in all world know this',
      finders: [
        { kind: 'article', pattern: '\\bin\\s+all\\s+world\\b', flags: 'gi' },
      ],
    });
  }
  if (/\ba minute\b/.test(p)) {
    out.push({
      typicalError: 'Wait one moment, I need minute',
      finders: [
        { kind: 'article', pattern: '\\bneed\\s+minute\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bfrom your\b/.test(p)) {
    out.push({
      typicalError: 'I want to know more from your experience',
      finders: [
        { kind: 'preposition', pattern: '\\bfrom\\s+your\\s+experience\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bagain\b/.test(p) && p.length < 10) {
    out.push({
      typicalError: 'I want to do it another time again',
      finders: [
        { kind: 'word choice', pattern: '\\banother\\s+time\\s+again\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bputs forward\b/.test(p)) {
    out.push({
      typicalError: 'He put forward a good idea yesterday',
      finders: [
        { kind: 'subject-verb agreement', pattern: '\\b(?:he|she|it)\\s+put\\s+forward\\b[^,.!?]{0,30}\\b(?:yesterday|last\\s+week|last\\s+year)\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bsometimes suggest\b/.test(p) || /\bsources shape\b/.test(p)) {
    // general agreement: third person without -s
    out.push({
      typicalError: 'My teacher sometimes suggest this',
      finders: [
        { kind: 'subject-verb agreement', pattern: '\\b(?:he|she|it|my\\s+(?:teacher|friend|mother|father|boss))\\s+sometimes\\s+suggest\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bstays simple\b/.test(p)) {
    out.push({
      typicalError: 'The rule stay simple',
      finders: [
        { kind: 'subject-verb agreement', pattern: '\\b(?:it|this|that|the\\s+rule)\\s+stay\\s+simple\\b', flags: 'gi' },
      ],
    });
  }
  if (/\btravel\b/.test(p) && p.length < 12) {
    out.push({
      typicalError: 'I want to do a travel next year',
      finders: [
        { kind: 'collocation', pattern: '\\b(?:do|make)\\s+a\\s+travel\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bfor each\b/.test(p)) {
    out.push({
      typicalError: 'We need a plan for each of they',
      finders: [
        { kind: 'pronoun', pattern: '\\bfor\\s+each\\s+of\\s+(?:they|we|I|he|she)\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bshort message\b/.test(p)) {
    out.push({
      typicalError: 'I sent her a short message yesterday and she no answer',
      finders: [
        { kind: 'word order', pattern: '\\bshe\\s+no\\s+answer\\b', flags: 'gi' },
      ],
    });
  }


  // --- recovered rules (route/phrase frames) ---
  if (/\bthe biggest challenge i faced was\b/.test(p) || /\bbiggest challenge\b/.test(p)) {
    out.push({
      typicalError: 'The biggest challenge I face was the noise',
      finders: [
        { kind: 'key phrase frame', pattern: '\\bthe\\s+biggest\\s+challenge\\s+i\\s+face\\s+was\\b', flags: 'gi' },
        { kind: 'key phrase frame', pattern: '\\bthe\\s+biggest\\s+challenge\\s+i\\s+faced\\s+is\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bhelped me a lot\b/.test(p)) {
    out.push({
      typicalError: 'It help me a lot',
      finders: [
        { kind: 'key phrase frame', pattern: '\\b(?:it|this|that|he|she|they)\\s+help\\s+me\\s+a\\s+lot\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bwhen i look back\b/.test(p)) {
    out.push({
      typicalError: 'When I look back on it, I am very happy',
      finders: [
        { kind: 'key phrase frame', pattern: "\\bwhen\\s+i\\s+look\\s+back\\s+on\\s+(?:it|this|that)\\s*,?\\s+i\\s+am\\b", flags: 'gi' },
      ],
    });
  }
  if (/\bmy goal is to\b/.test(p)) {
    out.push({
      typicalError: 'My goal is run a marathon',
      finders: [
        { kind: 'verb pattern', pattern: '\\bmy\\s+goal\\s+is\\s+(?:run|study|learn|get|find|be|have|make|do|go|start|improve|change|travel)\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bi intend to\b/.test(p)) {
    out.push({
      typicalError: 'I intend to studying more',
      finders: [
        { kind: 'verb pattern', pattern: '\\bintend\\s+to\\s+[a-z]+ing\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bif it doesn't work out\b/.test(p) || (/\bif i don't get\b/.test(p))) {
    out.push({
      typicalError: "If it doesn't work out, I will to try again",
      finders: [
        { kind: 'conditional', pattern: "\\bif\\s+it\\s+doesn'?t\\s+work\\s+out\\s*,?\\s*i\\s+will\\s+to\\b", flags: 'gi' },
        { kind: 'conditional', pattern: "\\bif\\s+i\\s+don'?t\\s+get\\b[^,.!?]{0,40}\\bi\\s+will\\s+to\\b", flags: 'gi' },
      ],
    });
  }
  if (/\bi'd recommend\b/.test(p) || /\bi would recommend\b/.test(p) || /all in all, i'?d recommend/.test(p)) {
    out.push({
      typicalError: "I'd recommend to visit the old town",
      finders: [
        { kind: 'verb pattern', pattern: "\\b(?:i'd|i would)\\s+recommend\\s+to\\s+[a-z]+\\b", flags: 'gi' },
      ],
    });
  }
  if (/\bone of the (?:most|friendliest)\b/.test(p) || /\bone of the\b/.test(p) && /friendliest|most/.test(p)) {
    out.push({
      typicalError: 'It is one of the most nice place in town',
      finders: [
        { kind: 'superlative', pattern: '\\bone\\s+of\\s+the\\s+most\\s+[a-z]+\\s+(?:place|city|town|area|thing)\\b', flags: 'gi' },
        { kind: 'superlative', pattern: '\\bone\\s+of\\s+the\\s+(?:friendly|nice|pretty|cheap|quiet|clean|big|small)\\w*\\s+(?:place|city|town|area)\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bquieter\b/.test(p) || /\bbusier\b/.test(p)) {
    out.push({
      typicalError: "It's more quiet than my city",
      finders: [
        { kind: 'comparative', pattern: '\\bmore\\s+quiet\\s+than\\b', flags: 'gi' },
        { kind: 'comparative', pattern: '\\bmore\\s+busy\\s+than\\b', flags: 'gi' },
      ],
    });
  }
  if (/\byou mustn't\b/.test(p)) {
    out.push({
      typicalError: "You mustn't to smoke here",
      finders: [
        { kind: 'modal + base verb', pattern: "\\bmustn'?t\\s+to\\s+[a-z]+\\b", flags: 'gi' },
      ],
    });
  }
  if (/\bif you need\b/.test(p)) {
    out.push({
      typicalError: 'If you will need help, ask me',
      finders: [
        { kind: 'conditional', pattern: '\\bif\\s+you\\s+will\\s+need\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bi think we should\b/.test(p)) {
    out.push({
      typicalError: 'I think we should to go',
      finders: [
        { kind: 'modal + base verb', pattern: '\\bshould\\s+to\\s+(?:go|do|make|take|try|start|visit|see|buy|get|leave)\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bliving room\b/.test(p)) {
    out.push({
      typicalError: 'The room of living is big',
      finders: [
        { kind: 'word order', pattern: '\\broom\\s+of\\s+living\\b', flags: 'gi' },
      ],
    });
  }
  if (/\blook for work\b/.test(p)) {
    out.push({
      typicalError: 'I am looking for a work',
      finders: [
        { kind: 'countable/uncountable', pattern: '\\bfor\\s+a\\s+work\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bfirst for the club\b/.test(p)) {
    out.push({
      typicalError: 'It was the first time for the club to win',
      finders: [
        { kind: 'word choice', pattern: '\\bthe\\s+first\\s+time\\s+for\\s+the\\s+club\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bclear sequence\b/.test(p)) {
    out.push({
      typicalError: 'The story has not a clear sequence',
      finders: [
        { kind: 'word order', pattern: '\\bhas\\s+not\\s+a\\s+clear\\b', flags: 'gi' },
      ],
    });
  }
  // --- remaining plan lines / key phrases (A2 coverage) ---
  if (/\bgradually\b/.test(p) && p.length < 20) {
    out.push({
      typicalError: 'Gradually, I make some new friends',
      finders: [
        { kind: 'tense', pattern: '\\bgradually\\s*,?\\s*(?:i|we|they|he|she)\\s+(?:make|start|feel|get|learn|become|meet|find|go)\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bi'?m meeting\b/.test(p) || (/meeting\b/.test(p) && /starting/.test(p))) {
    out.push({
      typicalError: "I'm meet my friend on Monday",
      finders: [
        { kind: 'present continuous', pattern: "\\b(?:i'm|i am|we're|we are|they're|they are|he's|she's)\\s+(?:meet|start|go|come|leave|have|see|visit)\\b", flags: 'gi' },
      ],
    });
  }
  if ((/\bwhen\b/.test(p) || /\bas soon as\b/.test(p)) && /\bfinish\b/.test(p) && /i'?ll/.test(p)) {
    out.push({
      typicalError: "When I will finish, I'll call you",
      finders: [
        { kind: 'future time clause', pattern: '\\bwhen\\s+(?:i|you|we|they|he|she|it)\\s+will\\s+[a-z]+', flags: 'gi' },
        { kind: 'future time clause', pattern: '\\bas\\s+soon\\s+as\\s+(?:i|you|we|they|he|she|it)\\s+will\\s+[a-z]+', flags: 'gi' },
      ],
    });
  }
  if (/\bif i had more time\b/.test(p) || (/\bif i had\b/.test(p) && /i'?d\b/.test(p))) {
    out.push({
      typicalError: "If I would have more time, I'd travel more",
      finders: [
        { kind: 'conditional', pattern: '\\bif\\s+i\\s+would\\s+have\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bwelcome to\b/.test(p) || /there are a few things/.test(p)) {
    out.push({
      typicalError: 'There is a few things you need to know',
      finders: [
        { kind: 'there is/are', pattern: '\\bthere\\s+is\\s+a\\s+few\\s+things\\b', flags: 'gi' },
      ],
    });
  }
  if (/\byou can\b/.test(p) && /\buntil\b/.test(p)) {
    out.push({
      typicalError: 'You can to stay until Monday',
      finders: [
        { kind: 'modal + base verb', pattern: '\\bcan\\s+to\\s+[a-z]+\\b', flags: 'gi' },
      ],
    });
  }
  if (p === 'you should…' || p === 'you should...' || p === 'you should') {
    out.push({
      typicalError: 'You should to call me',
      finders: [
        { kind: 'modal + base verb', pattern: '\\bshould\\s+to\\s+[a-z]+\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bwhat time do you usually\b/.test(p)) {
    out.push({
      typicalError: 'What time you usually get up?',
      finders: [
        { kind: 'question word order', pattern: '\\bwhat\\s+time\\s+you\\s+usually\\s+[a-z]+\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bcould you tell me\b/.test(p)) {
    out.push({
      typicalError: 'Could you to tell me the time?',
      finders: [
        { kind: 'modal + base verb', pattern: '\\bcould\\s+you\\s+to\\s+tell\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bapart from that\b/.test(p)) {
    out.push({
      typicalError: 'Apart of that, everything was fine',
      finders: [
        { kind: 'preposition', pattern: '\\bapart\\s+of\\s+that\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bone local tradition is\b/.test(p)) {
    out.push({
      typicalError: 'One local tradition is make a big cake',
      finders: [
        { kind: 'passive/verb form', pattern: '\\b(?:tradition|custom)\\s+is\\s+(?:make|do|cook|celebrate|hold|eat|wear)\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bit started in\b/.test(p)) {
    out.push({
      typicalError: 'It started in 1882 by the architect',
      finders: [
        { kind: 'passive with by-agent', pattern: '\\b(?:it|this|that|the\\s+[a-z]+)\\s+started\\b[^,.!?]{0,60}\\bby\\s+(?:the\\s+)?[a-z]+', flags: 'gi' },
      ],
    });
  }
  if (/\bperfect for people who\b/.test(p)) {
    out.push({
      typicalError: "It's perfect for people who likes history",
      finders: [
        { kind: 'subject-verb agreement', pattern: '\\bpeople\\s+who\\s+likes\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bif you go, set off early\b/.test(p)) {
    out.push({
      typicalError: 'If you will go, set off early',
      finders: [
        { kind: 'conditional', pattern: '\\bif\\s+you\\s+will\\s+go\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bbefore i pay\b/.test(p)) {
    out.push({
      typicalError: 'Before I will pay, I want to check the price',
      finders: [
        { kind: 'future time clause', pattern: '\\bbefore\\s+(?:i|you|we|they|he|she|it)\\s+will\\s+[a-z]+\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bfinish the list\b/.test(p)) {
    out.push({
      typicalError: 'Yesterday I finish the list',
      finders: [
        { kind: 'past tense', pattern: '\\b(?:yesterday|last\\s+(?:week|year|month|night))\\b[^,.!?]{0,40}\\bfinish\\b', flags: 'gi' },
        { kind: 'past tense', pattern: '\\bfinish\\b[^,.!?]{0,40}\\b(?:yesterday|last\\s+(?:week|year|month|night))\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bthey stayed\b/.test(p)) {
    out.push({
      typicalError: 'Yesterday they stay at home',
      finders: [
        { kind: 'past tense', pattern: '\\b(?:yesterday|last\\s+(?:week|year|month|night))\\b[^,.!?]{0,40}\\bstay\\b', flags: 'gi' },
        { kind: 'past tense', pattern: '\\bstay\\b[^,.!?]{0,40}\\b(?:yesterday|last\\s+(?:week|year|month|night))\\b', flags: 'gi' },
      ],
    });
  }

  // --- Weeks 2-4 plan lines added in task 49 ---
  if (/\bif i don't\b/.test(p) && /i'?ll\b/.test(p)) {
    out.push({
      typicalError: "If I won't get a place, I'll try again",
      finders: [
        { kind: 'conditional', pattern: "\\bif\\s+(?:i|you|we|they|he|she|it)\\s+(?:won['’]t|will\\s+not)\\s+[a-z]+\\b", flags: 'gi' },
      ],
    });
  }
  if (/^what time do you\b/.test(p) && !/\busually\b/.test(p)) {
    out.push({
      typicalError: 'What time you finish work?',
      finders: [
        // Only at the start of a sentence: "Tell me what time you finish" is correct.
        { kind: 'question word order', pattern: '(?<=^|[.!?\\n]\\s{0,3})what\\s+time\\s+you\\s+[a-z]+\\b[^.!?\\n]{0,40}(?=\\?)', flags: 'gi' },
      ],
    });
  }
  if (/\bif you visit\b/.test(p)) {
    out.push({
      typicalError: 'If you will visit Bath, start at the Roman Baths',
      finders: [
        { kind: 'conditional', pattern: '\\bif\\s+you\\s+will\\s+(?:visit|go|come|travel|see|stay)\\b', flags: 'gi' },
      ],
    });
  }
  if (/\bthere's a local custom\b/.test(p)) {
    out.push({
      typicalError: 'There is many local customs',
      finders: [
        { kind: 'there is/are', pattern: "\\bthere(?:['’]s|\\s+is)\\s+(?:many|some|several|two|three)\\s+(?:[a-z]+\\s+)?(?:customs|traditions|festivals)\\b", flags: 'gi' },
      ],
    });
  }
  if (/\bi'd set off early\b/.test(p)) {
    out.push({
      typicalError: "I'd to set off early, because it gets busy",
      finders: [
        { kind: 'would + base verb', pattern: "\\b(?:i['’]d|i\\s+would)\\s+to\\s+(?:set|go|start|visit|take|leave|get|see|recommend)\\b", flags: 'gi' },
      ],
    });
  }

  return out;
}

/** Collect the key phrases for a week (pronunciation key phrases + notice phrases). */
export function keyPhrasesForWeek(weekNumber) {
  const pron = pronunciationByWeek.get(Number(weekNumber));
  const support = supportByWeek.get(Number(weekNumber));
  const pronPhrases = (pron?.keyPhrases ?? []).map((item) => String(item.phrase ?? '').trim()).filter(Boolean);
  const notice = Array.isArray(support?.noticePhrases) ? support.noticePhrases.map((s) => String(s).trim()).filter(Boolean) : [];
  return [...new Set([...pronPhrases, ...notice])];
}

/** All plan lines + key phrases for a week (the A2 scope). */
export function phrasesForWeek(weekNumber) {
  return [...new Set([...planLinesForWeek(weekNumber), ...keyPhrasesForWeek(weekNumber)])];
}

/**
 * Finder specs for a week's plan lines and key phrases. Each spec has a
 * typicalError (for tests) and the finder patterns to install.
 */
export function phraseFinderSpecsForWeek(weekNumber) {
  const phrases = phrasesForWeek(weekNumber);
  const specs = [];
  for (const phrase of phrases) {
    const rules = rulesForPhrase(phrase);
    for (const rule of rules) {
      specs.push({ phrase, typicalError: rule.typicalError, finders: rule.finders });
    }
  }
  // Always-on safety net for the problem's explicit examples (common across weeks).
  specs.push({
    phrase: '(common)',
    typicalError: 'I am agree with this idea',
    finders: [{ kind: 'verb form', pattern: "\\b(?:i\\s+am|i'm)\\s+agree\\b", flags: 'gi' }],
  });
  specs.push({
    phrase: '(common)',
    typicalError: 'I am believe this is right',
    finders: [{ kind: 'verb form', pattern: "\\b(?:i\\s+am|i'm)\\s+believe\\b", flags: 'gi' }],
  });
  // G (34e Sitges): common real-answer misses — general, not sentence-specific.
  specs.push({
    phrase: '(common)',
    typicalError: 'people who loves history',
    finders: [{ kind: 'subject-verb agreement', pattern: "\\b(?:people|families|friends|students|those|visitors|tourists|children)\\s+who\\s+(?:loves|enjoys|likes|wants|needs|lives|works|has|goes|makes|takes|prefers)\\b", flags: 'gi' }],
  });
  specs.push({
    phrase: '(common)',
    typicalError: 'I recommend to visit the old church',
    finders: [{ kind: 'verb pattern', pattern: "\\b(?:recommend|suggest)\\s+to\\s+[a-z]+\\b", flags: 'gi' }],
  });
  specs.push({
    phrase: '(common)',
    typicalError: 'you should setting off early',
    finders: [{ kind: 'modal + base verb', pattern: "\\b(?:should|could|would|might|must|can)\\s+(?:setting|getting|going|coming|doing|making|taking|having|being|seeing|visiting|eating|living|working|studying|playing|starting|leaving|meeting|sitting|putting|running|swimming)\\b", flags: 'gi' }],
  });
  specs.push({
    phrase: '(common)',
    typicalError: 'I would to meet new friends',
    finders: [{ kind: 'modal + base verb', pattern: "\\bwould\\s+to\\s+[a-z]+\\b", flags: 'gi' }],
  });
  return specs;
}

/** The finder patterns (only) for a week, de-duped, ready for collect(). */
export function phraseFinderPatternsForWeek(weekNumber) {
  const specs = phraseFinderSpecsForWeek(weekNumber);
  return dedupe(specs.flatMap((spec) => spec.finders));
}

/** True when the text would be flagged by any finder for this week. */
export function isFlaggedByPhraseFinders(text, weekNumber) {
  const source = String(text ?? '');
  return phraseFinderPatternsForWeek(weekNumber).some((finder) => new RegExp(finder.pattern, finder.flags ?? 'g').test(source));
}
