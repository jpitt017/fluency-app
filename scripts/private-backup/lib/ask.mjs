import { BackupProblem, guardSecret } from './common.mjs';

/**
 * Ask in the terminal. Raw mode is on while we wait, so a hidden answer is
 * never shown, not even as stars. An answer cannot come from a pipe or a file.
 */
export function terminalAsk({ input = process.stdin, output = process.stdout } = {}) {
  function question(text, hidden) {
    if (!input.isTTY) return Promise.reject(new BackupProblem('Please run this in a normal Command Prompt window. Answers cannot come from a file or another program.'));
    return new Promise((resolve, reject) => {
      let answer = '';
      output.write(text);
      input.setRawMode(true);
      input.setEncoding('utf8');
      const finish = (error) => {
        input.off('data', onData);
        input.setRawMode(false);
        input.pause();
        output.write('\n');
        if (error) reject(error); else resolve(answer);
      };
      const onData = (chunk) => {
        if (chunk.startsWith('\x1b') && !chunk.startsWith('\x1b[200~')) return; // arrow keys
        for (const char of chunk.replace(/\x1b\[20[01]~/g, '')) {
          if (char === '\x03') { finish(new BackupProblem('You stopped the tool.')); return; }
          // The rest of a pasted text is dropped: it must not answer the next question.
          if (char === '\r' || char === '\n') { if (char === '\n' && !answer) continue; finish(); return; }
          if (char === '\x7f' || char === '\b') {
            if (answer) { answer = [...answer].slice(0, -1).join(''); if (!hidden) output.write('\b \b'); }
          } else if (char >= ' ') { answer += char; if (!hidden) output.write(char); }
        }
      };
      input.on('data', onData);
      input.resume();
    });
  }
  return {
    text: async (label) => (await question(`${label}: `, false)).trim(),
    hidden: async (label) => guardSecret(await question(`${label} (hidden: nothing appears while you type): `, true)),
  };
}

export async function confirmYes(ask, label) {
  if (await ask.text(`${label} Type YES to go on`) !== 'YES') throw new BackupProblem('You did not type YES, so nothing was done.');
}

export const PASSPHRASE_MIN = 16;
/** Windows and Mac can store the same accent in two ways; use one. */
export const normalPassphrase = (value) => value.normalize('NFC');

export function assertStrongPassphrase(value) {
  if ([...value].length < PASSPHRASE_MIN) throw new BackupProblem(`This passphrase is too short. Use at least ${PASSPHRASE_MIN} characters, for example five random words.`);
  if (new Set(value.toLowerCase()).size < 8) throw new BackupProblem('This passphrase is too easy: it repeats the same few characters. Use about five random words.');
}

export async function askNewPassphrase(ask, say) {
  say('Choose a passphrase for this backup. Without it, nobody can open the backup: not you, not me, not Supabase.');
  say('Save it in your password manager NOW. Do not keep it next to the backup.');
  const first = normalPassphrase(await ask.hidden('Passphrase'));
  assertStrongPassphrase(first);
  if (first !== normalPassphrase(await ask.hidden('The same passphrase again'))) throw new BackupProblem('The two passphrases are not the same. Please start again.');
  return first;
}
