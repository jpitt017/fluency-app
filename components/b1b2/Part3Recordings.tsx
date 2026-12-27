import SpeakingRecording from './SpeakingRecording';
import type { Part3Recording } from '@/lib/b1b2/teacher-part3.mjs';

/** The teacher's players for one Part 3 turn, or for every turn of a discussion. */
export default function Part3Recordings({ recordings }: { recordings: Part3Recording[] }) {
  if (recordings.length === 0) return null;
  return (
    <ul className="space-y-2" aria-label="Part 3 recordings">
      {recordings.map((recording) => (
        <li key={recording.id} className="space-y-1">
          <p className="text-xs font-semibold text-stone-700">{recording.label}</p>
          <SpeakingRecording
            recordingUrl={recording.href}
            deleted={recording.deleted}
            label={recording.label}
            dataTestId={`part3-recording-${recording.id}`}
          />
        </li>
      ))}
    </ul>
  );
}
