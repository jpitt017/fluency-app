/**
 * Invented speech for the background sound tests: words with short gaps, over a
 * steady background sound, with complete silence between the sentences. No
 * recording is kept in the repo.
 */
const RATE = 48_000;

/** The same numbers on every run. */
function noise(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 31 - 1;
  };
}

/** @param {{ backgroundDb: number, sentences: number, pause?: number }[]} parts */
export function track(parts) {
  const next = noise(7);
  const samples = [];
  for (const { backgroundDb, sentences, pause = 0.5 } of parts) {
    // Even noise from -1 to 1 has a level of -4.8 dB.
    const background = 32_768 * 10 ** ((backgroundDb + 4.8) / 20);
    for (let sentence = 0; sentence < sentences; sentence += 1) {
      for (let word = 0; word < 4; word += 1) {
        for (let i = 0; i < 0.3 * RATE; i += 1) {
          const shape = Math.sin((Math.PI * i) / (0.3 * RATE));
          samples.push(shape * 8_000 * Math.sin((2 * Math.PI * 220 * i) / RATE) + background * next());
        }
        for (let i = 0; i < 0.1 * RATE; i += 1) samples.push(background * next());
      }
      for (let i = 0; i < pause * RATE; i += 1) samples.push(0);
    }
  }
  return Int16Array.from(samples, Math.round);
}
