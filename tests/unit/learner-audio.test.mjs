import { enableServerAudioFixture } from '../e2e/helpers/server-audio-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as deletionEpoch from '../../lib/b1b2/deletion-epoch.mjs';
import * as deletedElsewhere from '../../lib/b1b2/data-deleted-elsewhere.mjs';

const nodeRequire = createRequire(import.meta.url);
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

function transpile(path, jsx = false) {
  return ts.transpileModule(read(path), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: jsx ? ts.JsxEmit.ReactJSX : undefined,
      esModuleInterop: true,
    },
  }).outputText;
}

/**
 * A fake browser whose only speech voices are the ones a test passes in, and
 * which records every `speechSynthesis.speak` call. Recorded files can be made
 * to fail by pointing `Audio` at a constructor that throws.
 */
function fakeBrowser({ voices = [], audioFails = false, audioWorks = false } = {}) {
  const spoken = [];
  class FakeUtterance {
    constructor(text) {
      this.text = text;
      this.lang = '';
      this.rate = 1;
      this.voice = null;
    }
  }
  class FakeAudio {
    constructor(src) {
      this.src = src;
      this.playbackRate = 1;
      if (audioFails) throw new Error('clip missing');
    }
    play() {
      return audioWorks ? Promise.resolve() : Promise.reject(new Error('clip missing'));
    }
    pause() {}
    get currentTime() {
      return 0;
    }
    set currentTime(_value) {}
  }
  const window = {
    speechSynthesis: {
      getVoices: () => voices.map((voice) => ({ ...voice })),
      addEventListener() {},
      removeEventListener() {},
      cancel() {},
      speak(utterance) {
        spoken.push(utterance);
      },
      pause() {},
      resume() {},
    },
    setTimeout(fn) {
      fn();
      return 0;
    },
  };
  window.window = window;
  return { window, spoken, FakeUtterance, FakeAudio };
}

function loadSpeech(options) {
  const env = fakeBrowser(options);
  const exports = {};
  runInNewContext(transpile('lib/b1b2/speech.ts'), {
    exports,
    module: { exports },
    require(name) {
      if (name === './deletion-epoch.mjs') return deletionEpoch;
      if (name === './data-deleted-elsewhere.mjs') return deletedElsewhere;
      throw new Error(`Unexpected import ${name}`);
    },
    window: env.window,
    document: { documentElement: { dataset: { britishAudioEnabled: options?.serverAudioEnabled ? 'true' : 'false' } } },
    SpeechSynthesisUtterance: env.FakeUtterance,
    Audio: env.FakeAudio,
    URL: { createObjectURL: () => 'blob:fake', revokeObjectURL() {} },
    fetch: options?.fetch ?? (() => Promise.reject(new Error('offline'))),
    console,
  });
  return { speech: exports, spoken: env.spoken };
}

const GB = { lang: 'en-GB', name: 'British English' };
const US = { lang: 'en-US', name: 'American English' };

test('a device with no British voice never speaks, even when an American voice exists', async () => {
  const { speech, spoken } = loadSpeech({ voices: [US] });
  assert.equal(await speech.speakPhrase('I have made new friends.'), 'no-british-voice');
  assert.equal(spoken.length, 0, 'no speechSynthesis.speak call without an en-GB voice');
  assert.equal(await speech.britishVoiceAvailable(), false);
});

test('even a British device voice is never used when server audio is unavailable', async () => {
  const { speech, spoken } = loadSpeech({ voices: [US, GB] });
  assert.equal(await speech.speakPhrase('I have made new friends.'), 'no-british-voice');
  assert.equal(spoken.length, 0);
  assert.equal(await speech.britishVoiceAvailable(), false);
});

test('a missing recorded clip reports unavailable and never triggers speech synthesis', async () => {
  const { speech, spoken } = loadSpeech({ voices: [GB], audioFails: true });
  assert.equal(await speech.playRecordedAudio(null), 'unavailable');
  assert.equal(await speech.playRecordedAudio('/course-audio/missing.mp3'), 'unavailable');
  assert.equal(spoken.length, 0);
});

test('tapping Slow while Listen is still loading is not reported as a broken clip', async () => {
  const { speech } = loadSpeech({ voices: [GB] });
  // The fake clip rejects when stopped, as a browser does for an unfinished play().
  const first = speech.playRecordedAudio('/course-audio/a.mp3');
  const second = speech.playRecordedAudio('/course-audio/a.mp3');
  assert.equal(await first, 'audio');
  assert.equal(await second, 'unavailable');
});

test('playAudioOrSpeak never uses a device voice, including British voices', async () => {
  const american = loadSpeech({ voices: [US] });
  assert.equal(await american.speech.playAudioOrSpeak(null, 'A chat reply.'), 'no-british-voice');
  assert.equal(american.spoken.length, 0);

  const british = loadSpeech({ voices: [GB] });
  assert.equal(await british.speech.playAudioOrSpeak(null, 'A chat reply.'), 'no-british-voice');
  assert.equal(british.spoken.length, 0);
});

test('the improved answer has no browser-voice path at all', async () => {
  const { speech, spoken } = loadSpeech({ voices: [GB] });
  assert.equal(
    await speech.playImprovedAnswerTts({ cacheKey: 'test:1', text: 'Since then, I have settled in.' }),
    'unavailable',
  );
  assert.equal(spoken.length, 0);
  assert.ok(!/web-speech/.test(read('lib/b1b2/speech.ts')));
});

