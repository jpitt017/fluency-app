/**
 * From Week 5 the Labs and the week page have different Part 3 topics, so each
 * has its own saved conversation (migration 0114). Weeks 1-4 share one.
 * The real routes and loaders run on a small in-memory database.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { OTHER, USER, part3World } from '../helpers/part3-world.mjs';
import { speakingWorkCards } from '../../lib/curriculum/portfolio-speaking.mjs';
import { weekSavedSpeakingItems } from '../../lib/curriculum/week-saved-speaking.mjs';

const PHONE = 'I think the cheap phone is better because it is simple.';
const AUNT = 'My aunt should use a strong password for her email.';
const said = (conversation) => conversation.turns.map((turn) => turn.transcript);
const labs = { source: 'labs' };
const labsCount = async (world, week = 5) => (await (await world.load('lib/curriculum/part3-conversation.ts')).readPart3TurnCounts(world.client, USER, [week]))[week];
const recordings = async (world, options) => (await world.load('lib/curriculum/work-storage.ts')).loadRecordings(world.client, USER, options);
const ok = (response) => { assert.equal(response.status, 200, JSON.stringify(response.body)); return response.body; };

test('Week 5: after a talk in the Labs, the week page starts empty', async () => {
  const world = await part3World();
  ok(await world.say(PHONE, labs));
  const page = await world.conversation(5);
  assert.deepEqual(said(page), []);
  assert.equal(page.turnsUsed, 0);
  assert.deepEqual([said(await world.conversation(5, labs)), await labsCount(world)], [[PHONE], 1]);
});

test('Week 5: after a talk on the week page, the Labs start empty', async () => {
  const world = await part3World();
  ok(await world.say(AUNT));
  assert.deepEqual([said(await world.conversation(5, labs)), await labsCount(world)], [[], 0]);
  assert.deepEqual(said(await world.conversation(5)), [AUNT]);
  // Each place counts from its own first turn.
  const first = ok(await world.say(PHONE, labs));
  assert.deepEqual([first.turnIndex, first.turnsUsed, first.turnsRemaining], [1, 1, 11]);
  assert.deepEqual(world.turns.map((turn) => turn.source), ['week', 'labs']);
});

test('Week 5: each place has its own limit of 12 turns', async () => {
  const world = await part3World();
  for (let turn = 1; turn <= 12; turn += 1) assert.equal(ok(await world.say(PHONE, labs)).turnsRemaining, 12 - turn);
  assert.equal((await world.say(PHONE, labs)).status, 409);
  for (let turn = 1; turn <= 12; turn += 1) assert.equal(ok(await world.say(AUNT)).turnsRemaining, 12 - turn);
  assert.equal((await world.say(AUNT)).status, 409);
  assert.deepEqual([(await world.conversation(5)).turnsUsed, await labsCount(world)], [12, 12]);
});

test('a retry finds its own recording, in its own place only', async () => {
  const world = await part3World();
  const saveKey = randomUUID();
  const first = ok(await world.say(PHONE, { ...labs, saveKey }));
  for (let turn = 0; turn < 4; turn += 1) ok(await world.say(AUNT));
  // Four newer turns on the week page do not hide the one in the Labs.
  const again = ok(await world.say(PHONE, { ...labs, saveKey, again: true }));
  assert.deepEqual([again.turnId, again.turnIndex, again.turnsUsed], [first.turnId, 1, 1]);
  assert.equal(world.turns.length, 5, 'nothing is saved twice');
  // The same key from the other place is not that place's recording.
  const other = ok(await world.say(AUNT, { saveKey, again: true }));
  assert.notEqual(other.turnId, first.turnId);
  assert.equal(world.turns.at(-1).source, 'week');
});

test('an unknown place saves nothing and asks no AI', async () => {
  const world = await part3World();
  for (const source of ['Labs', 'lesson', 'week,labs']) assert.equal((await world.say(PHONE, { source })).status, 400);
  assert.deepEqual([world.turns, world.reserveCalls], [[], []]);
  ok(await world.say(AUNT, { source: 'week' }));
  assert.equal(world.turns[0].source, 'week');
});

test('the final check marks its own conversation: the Labs never finish the week page', async () => {
  const world = await part3World();
  const { loadWeekProgress } = await world.load('lib/curriculum/week-progress.ts');
  const done = async () => (await loadWeekProgress(USER, 5)).speaking.itemsAnswered;
  const aunt = ok(await world.say(AUNT));
  const phone = ok(await world.say(PHONE, labs));
  assert.equal(ok(await world.finish({ ...labs, turnId: phone.turnId })).discussionSaved, true);
  assert.deepEqual([(await world.conversation(5)).finished, (await world.conversation(5, labs)).finished, await done()], [false, true, 0]);

  // A turn of the other place is never attached, even if the browser names it.
  assert.equal(ok(await world.finish({ turnId: phone.turnId })).discussionSaved, false);
  assert.equal(ok(await world.finish({ ...labs, turnId: aunt.turnId })).discussionSaved, false);
  assert.deepEqual([(await world.conversation(5)).finished, await done()], [false, 0]);

  // A newer turn in the Labs does not stop the week page from finishing.
  ok(await world.say(PHONE, labs));
  assert.equal(ok(await world.finish({ turnId: aunt.turnId })).discussionSaved, true);
  assert.deepEqual([(await world.conversation(5)).finished, (await world.conversation(5, labs)).finished, await done()], [true, false, 1]);
  assert.equal(world.tables.speaking_attempts.at(-1).audio_path, world.turns[0].recording_path);
});

/** One checked discussion in each place, the Labs turns between the others. */
async function twoDiscussions(schema) {
  const world = await part3World({ schema });
  ok(await world.say(AUNT));
  ok(await world.say(PHONE, labs));
  const aunt = ok(await world.say(`${AUNT} I agree with you.`));
  const phone = ok(await world.say(`${PHONE} I agree with you.`, labs));
  ok(await world.finish({ ...labs, turnId: phone.turnId }));
  world.tables.speaking_attempts.at(-1).feedback.summary = 'About the phone.';
  ok(await world.finish({ turnId: aunt.turnId }));
  world.tables.speaking_attempts.at(-1).feedback.summary = 'About the aunt.';
  return world;
}

