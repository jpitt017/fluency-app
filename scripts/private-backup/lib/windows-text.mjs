import { Transform } from 'node:stream';
import { BackupProblem } from './common.mjs';

/**
 * On Windows, pg_dump adds one CR before every LF that it writes. This takes
 * exactly that CR away, so the saved text is the same as on Linux. A CR that is
 * part of the data stays: CR CR LF becomes CR LF.
 *
 * The first line comes from pg_dump itself and never has its own CR, so it shows
 * whether this pg_dump adds them. All other lines must then do the same.
 */
export function withoutAddedCr() {
  let held = false; // a CR at the end of a chunk: the LF may be in the next one
  let adds = null;
  return new Transform({
    transform(data, _encoding, done) {
      let text = held ? Buffer.concat([Buffer.from('\r'), data]) : data;
      held = text.at(-1) === 13;
      if (held) text = text.subarray(0, -1);
      const parts = [];
      let from = 0;
      for (let end = text.indexOf(10); end !== -1; end = text.indexOf(10, end + 1)) {
        const cr = end > 0 && text[end - 1] === 13;
        adds ??= cr;
        if (!adds) break;
        if (!cr) { done(new BackupProblem('pg_dump wrote mixed line endings, so the tool stopped.')); return; }
        parts.push(text.subarray(from, end - 1));
        from = end; // the LF starts the next part
      }
      parts.push(text.subarray(from));
      done(null, Buffer.concat(parts));
    },
    flush(done) { done(null, held ? Buffer.from('\r') : null); },
  });
}
