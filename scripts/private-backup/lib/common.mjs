/** Shared by the private backup tools. See docs/PRIVATE_BACKUP.md. */
export const LIVE_PROJECT_REF = 'ebzmkhrssgnzmixfsuso';
export const LIVE_PROJECT_NAME = 'Fluency Studio (the live app)';

/** A problem the owner can read. Its message never holds a secret. */
export class BackupProblem extends Error {}

const secrets = new Set();
/**
 * Remember a typed secret, only so that it can be taken out of any message.
 * A very short one is refused anyway, and hiding it would show where it was.
 */
export function guardSecret(value) {
  if (typeof value === 'string' && value.length >= 8) secrets.add(value);
  return value;
}
export function withoutSecrets(text) {
  let clean = String(text);
  for (const secret of secrets) {
    clean = clean.split(secret).join('[hidden]').split(encodeURIComponent(secret)).join('[hidden]');
  }
  return clean.replace(/sb_secret_[\w-]+/g, '[hidden]').replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[hidden]');
}

/** The only options are the ones named here. Anything else stops the tool. */
export function readOptions(argv, { flags = [], values = [] } = {}) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const name = argv[i].replace(/^--/, '');
    if (argv[i].startsWith('--') && flags.includes(name)) options[name] = true;
    else if (argv[i].startsWith('--') && values.includes(name) && argv[i + 1] && !argv[i + 1].startsWith('--')) options[name] = argv[i += 1].replace(/"$/, ''); // Windows: "C:\My Backups\" ends with a stray quote
    else {
      // Do not repeat what was typed: it could be a password.
      const live = argv[i].includes(LIVE_PROJECT_REF) ? ' It names the live project.' : '';
      throw new BackupProblem(`Option ${i + 1} is not allowed.${live} Never put a password or key in the command: the tool asks for it.`);
    }
  }
  return options;
}

/** The repo is public, so its Actions runs must never hold a backup. */
export function refuseOnlineRunner(env = process.env) {
  if (env.CI || env.GITHUB_ACTIONS || env.VERCEL || env.CODESPACES) {
    throw new BackupProblem('This tool runs only on your own computer, never on GitHub Actions or another online service.');
  }
}

export function megabytes(bytes) {
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

export function makeProgress(out = process.stdout) {
  let last = 0;
  let open = false; // is there a changing line on the screen?
  return {
    say(text) { out.write(`${open ? '\r\x1b[K' : ''}${withoutSecrets(text)}\n`); open = false; },
    /** One line that keeps changing, at most four times a second. */
    tick(text, { force = false } = {}) {
      const now = Date.now();
      if (!force && now - last < 250) return;
      last = now;
      out.write(out.isTTY ? `\r\x1b[K  ${text}` : (force ? `  ${text}\n` : ''));
      if (force && out.isTTY) out.write('\n');
      open = Boolean(out.isTTY) && !force;
    },
  };
}

export async function runTool(main) {
  try {
    await main();
  } catch (error) {
    const expected = error instanceof BackupProblem;
    console.error(`\nSTOPPED: ${withoutSecrets(expected ? error.message : `Unexpected problem (${error?.code ?? error?.name ?? 'unknown'}). ${error?.message ?? ''}`)}`);
    process.exitCode = 1;
  }
}
