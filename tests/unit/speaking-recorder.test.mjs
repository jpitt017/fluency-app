import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as deletionEpoch from '../../lib/b1b2/deletion-epoch.mjs';
import * as deletedElsewhere from '../../lib/b1b2/data-deleted-elsewhere.mjs';
import * as speakingPlan from '../../lib/b1b2/speaking-plan.mjs';
import * as speakingRoute from '../../lib/curriculum/speaking-route.mjs';
import * as speakingQuality from '../../lib/b1b2/speaking-quality.mjs';
import * as speakingCorrections from '../../lib/b1b2/speaking-corrections.mjs';
import * as spokenDisplay from '../../lib/b1b2/spoken-display.mjs';
import * as keptRecording from '../../lib/b1b2/kept-recording.mjs';

// Exercise the real component handlers with lightweight hooks and media fakes.
// Permission promises can resolve after a user leaves; no browser or remote
// service is needed to test that privacy-sensitive lifecycle.
function fixture(kind, { constructorFails = false, answers = [] } = {}) {
  let resolvePermission;
  const permission = new Promise((resolve) => { resolvePermission = resolve; });
  let requests = 0;
  let stoppedTracks = 0;
  let submitted = 0;
  let audioContexts = 0;
  let warning = false;
  let deleteData = () => {};
  const revoked = [];
  const recorders = [];
  const stream = { getTracks: () => [{ stop() { stoppedTracks++; } }] };
  class Recorder {
    static isTypeSupported() { return true; }
    constructor() {
      if (constructorFails) throw new Error('recorder unavailable');
      this.state = 'inactive'; this.mimeType = 'audio/webm'; recorders.push(this);
    }
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['audio'], { type: 'audio/webm' }) });
      this.onstop?.();
    }
  }
  class Audio {
    constructor() { audioContexts++; this.state = 'running'; }
    createAnalyser() { return { fftSize: 0, frequencyBinCount: 0 }; }
    createMediaStreamSource() { return { connect() {} }; }
    close() { this.state = 'closed'; return Promise.resolve(); }
  }
  const bodies = [];
  const slots = [];
  let index = 0;
  let pendingEffects = [];
  const react = {
    useState(initial) {
      const i = index++;
      if (!slots[i]) slots[i] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[i].value, (value) => { slots[i].value = typeof value === 'function' ? value(slots[i].value) : value; }];
    },
    useRef(initial) {
      const i = index++;
      if (!slots[i]) slots[i] = { current: initial };
      return slots[i];
    },
    useEffect(effect, deps) {
      const i = index++;
      const previous = slots[i];
      const changed = !previous || !deps || deps.some((dep, n) => !Object.is(dep, previous.deps?.[n]));
      if (changed) pendingEffects.push(() => {
        previous?.cleanup?.();
        slots[i] = { effect: true, deps, cleanup: effect() };
      });
    },
    useContext() { return {}; },
  };
  const jsx = (type, props) => ({ type, props: props ?? {} });
  const modules = {
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: Symbol('Fragment') },
    '@/lib/b1b2/speech': { speakPhrase() {}, playImprovedAnswerTts: async () => {}, AUDIO_COMING_SOON_TEXT: 'Audio coming soon.' },
    '@/lib/b1b2/use-british-voice': { useBritishVoice: () => true },
    '@/lib/b1b2/speaking-feedback.mjs': { structureUsed: () => false, cueChecklistFromEvidence: () => [], visibleSoundTips: () => [] },
    '@/lib/b1b2/feedback-display.mjs': { scoreWord: () => 'good' },
    '@/lib/b1b2/deletion-epoch.mjs': deletionEpoch,
    '@/lib/b1b2/data-deleted-elsewhere.mjs': deletedElsewhere,
    '@/lib/curriculum/week-tasks.mjs': { SECONDARY_ACTION_BUTTON_CLASS: 'secondary-action' },
    // Task 20: the plan card is a rendering-only sibling of the recorder.
    '@/lib/b1b2/speaking-plan.mjs': speakingPlan,
    '@/lib/curriculum/speaking-route.mjs': speakingRoute,
    '@/lib/curriculum/learner-messages.mjs': { speakForMinutesLabel: (seconds) => { const m = Math.max(1, Math.round(Number(seconds) / 60)); return `Speak for about ${m} ${m === 1 ? 'minute' : 'minutes'}.`; }, SHOW_SOUND_SYMBOLS_LABEL: 'Show sound symbols' },
    // Task 37 · L3: SpeakingFeedbackDetails hides IPA behind SoundTip
    // from FeedbackBits; RecordButton never renders it, so a stub is enough.
    './useRecordingSignal': { useAnnounceRecording() {} },
    './useLocalRecordingUrl': { useLocalRecordingUrl: () => ({ url: null, keep() {} }) },
    './useLeaveWarning': { useLeaveWarning(active) { warning = active; } },
    '@/lib/b1b2/kept-recording.mjs': keptRecording,
    '@/lib/b1b2/learning-data-deleted.mjs': { onLearningDataDeleted(callback) { deleteData = callback; return () => {}; } },
    '@/components/b1b2/KeptRecordingPanel': { __esModule: true, default: 'KeptRecordingPanel' },
    '@/components/b1b2/useRecordingSignal': { useAnnounceRecording() {} },
    './FeedbackBits': { SoundTip: () => null },
    './TalkTimer': { __esModule: true, default: () => null },
    '@/components/b1b2/TalkTimer': { __esModule: true, default: () => null },
    '@/lib/b1b2/sound-symbol-text.mjs': { respelledSoundText: (text) => text },
    '@/lib/curriculum/pronunciation-focus.mjs': { keyPhrasesForWeek: () => [] },
    '@/lib/b1b2/speaking-corrections.mjs': speakingCorrections,
    '@/lib/b1b2/spoken-display.mjs': spokenDisplay,
    '@/components/b1b2/SpeakingFeedbackDetails': { __esModule: true, default() {} },
    '@/components/b1b2/SpeakingPlanCard': { __esModule: true, default() {} },
    '@/components/b1b2/ImprovedAnswerCard': { __esModule: true, default() {} },
    './BritishAudioButton': { __esModule: true, default() {} },
    '@/components/b1b2/MoreFeedbackSection': { __esModule: true, default: ({ children }) => ({ type: 'MoreFeedbackSection', props: { children } }) },
    '@/lib/b1b2/speaking-quality.mjs': speakingQuality,
    './ImprovedAnswerCard': { __esModule: true, default() {} },
    '@/components/labs/LessonLabContext': { LessonLabContext: {} },
  };
  react.useCallback = (callback, deps) => {
    const i = index++;
    const previous = slots[i];
    if (!previous || !deps || deps.some((dep, n) => !Object.is(dep, previous.deps[n]))) slots[i] = { callback, deps: deps ?? [] };
    return slots[i].callback;
  };
  class FakeUrl extends URL {
    static createObjectURL() { return `blob:${++urls}`; }
    static revokeObjectURL(url) { revoked.push(url); }
  }
  let urls = 0;
  // The real hook that keeps an unsaved recording, on the same fake React.
  const compile = (path) => ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText;
  const keptHook = {};
  runInNewContext(compile('components/b1b2/useKeptRecording.ts'), {
    exports: keptHook, require: (name) => modules[name], URL: FakeUrl, crypto: globalThis.crypto,
  });
  modules['@/components/b1b2/useKeptRecording'] = keptHook;
  const file = kind === 'weekly' ? 'components/b1b2/SpeakingFeedbackDetails.tsx' : 'components/labs/SpeakingLab.tsx';
  const compiled = compile(file);
  const exports = {};
  runInNewContext(compiled, {
    exports, require(name) { if (!(name in modules)) throw new Error(`Unexpected import ${name}`); return modules[name]; },
    navigator: { mediaDevices: { getUserMedia() { requests++; return permission; } } },
    MediaRecorder: Recorder, AudioContext: Audio, Blob, FormData, URL: FakeUrl, console: { ...console, error() {} },
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    fetch: async (_url, init) => {
      submitted++; bodies.push(init.body);
      const answer = answers.shift();
      if (answer === 'offline') throw new TypeError('Failed to fetch');
      if (answer) return { ok: false, status: answer.status, json: async () => answer.body };
      return { ok: true, json: async () => ({ transcript: 'Test.' }) };
    },
  });
  const component = kind === 'weekly' ? exports.RecordButton : exports.default;
  function render(props = {}) {
    index = 0;
    pendingEffects = [];
    const tree = component(kind === 'weekly' ? { label: 'Start recording', onRecorded: () => { submitted++; }, ...props } : props);
    for (const effect of pendingEffects) effect();
    return tree;
  }
  function unmount() { for (const slot of slots) if (slot?.effect) slot.cleanup?.(); }
  return { render, unmount, resolvePermission: () => resolvePermission(stream), recorders,
    requests: () => requests, stoppedTracks: () => stoppedTracks, warning: () => warning, deleteData: () => deleteData(), revoked, bodies,
    submitted: () => submitted, audioContexts: () => audioContexts };
}

