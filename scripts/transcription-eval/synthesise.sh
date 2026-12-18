#!/usr/bin/env bash
# Task 42 · item 2: synthetic readings of the eval scripts when the owner's
# recordings are not available. espeak-ng is free, offline and in Ubuntu's
# archive; it is a robotic voice, so the report labels the audio "synthetic".
set -euo pipefail
out="${1:?output dir}"
mkdir -p "$out"
node --input-type=module -e "
import { TRANSCRIPTION_SCRIPTS } from './tests/fixtures/audio/scripts.mjs';
import { writeFileSync } from 'node:fs';
for (const s of TRANSCRIPTION_SCRIPTS) writeFileSync('$out/' + s.id + '.txt', s.text);
"
for txt in "$out"/*.txt; do
  id=$(basename "$txt" .txt)
  espeak-ng -v en-gb -s 140 -g 4 -f "$txt" -w "$out/$id.wav"
  rm "$txt"
done
ls -l "$out"
