import { runLedger } from '../scripts/real-model-eval/ledger.mjs';
const ledger = runLedger({
  id: 'F22', run: 1, provider: 'openai', expected: [{ wrong: 'is hold' }],
  evidence: {
    betterAvailable: true, better: 'x', proposed: [{ original: 'is hold' }], rejected: [],
    verification: { accepted: [], decisions: [], counts: { provider_error: 1 }, failed: true },
  },
});
console.log(ledger.rows[0].outcome, ledger.summary);