function findButton(node, text) {
  if (!node || typeof node !== 'object') return null;
  if (node.type === 'button' && node.props.children === text) return node;
  const children = Array.isArray(node.props?.children) ? node.props.children : [node.props?.children];
  for (const child of children.flat(Infinity)) {
    const found = findButton(child, text);
    if (found) return found;
  }
  return null;
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

for (const kind of ['weekly', 'lab']) {
  test(`${kind}: pending permission cannot open two microphones`, async () => {
    const f = fixture(kind);
    const start = findButton(f.render(), 'Start recording');
    assert.ok(start);
    start.props.onClick(); start.props.onClick();
    assert.equal(f.requests(), 1);
    const pending = findButton(f.render(), 'Starting microphone…');
    assert.equal(pending?.props.disabled, true);
    f.resolvePermission(); await flush();
    assert.equal(f.recorders.length, 1);
    const stop = findButton(f.render(), 'Stop recording');
    assert.ok(stop);
    stop.props.onClick(); await flush();
    assert.ok(f.stoppedTracks() >= 1);
    assert.equal(f.submitted(), 1);
    f.unmount();
  });

  test(`${kind}: leaving before a permission grant stops the late stream`, async () => {
    const f = fixture(kind);
    findButton(f.render(), 'Start recording').props.onClick();
    f.unmount();
    f.resolvePermission(); await flush();
    assert.equal(f.stoppedTracks(), 1);
    assert.equal(f.recorders.length, 0);
    assert.equal(f.audioContexts(), 0);
    assert.equal(f.submitted(), 0);
  });

  test(`${kind}: leaving an active recording stops it without submitting`, async () => {
    const f = fixture(kind);
    findButton(f.render(), 'Start recording').props.onClick();
    f.resolvePermission(); await flush();
    assert.equal(f.recorders[0].state, 'recording');
    f.unmount(); await flush();
    assert.equal(f.recorders[0].state, 'inactive');
    assert.ok(f.stoppedTracks() >= 1);
    assert.equal(f.submitted(), 0);
  });

  test(`${kind}: a recorder setup failure releases an acquired stream`, async () => {
    const f = fixture(kind, { constructorFails: true });
    findButton(f.render(), 'Start recording').props.onClick();
    f.resolvePermission(); await flush();
    assert.ok(f.stoppedTracks() >= 1);
    assert.equal(f.submitted(), 0);
    assert.ok(findButton(f.render(), 'Start recording'));
    f.unmount();
  });
}

test('weekly: a changed callback is used when recording stops', async () => {
  const f = fixture('weekly');
  let oldCalls = 0; let newCalls = 0;
  const oldCallback = () => { oldCalls++; };
  const newCallback = () => { newCalls++; };
  findButton(f.render({ onRecorded: oldCallback }), 'Start recording').props.onClick();
  f.resolvePermission(); await flush();
  const stop = findButton(f.render({ onRecorded: newCallback }), 'Stop recording');
  stop.props.onClick();
  assert.equal(oldCalls, 0);
  assert.equal(newCalls, 1);
  f.unmount();
});

function findPanel(node) {
  if (!node || typeof node !== 'object') return null;
  if (node.type === 'KeptRecordingPanel') return node.props;
  for (const child of [node.props?.children].flat(Infinity)) {
    const found = findPanel(child);
    if (found) return found;
  }
  return null;
}

async function recordOnce(f) {
  findButton(f.render(), 'Start recording').props.onClick();
  f.resolvePermission(); await flush();
  findButton(f.render(), 'Stop recording').props.onClick(); await flush();
}

test('Practice: a recording that cannot be sent stays on the page, and the same recording is sent again', async () => {
  const f = fixture('lab', { answers: ['offline', { status: 503, body: { error: 'Please refresh the page.' } }] });
  await recordOnce(f);
  let panel = findPanel(f.render());
  assert.equal(panel.kept.message, keptRecording.KEPT_RECORDING_OFFLINE);
  f.render(); assert.equal(f.warning(), true, 'leaving now would lose it');

  panel.onRetry(); await flush();
  panel = findPanel(f.render());
  assert.equal(panel.kept.message, keptRecording.KEPT_RECORDING_FAILED, 'never tells the learner to refresh');

  panel.onRetry(); await flush();
  assert.equal(findPanel(f.render()), null);
  assert.equal(f.warning(), false);
  assert.equal(f.submitted(), 3);
  const sizes = f.bodies.map((body) => body.get('audio').size);
  assert.deepEqual(sizes, [sizes[0], sizes[0], sizes[0]]);
  f.unmount();
});

test('Practice: deleting the data drops the unsaved recording', async () => {
  const f = fixture('lab', { answers: ['offline'] });
  await recordOnce(f);
  const { kept } = findPanel(f.render());
  f.deleteData();
  assert.equal(findPanel(f.render()), null);
  assert.ok(f.revoked.includes(kept.url));
  assert.equal(f.warning(), false);
  f.unmount();
});