test('My work and the week page list keep the two discussions, and their feedback, apart', async () => {
  const world = await twoDiscussions();
  const saved = await recordings(world);
  const cards = speakingWorkCards(saved);
  assert.deepEqual(cards.map((card) => [card.id, card.name, card.feedback.summary, card.turns.map((turn) => turn.transcript)]), [
    ['discussion-5', 'Week 5 · Part 3 · Discussion', 'About the aunt.', [AUNT, `${AUNT} I agree with you.`]],
    ['discussion-5-practice', 'Week 5 · Part 3 · Discussion (Practice)', 'About the phone.', [PHONE, `${PHONE} I agree with you.`]],
  ]);
  assert.doesNotMatch(JSON.stringify(saved), /\/part3\/5\/[^"]*\.webm/, 'no Storage key leaves the loader');
  const list = weekSavedSpeakingItems(saved);
  assert.equal(list.length, 6);
  for (const item of list) assert.equal(/\(Practice\)$/.test(item.label), /phone/i.test(item.transcript + (item.feedback?.summary ?? '')), item.label);

  const { speakingDoneForWeek } = await world.load('lib/curriculum/work-storage.ts');
  assert.equal(speakingDoneForWeek(saved, 5), true);
  assert.equal(speakingDoneForWeek(saved.filter((item) => item.part3Source === 'labs'), 5), false);
  // A checked discussion whose turn is not known could be from the Labs.
  const unknown = { ...saved.find((item) => item.kind === 'attempt'), part3Source: undefined };
  assert.equal(speakingDoneForWeek([unknown], 5), false);
  assert.equal(speakingDoneForWeek([{ ...unknown, weekNumber: 4 }], 4), true, 'Weeks 1-4 as before');
});

test('the teacher page plays only the turns of the same discussion, and says which place', async () => {
  const world = await twoDiscussions();
  world.tables.teacher_feedback = [];
  const { loadTeacherFeedbackQueue } = await world.load('lib/b1b2/data.ts');
  const { items } = await loadTeacherFeedbackQueue([{ user_id: USER, full_name: 'Fake Learner' }]);
  const checked = items.filter((item) => item.targetType === 'attempt');
  assert.deepEqual(checked.map((item) => [item.title, item.recordings.map((recording) => recording.label)]), [
    ['Week 5 · Part 3 discussion', ['Week 5 · Discussion turn 1', 'Week 5 · Discussion turn 2']],
    ['Week 5 · Part 3 discussion (Practice)', ['Week 5 · Practice discussion turn 1', 'Week 5 · Practice discussion turn 2']],
  ]);
  const ids = (source) => world.turns.filter((turn) => turn.source === source).map((turn) => turn.id);
  assert.deepEqual(checked.map((item) => item.recordings.map((recording) => recording.id)), [ids('week'), ids('labs')]);
  assert.deepEqual(items.filter((item) => item.targetType === 'part3').map((item) => item.title).sort(), [
    'Week 5 · Part 3 turn 1', 'Week 5 · Part 3 turn 1 (Practice)', 'Week 5 · Part 3 turn 2', 'Week 5 · Part 3 turn 2 (Practice)',
  ]);
});

test('another learner’s turns are never shown, counted, found again or marked', async () => {
  const world = await part3World();
  world.user = OTHER;
  const saveKey = randomUUID();
  for (let turn = 0; turn < 12; turn += 1) ok(await world.say(AUNT, { saveKey }));
  const theirs = world.turns.at(-1).id;
  world.user = USER;
  assert.deepEqual([said(await world.conversation(5)), (await world.conversation(5)).turnsUsed, await labsCount(world)], [[], 0, 0]);
  assert.equal(ok(await world.finish({ turnId: theirs })).discussionSaved, false);
  const mine = ok(await world.say(AUNT, { saveKey, again: true }));
  assert.deepEqual([mine.turnIndex, mine.turnsUsed], [1, 1]);
  assert.notEqual(mine.turnId, theirs);
  assert.equal((await recordings(world)).filter((item) => item.kind === 'part3').length, 1);
});

test('Weeks 1-4 do not change: one shared conversation, the old function, no source', async () => {
  for (const week of [1, 2, 3, 4]) {
    const seen = [];
    for (const schema of ['old', 'new']) {
      const world = await part3World({ schema });
      const saveKey = randomUUID();
      ok(await world.say(PHONE, { ...labs, week, saveKey }));
      const last = ok(await world.say(AUNT, { week }));
      assert.equal(ok(await world.say(PHONE, { week, saveKey, again: true })).turnIndex, 1, 'found from both places');
      const both = [await world.conversation(week), await world.conversation(week, labs)];
      for (const conversation of both) assert.deepEqual([said(conversation), conversation.turnsUsed], [[PHONE, AUNT], 2]);
      // The Labs can finish a discussion that went on from the week page.
      assert.equal(ok(await world.finish({ ...labs, week, turnId: last.turnId })).discussionSaved, true);
      assert.equal((await world.conversation(week)).finished, true);
      for (let turn = 3; turn <= 12; turn += 1) assert.equal(ok(await world.say(PHONE, { week, ...(turn % 2 ? labs : {}) })).turnsUsed, turn);
      for (const place of [{}, labs]) assert.equal((await world.say(PHONE, { week, ...place })).status, 409);
      assert.equal(await labsCount(world, week), 12);
      assert.ok(world.reserveCalls.every((call) => !('p_source' in call)));
      assert.ok(world.turns.every((turn) => (turn.source ?? null) === null));
      const cards = speakingWorkCards(await recordings(world, { weekNumber: week }));
      seen.push(cards.map((card) => [card.id, card.name, card.turns.map((turn) => turn.transcript)]));
      assert.equal(cards.length, 1);
    }
    assert.deepEqual(seen[0], seen[1], 'the same before and after 0114');
  }
});

test('before 0114 the new app works as the app does now: nothing fails, Week 5 is still shared', async () => {
  const world = await twoDiscussions('old');
  assert.equal(world.turns.length, 4);
  assert.deepEqual(world.turns.map((turn) => turn.turn_index), [1, 2, 3, 4]);
  for (const options of [undefined, labs]) assert.equal((await world.conversation(5, options)).turns.length, 4);
  assert.equal(await labsCount(world), 4);
  const cards = speakingWorkCards(await recordings(world));
  assert.deepEqual(cards.map((card) => [card.id, card.turns.length]), [['discussion-5', 4]]);
  world.tables.teacher_feedback = [];
  const { items } = await (await world.load('lib/b1b2/data.ts')).loadTeacherFeedbackQueue([{ user_id: USER, full_name: 'Fake Learner' }]);
  assert.equal(items.filter((item) => item.targetType === 'part3').length, 4);
});

test('Week 5 turns with no source (the old app, or before 0114) stay in My work and in neither conversation', async () => {
  const world = await part3World({ schema: 'old' });
  const old = ok(await world.say(PHONE, labs));
  ok(await world.finish({ ...labs, turnId: old.turnId }));
  // 0114 is applied: the row stays as it is, with an empty source.
  world.schema = 'new';
  world.turns[0].source = null;
  for (const options of [undefined, labs]) assert.deepEqual([said(await world.conversation(5, options)), (await world.conversation(5, options)).finished], [[], false]);
  assert.equal(ok(await world.say(AUNT)).turnIndex, 1);
  const cards = speakingWorkCards(await recordings(world));
  assert.deepEqual(cards.map((card) => [card.id, card.turns.length, Boolean(card.feedback)]), [['discussion-5', 1, false], ['discussion-5-earlier', 1, true]]);

  // The old app after 0114 calls the function without a source.
  const reserved = await world.client.rpc('reserve_speaking_part3_turn', { p_user_id: USER, p_week_number: 5, p_turn_id: randomUUID(), p_extension: 'webm' });
  assert.deepEqual([reserved.error, reserved.data.turnIndex, world.turns.at(-1).source], [null, 2, null]);
});