test('the speaking model player shows "Audio coming soon." and never speaks', () => {
  const source = read('components/b1b2/SpeakingModelPlayer.tsx');
  assert.ok(!/speechSynthesis|SpeechSynthesisUtterance/.test(source), 'no browser voice in the player');

  const React = nodeRequire('react');
  const { renderToStaticMarkup } = nodeRequire('react-dom/server');
  const env = fakeBrowser({ voices: [GB] });
  env.window.speechSynthesis.speak = () => {
    throw new Error('the model player must not use speechSynthesis');
  };

  let compiled = transpile('components/b1b2/SpeakingModelPlayer.tsx', true);
  const exported = {};
  // `window` must exist for the module's client guard, and speech is stubbed so
  // any attempt to speak would fail loudly.
  runInNewContext(compiled, {
    exports: exported,
    module: { exports: exported },
    require(name) {
      if (name === 'react') return React;
      if (name === 'react/jsx-runtime') return nodeRequire('react/jsx-runtime');
      if (name === './AudioTransportControls')
        return { __esModule: true, default: () => null, formatClock: () => '0:00' };
      if (name === '@/lib/curriculum/listening-audio') return { AI_VOICE_LABEL: 'AI voice' };
      if (name === '@/lib/b1b2/speech') return { AUDIO_COMING_SOON_TEXT: 'Audio coming soon.' };
      throw new Error(`Unexpected import ${name}`);
    },
    window: env.window,
    setTimeout: env.window.setTimeout,
    console,
  });
  compiled = null;

  const markup = renderToStaticMarkup(React.createElement(exported.default, { audioUrl: null }));
  assert.match(markup, /Audio coming soon\./);
  assert.match(markup, /data-testid="audio-coming-soon"/);
  assert.doesNotMatch(markup, /<audio/);
  assert.equal(env.spoken.length, 0);
});

test('shadowing, listening and improvement cards carry no device-voice fallback', () => {
  const shadowing = read('components/b1b2/ShadowingLab.tsx');
  assert.match(shadowing, /Audio coming soon/);
  assert.ok(!/speakPhrase|speechSynthesis|playAudioOrSpeak/.test(shadowing));

  const listening = read('components/b1b2/ListeningSupport.tsx');
  assert.ok(!/speechSynthesis|SpeechSynthesisUtterance/.test(listening));

  const improved = read('components/b1b2/ImprovedAnswerCard.tsx');
  assert.match(improved, /AUDIO_COMING_SOON_TEXT/);
  assert.ok(!/web-speech/.test(improved));
  assert.ok(!/Computer voice/.test(improved));
});

test('every production source file forbids device speech synthesis', () => {
  function scan(directory) {
    for (const entry of readdirSync(new URL(`../../${directory}`, import.meta.url), { withFileTypes: true })) {
      const path = `${directory}/${entry.name}`;
      if (entry.isDirectory()) scan(path);
      else if (/\.(?:tsx?|mjs)$/.test(path)) assert.doesNotMatch(read(path), /speechSynthesis|SpeechSynthesisUtterance/, path);
    }
  }
  for (const directory of ['src', 'components', 'lib']) scan(directory);
});

test('short-phrase server files are played and cached, independently of device voices', async () => {
  const calls = [];
  const { speech, spoken } = loadSpeech({ voices: [US], audioWorks: true,
    fetch: async (url, init) => {
      calls.push({ url, init });
      return { status: 200, blob: async () => ({ size: 4 }) };
    },
  });
  assert.equal(await speech.speakPhrase('strict'), 'spoken');
  assert.equal(await speech.speakPhrase('strict'), 'spoken');
  assert.equal(calls.length, 1, 'Blob cache avoids repeated requests');
  assert.equal(calls[0].url, '/api/speaking/improved-tts');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(JSON.parse(calls[0].init.body).text, 'strict');
  assert.equal(spoken.length, 0, 'even a successful Listen never calls device synthesis');
  speech.clearImprovedAnswerTtsCache();
  assert.equal(await speech.speakPhrase('strict'), 'spoken');
  assert.equal(calls.length, 2, 'learning-data reset clears phrase cache too');
});

test('server-audio availability comes from the public HTML boolean with zero background requests', async () => {
  const calls = [];
  const { speech } = loadSpeech({ serverAudioEnabled: true, fetch: async (url) => { calls.push(url); throw new Error('No request permitted'); } });
  assert.deepEqual(await Promise.all([speech.britishVoiceAvailable(), speech.britishVoiceAvailable()]), [true, true]);
  assert.equal(calls.length, 0);
  assert.equal(await loadSpeech({ serverAudioEnabled: false }).speech.britishVoiceAvailable(), false);
  const layout = read('src/app/layout.tsx');
  assert.match(layout, /data-british-audio-enabled=\{britishAudioEnabled \? 'true' : 'false'\}/);
  assert.match(layout, /Boolean\(process\.env\.ELEVENLABS_API_KEY\)/);
});

test('the enabled-audio browser fixture updates HTML and both Flight serialisation forms', () => {
  const plain = JSON.stringify({ 'data-british-audio-enabled': 'false' });
  const flight = JSON.stringify(plain);
  assert.equal(enableServerAudioFixture('<html data-british-audio-enabled="false">'), '<html data-british-audio-enabled="true">');
  assert.equal(JSON.parse(enableServerAudioFixture(plain))['data-british-audio-enabled'], 'true');
  assert.equal(JSON.parse(JSON.parse(enableServerAudioFixture(flight)))['data-british-audio-enabled'], 'true');
});
