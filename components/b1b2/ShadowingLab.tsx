'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckSquare, Headphones, Mic, Play, RotateCcw, Square, Volume2 } from 'lucide-react';
import { useSelfRecording } from './useSelfRecording';
import { PLAYBACK_RATES } from './AudioTransportControls';
import { resolveAudioUrl } from '@/lib/b1b2/audio';
import { AI_VOICE_LABEL } from '@/lib/curriculum/listening-audio';
import { AUDIO_COMING_SOON_TEXT, playRecordedAudio, stopActiveAudio } from '@/lib/b1b2/speech';

export interface ShadowingTarget {
  label: string;
  text: string;
  audioUrl?: string | null;
  note?: string;
}

const checklistFor = (linking: string) => [
  { id: 'stress', label: 'I said the important words more strongly.' },
  { id: 'linking', label: `I joined words together, like ${linking}.` },
  { id: 'intonation', label: "My voice went up and down like the speaker's." },
  { id: 'pace', label: 'I spoke smoothly, without long stops.' },
];

export default function ShadowingLab({
  targets,
  title = 'Pronunciation practice',
  pronunciationFocus,
  linking,
}: {
  targets: ShadowingTarget[];
  title?: string;
  pronunciationFocus?: string;
  /** Two linked words from the week's sentence, e.g. "used_to" (7.18). */
  linking: string;
}) {
  const checklist = checklistFor(linking);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [rate, setRate] = useState<(typeof PLAYBACK_RATES)[number]>(1);
  const [playingModel, setPlayingModel] = useState(false);
  const [modelPlayCount, setModelPlayCount] = useState(0);
  const [selfReplayCount, setSelfReplayCount] = useState(0);
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});
  const [modelAudioFailed, setModelAudioFailed] = useState(false);
  const [recordedAudioFailed, setRecordedAudioFailed] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const safeTargets =
    targets.length > 0
      ? targets
      : [
          {
            label: 'Model B1 → B2 sentence',
            text: 'Having lived abroad for two years, I realised how much my perspective had changed.',
            note: 'Focus on linking "lived abroad" and stress on "realised" and "perspective".',
          },
        ];
  const active = safeTargets[Math.min(selectedIdx, safeTargets.length - 1)];
  const resolvedAudioUrl = resolveAudioUrl(active.audioUrl);
  // Recorded clip only. When it is missing the learner reads the sentence and
  // sees "Audio coming soon." — never a device voice standing in for it.
  const audioUnavailable = !resolvedAudioUrl || modelAudioFailed;

  useEffect(() => {
    return () => {
      stopActiveAudio();
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
      void audioCtxRef.current?.close();
    };
  }, []);

  function drawBars(values: number[], color: string) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    const barCount = values.length || 1;
    const barWidth = Math.max(2, Math.floor(width / barCount) - 2);
    const step = width / barCount;

    ctx.fillStyle = color;
    values.forEach((amp, idx) => {
      const h = Math.max(4, amp * (height - 8));
      const x = idx * step + 1;
      const y = (height - h) / 2;
      ctx.fillRect(x, y, barWidth, h);
    });
  }

  async function renderRecordedWaveform(blob: Blob) {
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
      const data = buffer.getChannelData(0);
      const bars = 48;
      const blockSize = Math.max(1, Math.floor(data.length / bars));
      const amps: number[] = [];
      for (let i = 0; i < bars; i++) {
        let sum = 0;
        const start = i * blockSize;
        for (let j = 0; j < blockSize; j++) {
          sum += Math.abs(data[start + j] || 0);
        }
        amps.push(Math.min(1, (sum / blockSize) * 3.2));
      }
      drawBars(amps, '#be123c');
      await ctx.close();
    } catch {
      /* Ignore waveform decode errors in unsupported environments */
    }
  }

  async function playModel() {
    setPlayingModel(true);
    setModelPlayCount((n) => n + 1);
    try {
      if (audioUnavailable) return;
      const played = await playRecordedAudio(resolvedAudioUrl, rate);
      if (played === 'unavailable') setModelAudioFailed(true);
    } finally {
      window.setTimeout(() => setPlayingModel(false), 1200);
    }
  }

  /** Live microphone waveform while the learner is recording. */
  function previewStream(stream: MediaStream) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const audioCtx = new Ctx();
    audioCtxRef.current = audioCtx;
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 64;
    audioCtx.createMediaStreamSource(stream).connect(analyser);
    const freq = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      analyser.getByteFrequencyData(freq);
      drawBars(Array.from(freq.slice(0, 32)).map((v) => v / 255), '#4338ca');
      animFrameRef.current = requestAnimationFrame(tick);
    };
    animFrameRef.current = requestAnimationFrame(tick);
  }

  const { recording, seconds, url: recordedUrl, error, start: startShadowing, stop: stopShadowing, clear: clearRecording } = useSelfRecording({
    onStream: previewStream,
    onStopped: (blob) => {
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
      setRecordedAudioFailed(false);
      void renderRecordedWaveform(blob);
    },
  });

  function toggleChecklist(id: string) {
    setCheckedItems((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  const completedChecks = checklist.filter((c) => checkedItems[c.id]).length;

  return (
    <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
            <Headphones className="h-4 w-4" />
          </span>
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-900">{title}</h4>
            <p className="text-[11px] text-stone-500">
              Listen, then say it at the same time. Record yourself and compare. The speaker is an AI voice.
            </p>
            {pronunciationFocus && (
              <p className="mt-1 text-[11px] font-semibold text-emerald-800">
                This week&apos;s pronunciation focus: {pronunciationFocus}
              </p>
            )}
          </div>
        </div>

        <div className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5 text-[11px] font-semibold">
          {PLAYBACK_RATES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setRate(s)}
              className={`min-h-11 rounded-md px-3 ${rate === s ? 'bg-indigo-700 text-white' : 'text-stone-600'}`}
            >
              {s === 1 ? '1× Normal' : '0.8× Slow'}
            </button>
          ))}
        </div>
      </div>

      {safeTargets.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {safeTargets.map((item, idx) => (
            <button
              key={item.label + idx}
              type="button"
              onClick={() => {
                setSelectedIdx(idx);
                clearRecording();
                setModelAudioFailed(false);
                setRecordedAudioFailed(false);
              }}
              className={`min-h-11 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                idx === selectedIdx
                  ? 'bg-stone-900 text-white'
                  : 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      <div className="mt-3 rounded-xl border border-stone-200 bg-white p-3.5">
        <p className="text-sm font-medium leading-6 text-stone-900">&ldquo;{active.text}&rdquo;</p>
        {active.note && <p className="mt-1 text-xs text-stone-500">{active.note}</p>}

        <div className="mt-3 flex flex-wrap items-center gap-2.5">
          {audioUnavailable ? (
            // No dead button: the learner reads the sentence and the note.
            <p id="shadowing-audio-coming-soon" className="text-xs font-medium text-amber-900">
              {AUDIO_COMING_SOON_TEXT}
            </p>
          ) : (
            <button
              type="button"
              onClick={() => void playModel()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800"
            >
              {playingModel ? <Volume2 className="h-3.5 w-3.5" /> : <Play className="h-3 w-3 fill-current" />}
              <span>Listen to the sentence</span>
            </button>
          )}

          {!recording ? (
            <button
              type="button"
              onClick={startShadowing}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50"
            >
              <Mic className="h-3.5 w-3.5 text-rose-700" />
              <span>{recordedUrl ? 'Record again' : 'Record yourself'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopShadowing}
              className="inline-flex min-h-11 animate-pulse items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Stop ({seconds}s)</span>
            </button>
          )}

          {recordedUrl && (
            <button
              type="button"
              onClick={() => clearRecording()}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg px-3 py-1 text-xs font-medium text-stone-500 hover:text-stone-800"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Clear</span>
            </button>
          )}

          <span className="ml-auto text-[11px] font-medium text-stone-500">
            Speaker plays: {modelPlayCount} · Your plays: {selfReplayCount}
          </span>
        </div>

        {(recording || recordedUrl) && (
          <div className="mt-3 rounded-lg border border-stone-200 bg-stone-50 p-2">
            <canvas ref={canvasRef} width={480} height={44} className="h-11 w-full" />
          </div>
        )}

        {(audioUnavailable || recordedUrl) && (
          <div className="mt-3 grid gap-3 border-t border-stone-100 pt-3 sm:grid-cols-2">
            <div className="rounded-lg bg-stone-50 p-2.5">
              <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-indigo-800">
                1. The speaker ({AI_VOICE_LABEL})
              </p>
              {audioUnavailable ? (
                <p className="text-xs font-medium text-amber-900">{AUDIO_COMING_SOON_TEXT}</p>
              ) : (
                <audio
                  controls
                  src={resolvedAudioUrl ?? undefined}
                  onPlay={() => setModelPlayCount((n) => n + 1)}
                  onError={() => setModelAudioFailed(true)}
                  className="h-8 w-full"
                />
              )}
            </div>
            <div className="rounded-lg bg-stone-50 p-2.5">
              <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-rose-800">
                2. Your recording
              </p>
              {recordedUrl && !recordedAudioFailed ? (
                <audio
                  controls
                  src={recordedUrl}
                  onPlay={() => setSelfReplayCount((n) => n + 1)}
                  onError={() => setRecordedAudioFailed(true)}
                  className="h-8 w-full"
                />
              ) : recordedUrl ? (
                audioUnavailable ? (
                  <p className="text-xs font-medium text-amber-900">{AUDIO_COMING_SOON_TEXT}</p>
                ) : (
                  <audio controls src={resolvedAudioUrl ?? undefined} className="h-8 w-full" />
                )
              ) : (
                <p className="text-xs text-stone-500">Record yourself, then listen to both.</p>
              )}
            </div>
          </div>
        )}

        <div className="mt-3 border-t border-stone-100 pt-3">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-stone-600">
            <span className="inline-flex items-center gap-1">
              <CheckSquare className="h-3.5 w-3.5 text-indigo-700" />
              <span>Check your pronunciation</span>
            </span>
            <span>
              {completedChecks}/{checklist.length} checked
            </span>
          </div>
          <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
            {checklist.map((item) => (
              <label
                key={item.id}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-stone-50 px-2.5 py-1.5 text-xs text-stone-700 hover:bg-stone-100"
              >
                <input
                  type="checkbox"
                  checked={Boolean(checkedItems[item.id])}
                  onChange={() => toggleChecklist(item.id)}
                  className="shrink-0 accent-indigo-700"
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
        </div>
      </div>

      {error && <p className="mt-2 text-xs text-rose-700">{error}</p>}
    </div>
  );
}
