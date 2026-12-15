import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyOutcome, runLedger, pipelineDropReport, spansMatch, reclassifySavedLedger } from '../../scripts/real-model-eval/ledger.mjs';
import { matchExpected } from '../../scripts/real-model-eval/matcher.mjs';

const error = { wrong: 'is hold', accepted: ['is held'] };

test('spansMatch tolerates wording around the changed words but not a different span', () => {
  assert.equal(spansMatch('A big flower festival is hold every May', 'is hold'), true);
  assert.equal(spansMatch('is held', 'is hold'), false);
  assert.equal(spansMatch('', 'is hold'), false);
});

test('kept when the wrong span is gone from an available Better', () => {
  assert.equal(classifyOutcome({ error, evidence: { better: 'It is held every May.', betterAvailable: true }, keepKnown: true }), 'kept');
  // A deleted span is absent from ANY text, so only the matcher can say a
  // deletion was repaired; without it, absence is not treated as success.
  const deletion = { wrong: 'most nicer', accepted: ['nicer'] };
  assert.equal(classifyOutcome({ error: deletion, evidence: { better: 'It is nicer.', betterAvailable: true } }), 'model_proposed_none');
  assert.equal(classifyOutcome({ error: deletion, evidence: { better: 'It is nicer.', betterAvailable: true }, keepKnown: true }), 'kept');
});

test('model_proposed_none when the model returned no correction for the span', () => {
  assert.equal(classifyOutcome({ error, evidence: { better: null, betterAvailable: false, proposed: [] } }), 'model_proposed_none');
  assert.equal(
    classifyOutcome({ error, evidence: { better: null, betterAvailable: false, proposed: [{ original: 'walls meets', corrected_sentence: 'walls meet' }] } }),
    'model_proposed_none',
  );
});

test('model_proposed_no_fix separates an overlapping partial edit from a validator loss', () => {
  const expected = { wrong: 'run half marathon', accepted: ['run a half marathon'] };
  const evidence = {
    betterAvailable: true,
    proposed: [{
      original: 'My goal is run half marathon in spring.',
      corrected_sentence: 'My goal is to run half marathon in spring.',
    }],
    rejected: [{ reason: 'unexplained_change', original: 'My goal is run half marathon in spring.' }],
    verification: { accepted: [], decisions: [] },
  };
  assert.equal(classifyOutcome({ error: expected, evidence }), 'model_proposed_no_fix');
});

test('short accepted proposals are composed with the expected span before classifying a pipeline loss', () => {
  const expected = { wrong: 'I live in Barcelona since two years', accepted: ["I've lived in Barcelona for two years", 'I have lived in Barcelona for two years'] };
  const partial = { original: 'live in Barcelona since two years', corrected_sentence: 'have lived in Barcelona for two years' };
  assert.equal(classifyOutcome({
    error: expected,
    evidence: { proposed: [partial], rejected: [{ original: partial.original, reason: 'unexplained_change' }] },
  }), 'validator_dropped');
  assert.equal(classifyOutcome({
    error: expected,
    evidence: { proposed: [partial], rejected: [], betterAvailable: true,
      verification: { accepted: [partial], decisions: [] } },
  }), 'kept_elsewhere');
});

test('validator_dropped when the shared quality gate rejected the proposal', () => {
  const evidence = {
    better: 'A big flower festival is hold every May.',
    betterAvailable: true,
    proposed: [{ original: 'is hold', corrected_sentence: 'is held' }],
    rejected: [{ reason: 'unexplained_change', original: 'is hold' }],
    verification: { accepted: [], decisions: [] },
  };
  assert.equal(classifyOutcome({ error, evidence }), 'validator_dropped');
});

test('verifier_dropped when an accepted edit was vetoed after the guards', () => {
  const evidence = {
    better: 'A big flower festival is hold every May.',
    betterAvailable: true,
    proposed: [{ original: 'is hold', corrected_sentence: 'is held' }],
    rejected: [],
    verification: { accepted: [], decisions: [{ id: 0, verdict: 'original_correct' }] },
  };
  assert.equal(classifyOutcome({ error, evidence }), 'verifier_dropped');
});

test('better_unavailable only when the verifier had approved the span', () => {
  const evidence = {
    better: '',
    betterAvailable: false,
    proposed: [{ original: 'is hold', corrected_sentence: 'is held' }],
    rejected: [],
    verification: { accepted: [{ original: 'is hold', corrected_sentence: 'is held' }], decisions: [] },
  };
  assert.equal(classifyOutcome({ error, evidence }), 'better_unavailable');
});

test('a run ledger groups the outcomes for one fixture run', () => {
  const ledger = runLedger({
    id: 'F17', run: 1, provider: 'groq',
    expected: [{ wrong: 'can to relax' }, { wrong: 'I know have work' }],
    keptWs: ['can to relax'],
    evidence: {
      better: 'I can relax.', betterAvailable: true,
      proposed: [{ original: 'can to relax', corrected_sentence: 'can relax' }],
      rejected: [], verification: { accepted: [], decisions: [{ id: 0, verdict: 'rejected' }] },
    },
  });
  assert.deepEqual(ledger.rows.map((row) => row.outcome), ['kept', 'model_proposed_none']);
  assert.deepEqual(ledger.summary, { kept: 1, model_proposed_none: 1 });
});

