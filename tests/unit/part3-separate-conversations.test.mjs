/**
 * From Week 5 the Labs and the week page have different Part 3 topics, so each
 * has its own saved conversation (migration 0114). Weeks 1-4 share one.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { part3World } from '../helpers/part3-world.mjs';

const PHONE = 'I think the cheap phone is better because it is simple.';
const AUNT = 'My aunt should use a strong password for her email.';
const said = (conversation) => conversation.turns.map((turn) => turn.transcript);

test('Week 5: after a talk in the Labs, the week page starts empty', async () => {
  const world = await part3World();
  assert.equal((await world.say(PHONE, { source: 'labs' })).status, 200);
  const page = await world.conversation(5);
  assert.deepEqual(said(page), []);
  assert.equal(page.turnsUsed, 0);
});
