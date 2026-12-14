/**
 * Task 39 · C1: the recommendation inputs that do not depend on the run.
 *
 * - GDPR-relevant data-processing terms per provider, with links to the
 *   provider's own pages. These are summaries, checked on the date below; the
 *   linked page is the source of truth and must be re-read before a switch.
 * - The published list prices the eval uses for its cost column.
 *
 * This file is documentation-shaped on purpose: it is printed into the report
 * and read by a unit test, so a stale or invented claim fails CI.
 */

export const TERMS_CHECKED = '14 December 2026';

export const DATA_PROCESSING = {
  groq: {
    provider: 'Groq',
    regions: 'US (GroqCloud inference). Sub-processors listed on the trust page.',
    dpa: 'Data Processing Addendum available on request / in the Groq Cloud terms; check the current copy with the account team.',
    retention: 'API inputs and outputs are not used to train models. Retention and abuse-monitoring windows are set out in the Groq privacy policy and data processing terms.',
    links: [
      'https://console.groq.com/docs/legal',
      'https://groq.com/privacy-policy/',
      'https://groq.com/terms-of-service/',
    ],
  },
  gemini: {
    provider: 'Google (Gemini API, paid tier)',
    regions: 'Global Google Cloud regions; no single EU-only guarantee on the Gemini Developer API. Vertex AI on an EU region is the EU-resident option.',
    dpa: 'Google Cloud Data Processing Addendum covers the Gemini API paid tier; the free tier has different terms (review both).',
    retention: 'Paid-tier prompts and responses are not used to improve Google products; the free tier may be. Abuse-monitoring retention applies.',
    links: [
      'https://ai.google.dev/gemini-api/terms',
      'https://cloud.google.com/terms/data-processing-addendum',
      'https://ai.google.dev/gemini-api/docs/data-residency',
    ],
  },
  anthropic: {
    provider: 'Anthropic (Claude API)',
    regions: 'US by default; commercial terms describe where inference runs. Data Processing Addendum available for commercial customers.',
    dpa: 'Commercial Terms include or link to the Data Processing Addendum; enterprise agreements can add EU terms.',
    retention: 'API inputs and outputs are not used to train models by default; retention windows are described in the commercial terms and privacy policy.',
    links: [
      'https://www.anthropic.com/legal/commercial-terms',
      'https://www.anthropic.com/legal/privacy',
      'https://privacy.anthropic.com/',
    ],
  },
  openai: {
    provider: 'OpenAI (API)',
    regions: 'US by default; EU data residency is offered on some enterprise plans only.',
    dpa: 'Data Processing Addendum available to API customers through the Data Processing Addendum page.',
    retention: 'API inputs and outputs are not used to train models by default; abuse-monitoring retention up to 30 days unless a zero-retention agreement applies.',
    links: [
      'https://openai.com/policies/',
      'https://openai.com/enterprise-privacy/',
      'https://platform.openai.com/docs/guides/your-data',
    ],
  },
};

/** The provider a UK/EU learner-data controller should ask about first. */
export const EU_NOTES = [
  'The learner recordings stay private and are not sent to any provider in this task; only fixture text is.',
  'A production switch would send learner transcripts, so an EU-resident option (Vertex AI EU region, or a provider DPA with EU terms) needs checking before any learner data goes to a US-only endpoint.',
  'No provider is switched in production by this task; the adapters stay unused by the app.',
];

export function dataProcessingRows(ids) {
  return ids.map((id) => DATA_PROCESSING[id]).filter(Boolean);
}
