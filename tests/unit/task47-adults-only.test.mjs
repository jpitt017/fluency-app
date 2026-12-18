/**
 * Task 47 · item 8: Fluency Studio is for adults (18+). Self-declaration at
 * sign-up and a one-time, non-blocking confirmation for older accounts, both
 * kept in Supabase Auth user metadata (no database column).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  ADULT_CHECKBOX_LABEL,
  ADULT_CONFIRMATION_FIELD,
  adultConfirmationMetadata,
  isAdultConfirmed,
} from '../../lib/auth/adult-confirmation.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('the confirmation metadata is a dated self-declaration', () => {
  const metadata = adultConfirmationMetadata(new Date('2026-12-18T10:00:00Z'));
  assert.deepEqual(metadata, { adult_confirmed_at: '2026-12-18T10:00:00.000Z', adult_confirmation_version: 1 });
  assert.equal(ADULT_CONFIRMATION_FIELD, 'adult_confirmed_at');
  assert.equal(isAdultConfirmed(metadata), true);
  assert.equal(isAdultConfirmed({}), false);
  assert.equal(isAdultConfirmed(null), false);
  assert.equal(isAdultConfirmed({ adult_confirmed_at: true }), false);
  assert.equal(isAdultConfirmed({ adult_confirmed_at: 'not a date' }), false);
  assert.match(ADULT_CHECKBOX_LABEL, /18 or over/);
});

test('sign-up needs the 18+ box and saves it with the account', () => {
  const login = read('src/app/login/page.tsx');
  assert.match(login, /id="adult-confirmation"[\s\S]{0,200}type="checkbox"[\s\S]{0,40}required/);
  assert.match(login, /if \(!isAdult\) \{\s*setError\(ADULT_REQUIRED_MESSAGE\);\s*return;/);
  // The guard runs before the sign-up request is sent.
  assert.ok(login.indexOf('if (!isAdult)') < login.indexOf('supabase.auth.signUp('));
  assert.match(login, /data: adultConfirmationMetadata\(\)/);
});

test('existing accounts get a one-time banner, never a block', () => {
  const layout = read('src/app/layout.tsx');
  assert.match(layout, /summary\.signedIn && summary\.adultConfirmed === false && <AdultConfirmationBanner \/>/);
  // The children always render: the banner sits beside them, not around them.
  assert.match(layout, /<div className="min-h-\[calc\(100vh-118px\)\]">\{children\}<\/div>/);
  const banner = read('components/b1b2/AdultConfirmationBanner.tsx');
  assert.match(banner, /supabase\.auth\.updateUser\(\{ data: adultConfirmationMetadata\(\) \}\)/);
  const data = read('lib/b1b2/data.ts');
  assert.match(data, /adultConfirmed: isAdultConfirmed\(user\.user_metadata\)/);
});

test('public text says "for adults (18+)"', () => {
  assert.match(read('src/app/page.tsx'), /For adults \(18\+\)/);
  assert.match(read('src/app/layout.tsx'), /for adults \(18\+\)/);
  assert.match(read('src/app/terms/page.tsx'), /for adults \(18\+\)/);
  assert.match(read('src/app/privacy/page.tsx'), /for adults \(18\+\)/);
});

test('no migration: the 18+ flag needs no database column', () => {
  for (const file of ['lib/auth/adult-confirmation.mjs', 'components/b1b2/AdultConfirmationBanner.tsx']) {
    assert.doesNotMatch(read(file), /\.from\(['"]profiles['"]\)|\.rpc\(/, file);
  }
});
