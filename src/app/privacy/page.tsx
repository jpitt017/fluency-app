import DeleteDataButton from '@/components/b1b2/DeleteDataButton';
import { loadSubscriptionActive, getViewer } from '@/lib/b1b2/data';
import { CONTACT_EMAIL, CONTROLLER_NAME } from '@/lib/contact.mjs';
import { transcriptionProvider } from '@/lib/b1b2/learner-transcription.mjs';

export default async function PrivacyPage() {
  const { user } = await getViewer();
  const hasSubscription = user ? await loadSubscriptionActive(user.id) : false;
  // 7.21: say which service writes down speech as this deployment is set up,
  // so the page never calls Groq "the backup" while it is really the main one.
  const googleFirst = transcriptionProvider(process.env) === 'gemini';
  return (
    <main className="mx-auto max-w-3xl px-4 py-12 text-stone-800 sm:px-6">
      <div className="rounded-2xl border border-stone-200 bg-white p-8 shadow-xs">
        <h1 className="text-3xl font-bold text-stone-900">Privacy Policy &amp; Data Controls</h1>
        <p className="mt-2 mb-8 text-xs text-stone-500">Last updated: 24 December 2026</p>

        <section className="space-y-6 text-sm leading-relaxed text-stone-700">
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4">
            <h2 className="text-base font-semibold text-stone-900">In short</h2>
            <ul className="mt-1.5 list-disc space-y-1 pl-5">
              <li><strong>What we collect:</strong> your email address, your recordings, your writing, your answers and your progress.</li>
              <li>
                <strong>Who works on it:</strong>{' '}
                {googleFirst
                  ? 'Google turns your speech into text. Groq writes your feedback, and is the backup for turning speech into text.'
                  : 'Groq writes your feedback and turns your speech into text.'}{' '}
                Other companies keep the app running; they are in section 3.
              </li>
              <li>
                <strong>What your teacher sees:</strong> Your teacher can read your writing and transcripts, and listen to your recordings. They can also see your feedback and your progress. For your saved words and your extra minutes, they see numbers only.
              </li>
              <li>
                <strong>How long we keep it:</strong> we delete recordings from Practice and Part 3 discussions after 12 months. Other recordings from your weekly lessons stay until you delete your learning data. You can delete your learning data sooner. Private backups are in section 4.
                {googleFirst && ' Google may keep your audio and its text for up to 55 days to check for misuse.'}
              </li>
              <li><strong>How to delete it:</strong> use &ldquo;Delete my learning data &amp; recordings&rdquo; at the bottom of this page.</li>
              <li><strong>Questions:</strong> email {CONTROLLER_NAME} at <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-indigo-700 underline">{CONTACT_EMAIL}</a>.</li>
            </ul>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
            <h2 className="text-base font-semibold text-stone-900">Adults only (18+)</h2>
            <p className="mt-1.5">
              Fluency Studio is for adults (18+). You must be 18 or over to use the service. During the pilot, you do not sign up yourself: we make your account for you. Before you get pilot access, your teacher confirms that you are 18 or over. We save that confirmation, its date and which teacher made it with your login account. If your account has no confirmation yet, a message asks you to confirm that you are 18 or over, and we save the date when you do. If you are under 18, please stop using Fluency Studio and delete your data below.
            </p>
          </div>

          <div>
            <h2 className="text-base font-semibold text-stone-900">Who is responsible for your data</h2>
            <p className="mt-1.5">
              {CONTROLLER_NAME} is the data controller for Fluency Studio. This means {CONTROLLER_NAME} decides how your data is used and must keep it safe. For any privacy question or request, for example to see, correct or delete your data, email <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-indigo-700 underline">{CONTACT_EMAIL}</a>.
            </p>
          </div>

          <div>
            <h2 className="text-base font-semibold text-stone-900">1. Information We Collect</h2>
            <p className="mt-1.5">
              We collect information you provide directly when creating an account, such as your email address and authentication credentials via Supabase. When you use our speaking and writing studios, we process your voice audio and text submissions to store your progress and generate AI-driven feedback. You may also choose to save optional, unmarked reading and listening reflections to your account; these are not sent for AI feedback. We also save the words you put into Review and the sentences they come from, your extra listening and reading (the minutes, the type and your note), how long you spend in Review each day, and, if you take one, your vocabulary-size test results. Your teacher can read your writing and transcripts, and listen to your recordings. For your saved words and your extra listening and reading, your teacher sees numbers only: how many words and how many minutes. Only you can read the words you saved and the notes you wrote about your extra listening and reading. If you report a card, the report includes that card. Issue reports include your message and device details. You may choose to add a screenshot, recording or last saved answer.
            </p>
          </div>

          <div>
            <h2 className="text-base font-semibold text-stone-900">2. How We Use Your Information</h2>
            <ul className="mt-1.5 list-disc space-y-1 pl-5">
              <li>Provide and improve your lessons, reviews and assessments.</li>
              <li>Payments: there are none. The pilot is free, and we do not use Stripe during the pilot.</li>
              <li>Check service speed, usage limits and costs.</li>
            </ul>
          </div>

          <div>
            <h2 className="text-base font-semibold text-stone-900">3. Sub-Processors &amp; Third-Party Services</h2>
            <p className="mt-1.5 text-xs text-stone-600">
              Learner text, speech audio and authentication data are processed solely to deliver the service by:
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li><strong>Supabase:</strong> Database hosting, private storage buckets, and user authentication.</li>
              <li>
                <strong>Groq:</strong> Groq writes your feedback.{' '}
                {googleFirst
                  ? "If Google's speech-to-text doesn't work, Groq turns your speech into text instead (the backup). Groq also gets each recording to find when you say each word."
                  : 'At the moment, Groq also turns your speech into text.'}{' '}
                When you save a word that has no meaning in the course, Groq gets that word and its sentence from the course text, and writes the meaning. Groq&apos;s &ldquo;Zero Data Retention&rdquo; setting has been on for our account since 24 December 2026. Groq says that, with this setting on, it does not keep the text or audio we send, or its answers, to fix problems or check for misuse. Groq still keeps information about how much we use its service, without your words or your audio, and it may have to keep data if the law says so.
              </li>
              <li><strong>Google (Gemini API):</strong> {googleFirst ? 'Turns your speech recordings into text.' : 'Turns your speech recordings into text when we use it. At the moment, we do not send your recordings to Google.'} Google processes the audio and the text it returns on servers around the world, including outside the UK and the EU, under Google&apos;s Data Processing Addendum and the Standard Contractual Clauses. Google may keep them for up to 55 days to check for misuse, and does not use them to train or improve its models. Every request we send to Google is marked not to be stored, so your audio and transcripts are never kept in our own Google request logs. Our deletion (below) covers our own copies only; Google deletes its copies at the end of that period.</li>
              <li><strong>ElevenLabs:</strong> Made the course audio (AI voices). It gets no learner data for this. If the audio for &ldquo;Your answer, improved&rdquo; is turned on, we send the improved answer to ElevenLabs to make that audio.</li>
              <li><strong>Stripe:</strong> Not used during the pilot, because there is no payment.</li>
              <li><strong>Resend:</strong> Sends us an email when someone sends a report. The email has only the type of report, the page it is about and a link to our private list of reports. It does not have your message, your writing, your transcripts or your email address.</li>
              <li><strong>Vercel:</strong> Hosts the app and runs scheduled data deletion.</li>
              <li><strong>AWS (S3 / CloudFront):</strong> Optional static course audio CDN delivery when configured.</li>
            </ul>
          </div>

          <div>
            <h2 className="text-base font-semibold text-stone-900">Speech recordings and international transfers</h2>
            <p className="mt-1.5">
              {googleFirst ? 'When you record your speaking, the audio is sent only to Google and Groq (see section 3), to turn it into text for your feedback.' : 'When you record your speaking, the audio is sent only to Groq (see section 3), to turn it into text for your feedback.'} It is not sent anywhere else. These services may process it outside the UK and the EU; these transfers are covered by the providers&apos; data processing terms (for Google, its Data Processing Addendum with the Standard Contractual Clauses). Google may keep the audio and transcript for up to 55 days to check for misuse, not for training.
            </p>
          </div>

          <div>
            <h2 className="text-base font-semibold text-stone-900">4. Data storage and security</h2>
            <ul className="mt-1.5 list-disc space-y-1 pl-5">
              <li>
                <strong>Automated 12-month purge:</strong> Each day, we delete recordings from Practice and Part 3 discussions, saved writing drafts, AI request logs and usage events older than 12 months. Other recordings from your weekly lessons, and your finished writing, stay until you delete your learning data. Issue reports and their attachments stay until you delete your learning data.
              </li>
              <li>
                <strong>AI feedback cache:</strong> Cached feedback can reflect your submissions. It is deleted with your learning data and is scheduled for removal after 90 days without use.
              </li>
              <li>
                <strong>Security controls:</strong> All traffic uses HTTPS/TLS in transit, private storage buckets, and Postgres Row-Level Security (RLS) at rest.
              </li>
              <li>
                <strong>Private backups:</strong> {CONTROLLER_NAME} may also keep private backups of the app&apos;s data for safety. If you delete your learning data, a backup made before that may still have a copy of it.
              </li>
            </ul>
          </div>

          <div className="rounded-xl border border-stone-200 bg-stone-50 p-5">
            <h2 className="text-base font-semibold text-stone-900">5. Your EU / GDPR Rights &amp; Data Deletion</h2>
            <p className="mt-1.5 text-xs leading-5 text-stone-600">
              Confirming <strong>Delete my learning data &amp; recordings</strong> below starts erasing your lesson progress, vocabulary and mistake review cards, learner error logs, writing drafts, saved reading and listening reflections, saved words, extra listening and reading minutes and notes, Review time, test results, speaking transcripts, issue reports, their attachments, AI request logs, and voice recordings in Supabase Storage. If deletion is interrupted, some files may already be gone. Please retry on this device until you see the confirmation; saving new work is paused while deletion is pending. We retain a small deletion security marker with your login account to prevent late uploads from restoring deleted files; it is removed when the account closes. Private backups are not changed (see section 4). Your login email stays, so you can still sign in. Stripe is not used during the pilot, so there is no payment to cancel. To close your login account, email <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-indigo-700 underline">{CONTACT_EMAIL}</a>.
            </p>
            <p className="mt-3 text-xs leading-5 text-stone-600">
              <strong>Your right to complain:</strong> If you think we have not used your data correctly, you can complain to a data protection authority. In Spain, this is the Agencia Española de Protección de Datos (AEPD): <a href="https://www.aepd.es" className="font-semibold text-indigo-700 underline">www.aepd.es</a>. You can also email us first, but you do not have to.
            </p>
            <div className="mt-4">
              <DeleteDataButton userId={user?.id ?? null} hasSubscription={hasSubscription} />
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
