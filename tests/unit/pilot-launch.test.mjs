import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { UPDATE_PASSWORD_PATH } from '../../lib/auth/email-links.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('1: the Terms say the pilot is free, and every other section stays', () => {
  const terms = read('src/app/terms/page.tsx');
  assert.match(terms, /Fluency Studio is free during the pilot\. There is no payment\./);
  assert.doesNotMatch(terms, /Stripe|subscription|membership|billing|billed/i);
  for (const heading of ['1. Agreement to Terms', '2. Free Pilot', '3. AI-Generated Content &amp; Limitations', '4. User Conduct']) {
    assert.ok(terms.includes(heading), heading);
  }
  assert.match(terms, /<strong>Adults only:<\/strong>/);
});

const privacy = read('src/app/privacy/page.tsx');

test('2: Privacy says how the 18+ confirmation really works in the pilot', () => {
  assert.match(privacy, /we make your account for you\. Before you get pilot access, your teacher confirms that you are 18 or over\./);
  assert.match(privacy, /a message asks you to confirm that you are 18 or over, and we save the date/);
  assert.doesNotMatch(privacy, /When you sign up, you confirm/);
  // What the page promises is what the code does: the age check is saved before access is given.
  const route = read('src/app/api/teacher/pilot/route.ts');
  assert.ok(route.indexOf('teacherAdultConfirmationMetadata(user.id)') < route.indexOf("rpc('teacher_set_pilot'"));
  assert.match(read('lib/auth/adult-confirmation.mjs'), /adult_confirmed_by: teacherId/);
});

test('2: Privacy repeats only what Groq says about Zero Data Retention', () => {
  assert.match(privacy, /&ldquo;Zero Data Retention&rdquo; setting has been on for our account since 24 December 2026/);
  assert.match(privacy, /Groq says that, with this setting on, it does not keep the text or audio we send/);
  assert.match(privacy, /Groq still keeps information about how much we use its service/);
  assert.match(privacy, /it may have to keep data if the law says so/);
  assert.doesNotMatch(privacy, /Groq (?:never|will never)/);
});

test('2: Privacy says Stripe is not used, in sections 2, 3 and 5', () => {
  const section = (from, to) => privacy.slice(privacy.indexOf(from), to ? privacy.indexOf(to) : undefined);
  assert.match(section('2. How We Use', '3. Sub-Processors'), /we do not use Stripe during the pilot/);
  assert.match(section('3. Sub-Processors', 'Speech recordings and'), /<strong>Stripe:<\/strong> Not used during the pilot/);
  assert.match(section('5. Your EU'), /Stripe is not used during the pilot/);
  assert.equal(privacy.match(/Stripe/g).length, 3, 'every mention is one of these');
  assert.doesNotMatch(privacy, /billing|active Stripe/i);
});

test('2: Privacy has the right to complain and the private backups, with no invented period or legal reason', () => {
  assert.match(privacy, /complain to a data protection authority\. In Spain, this is the Agencia Española de Protección de Datos \(AEPD\)/);
  assert.match(privacy, /href="https:\/\/www\.aepd\.es"/);
  const backups = privacy.slice(privacy.indexOf('<strong>Private backups:</strong>')).split('</li>')[0];
  assert.match(backups, /may also keep private backups of the app&apos;s data for safety/);
  assert.doesNotMatch(backups, /\d|days|weeks|months|year/);
  assert.doesNotMatch(privacy, /legal basis|legitimate interest|lawful basis/i);
});

test('3: a signed-in learner has a "Change my password" link that opens the form', () => {
  assert.match(
    read('components/b1b2/AppHeader.tsx'),
    /\{summary\.signedIn && \(\s*<Link href=\{UPDATE_PASSWORD_PATH\}[^>]*>\s*Change my password\s*<\/Link>/,
  );
  assert.equal(UPDATE_PASSWORD_PATH, '/login?mode=update-password');
  // The login page sends signed-in people away, except to this form.
  assert.match(read('src/app/login/page.tsx'), /viewer\.signedIn && params\.mode !== 'update-password'/);
  assert.match(read('src/app/login/LoginForm.tsx'), /supabase\.auth\.updateUser\(\{ password \}\)/);
});