test('pipelineDropReport flags a fixture only when EVERY provider dropped a valid correction', () => {
  const make = (provider, outcome) => ({
    id: 'F17', run: 1, provider,
    rows: [{ id: 'F17', run: 1, provider, wrong: 'can to relax', outcome }],
  });
  const report = pipelineDropReport([
    make('groq', 'validator_dropped'), make('gemini', 'verifier_dropped'),
    make('anthropic', 'kept_elsewhere'), make('openai', 'better_unavailable'),
  ], { fixtureIds: ['F17'] });
  assert.equal(report.everyProvider[0].everyProviderDrops, true);
  assert.deepEqual(report.pipelineFirst, ['F17']);

  // One provider whose miss is the model's own is enough to clear the fixture.
  const oneModelMiss = pipelineDropReport([
    make('groq', 'validator_dropped'), make('gemini', 'model_proposed_none'), make('openai', 'verifier_dropped'),
  ], { fixtureIds: ['F17'] });
  assert.equal(oneModelMiss.everyProvider[0].everyProviderDrops, false);

  const notEvery = pipelineDropReport([
    make('groq', 'validator_dropped'), make('gemini', 'model_proposed_none'),
  ], { fixtureIds: ['F17'] });
  assert.equal(notEvery.everyProvider[0].everyProviderDrops, false);
  assert.deepEqual(notEvery.pipelineFirst, []);

  // A model miss for every provider is NOT a pipeline drop.
  const modelMiss = pipelineDropReport([make('groq', 'model_proposed_none'), make('gemini', 'model_proposed_none')], { fixtureIds: ['F17'] });
  assert.deepEqual(modelMiss.pipelineFirst, []);
});

test('a model miss for SOME providers and a guard drop for others is reported as a split, not a pipeline fault', () => {
  const make = (provider, outcome) => ({ id: 'F20', run: 2, provider, rows: [{ id: 'F20', run: 2, provider, wrong: 'is hold', outcome }] });
  const report = pipelineDropReport([
    make('groq', 'validator_dropped'), make('gemini', 'model_proposed_none'), make('openai', 'kept'),
  ], { fixtureIds: ['F20'] });
  assert.deepEqual(report.pipelineFirst, []);
  const providers = report.everyProvider[0].providers;
  assert.deepEqual(providers.groq.drops, { validator_dropped: 1 });
  assert.equal(providers.gemini.modelMisses, 1);
  assert.equal(providers.openai.kept, 1);
});

test('a real deletion is kept when the matcher says so, even though the wrong span is absent from every text', () => {
  // "most nicest" → "nicest": the wrong words vanish from ANY text, so the
  // matcher decides. This is the shape that made naive ledgers count a fixed
  // deletion as a miss.
  const better = 'In fact, it is one of the nicest places in Spain for walking.';
  const expected = [{ wrong: 'most nicest', accepted: ['nicest'] }];
  const found = matchExpected(better, expected);
  assert.equal(found[0].found, true);
  const ledger = runLedger({
    id: 'F22', run: 1, provider: 'gemini', expected,
    keptWs: found.filter((item) => item.found).map((item) => item.wrong),
    evidence: { better, betterAvailable: true, proposed: [], rejected: [] },
  });
  assert.equal(ledger.rows[0].outcome, 'kept');
});

test('a verifier that errored is a provider fault, not a veto', () => {
  const error = { wrong: 'is hold', accepted: ['is held'] };
  const evidence = {
    betterAvailable: true, better: 'The festival is hold every May.',
    proposed: [{ original: 'is hold', corrected_sentence: 'is held' }], rejected: [],
    verification: { accepted: [], decisions: [], counts: { provider_error: 1 }, failed: true },
  };
  assert.equal(classifyOutcome({ error, evidence }), 'verifier_fault');
  const healthy = { ...evidence, verification: { accepted: [], decisions: [], counts: { corrected_incorrect: 1 }, failed: false } };
  assert.equal(classifyOutcome({ error, evidence: healthy }), 'verifier_dropped', 'a real veto is still a veto');
});

test('the drop report keeps verifier faults out of the pipeline-drop count', () => {
  const ledger = runLedger({
    id: 'F22', run: 1, provider: 'openai', expected: [{ wrong: 'is hold' }],
    evidence: {
      betterAvailable: true, better: 'x', proposed: [{ original: 'is hold' }], rejected: [],
      verification: { accepted: [], decisions: [], counts: { provider_error: 1 }, failed: true },
    },
  });
  const report = pipelineDropReport([ledger], { fixtureIds: ['F22'] });
  const stats = report.everyProvider[0].providers.openai;
  assert.equal(stats.verifierFaults, 1);
  assert.deepEqual(stats.drops, {});
  // A verifier fault alone must not brand the fixture "pipeline first".
  assert.equal(report.everyProvider[0].everyProviderDrops, false);
});

test('a saved ledger with evidence is re-classified by today\'s rules, not frozen', () => {
  // A file written before verifier_fault existed has a summary that calls
  // these edits vetoes. With the evidence saved, the rebuild must correct it.
  const saved = {
    id: 'F22', run: 1, provider: 'openai', summary: { verifier_dropped: 1 },
    evidence: {
      betterAvailable: true, better: 'x', proposed: [{ original: 'is hold' }], rejected: [],
      verification: { accepted: [], decisions: [], counts: { provider_error: 1 }, failed: true },
    },
    keptWs: [],
  };
  assert.equal(reclassifySavedLedger(saved, [{ wrong: 'is hold' }])[0].outcome, 'verifier_fault');
  const report = pipelineDropReport([saved], { fixtureIds: ['F22'], expectedFor: () => [{ wrong: 'is hold' }] });
  assert.equal(report.everyProvider[0].providers.openai.verifierFaults, 1);
  // Without evidence or expectations it falls back to the stored summary.
  const old = { id: 'F22', run: 1, provider: 'openai', summary: { verifier_dropped: 1 } };
  assert.equal(pipelineDropReport([old], { fixtureIds: ['F22'] }).everyProvider[0].providers.openai.drops.verifier_dropped, 1);
});
