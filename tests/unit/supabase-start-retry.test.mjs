// Task 45b: .github/scripts/supabase-start-with-retry.sh retries `supabase
// start` only when a Supabase port is already in use, up to 3 tries in all,
// and fails at once on any other error. Exercised with fake supabase, sudo,
// ss and sleep commands on PATH, so nothing real is started.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../.github/scripts/supabase-start-with-retry.sh', import.meta.url));
const hasBash = !spawnSync('bash', ['-c', 'true']).error;

const PORT_CLASH = 'failed to start docker container: Error response from daemon: driver failed programming external connectivity: failed to bind host port 0.0.0.0:54322/tcp: address already in use';
const OTHER_ERROR = 'failed to pull docker image: toomanyrequests: rate limit exceeded';

// outcomes: one entry per `supabase start` call: 'ok', 'port' or 'other'.
function run(outcomes, { tries } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'supabase-retry-'));
  const calls = path.join(dir, 'calls.log');
  const sh = (name, body) => writeFileSync(path.join(dir, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  // Paths reach bash through env vars, so Windows paths need no quoting here.
  sh('supabase', `
echo "supabase $*" >> "$FAKE_CALLS"
if [ "$1" = start ]; then
  n=$(grep -c '^supabase start' "$FAKE_CALLS")
  outcome=$(echo "$FAKE_OUTCOMES" | cut -d, -f"$n")
  case "$outcome" in
    ok) echo "Started supabase local development setup."; exit 0 ;;
    port) echo "${PORT_CLASH}" >&2; exit 1 ;;
    *) echo "${OTHER_ERROR}" >&2; exit 7 ;;
  esac
fi
exit 0`);
  sh('sudo', 'echo "sudo $*" >> "$FAKE_CALLS"; "$@"');
  sh('ss', 'echo "ss $*" >> "$FAKE_CALLS"; echo "LISTEN 0 4096 0.0.0.0:54322 users:((\\"fake\\",pid=1,fd=3))"');
  sh('sleep', 'echo "sleep $*" >> "$FAKE_CALLS"');
  const env = { ...process.env, PATH: `${dir}${path.delimiter}${process.env.PATH}`, FAKE_CALLS: calls, FAKE_OUTCOMES: outcomes.join(',') };
  if (tries) env.SUPABASE_START_TRIES = String(tries);
  const result = spawnSync('bash', [script], { env, encoding: 'utf8' });
  const log = existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean) : [];
  rmSync(dir, { recursive: true, force: true });
  const count = (re) => log.filter((line) => re.test(line)).length;
  return {
    status: result.status,
    out: `${result.stdout}${result.stderr}`,
    log,
    starts: count(/^supabase start/),
    stops: count(/^supabase stop --no-backup$/),
    listening: count(/^sudo ss -ltnp/),
    connections: count(/^ss -tnp/),
    sleeps: log.filter((line) => line.startsWith('sleep ')),
  };
}

const opts = { skip: hasBash ? false : 'bash is not available' };

test('a clean start runs once and does nothing else', opts, () => {
  const r = run(['ok']);
  assert.equal(r.status, 0, r.out);
  assert.equal(r.starts, 1);
  assert.equal(r.stops, 0);
  assert.equal(r.listening + r.connections, 0);
});

test('a port clash prints who holds 54320-54329, stops, waits 10 s and tries again', opts, () => {
  const r = run(['port', 'ok']);
  assert.equal(r.status, 0, r.out);
  assert.equal(r.starts, 2);
  assert.equal(r.stops, 1);
  assert.equal(r.listening, 1, 'sudo ss -ltnp is printed');
  assert.equal(r.connections, 1, 'ss -tnp is printed');
  assert.ok(r.log.some((l) => /^sudo ss -ltnp .*54320.*54329/.test(l)), 'the listening check covers 54320-54329');
  assert.ok(r.log.some((l) => /^ss -tnp .*54320.*54329/.test(l)), 'the connection check covers 54320-54329');
  assert.deepEqual(r.sleeps, ['sleep 10']);
  // Order: clash, ports shown, stop, wait, next start.
  const at = (re) => r.log.findIndex((l) => re.test(l));
  assert.ok(at(/^sudo ss -ltnp/) < at(/^supabase stop/) && at(/^supabase stop/) < at(/^sleep 10/));
  assert.ok(at(/^sleep 10/) < r.log.findLastIndex((l) => /^supabase start/.test(l)));
  assert.match(r.out, /try 1 of 3: a Supabase port \(54320-54329\) is already in use/);
});

test('two clashes then a clean start succeed on the third and last try', opts, () => {
  const r = run(['port', 'port', 'ok']);
  assert.equal(r.status, 0, r.out);
  assert.equal(r.starts, 3);
  assert.equal(r.stops, 2);
});

test('three clashes fail after exactly 3 tries, with no stop or wait after the last', opts, () => {
  const r = run(['port', 'port', 'port', 'ok']);
  assert.notEqual(r.status, 0);
  assert.equal(r.starts, 3, 'never a fourth try');
  assert.equal(r.stops, 2);
  assert.equal(r.sleeps.length, 2);
  assert.equal(r.listening, 3, 'ports are shown on every clash, including the last');
  assert.match(r.out, /::error::supabase start still found a Supabase port in use after 3 tries/);
});

test('any other error fails at once with its own exit status, without retrying', opts, () => {
  const r = run(['other', 'ok']);
  assert.equal(r.status, 7);
  assert.equal(r.starts, 1);
  assert.equal(r.stops, 0);
  assert.equal(r.sleeps.length, 0);
  assert.equal(r.listening + r.connections, 0);
  assert.match(r.out, /::error::supabase start failed \(exit 7\) and it is not a port clash; not retrying/);
  assert.match(r.out, /rate limit exceeded/, "supabase's own message stays in the log");
});

test('a different error after a clash also fails at once', opts, () => {
  const r = run(['port', 'other', 'ok']);
  assert.equal(r.status, 7);
  assert.equal(r.starts, 2);
});

test('the script defaults to 3 tries and a 10 second wait', () => {
  const text = readFileSync(script, 'utf8');
  assert.match(text, /tries="\$\{SUPABASE_START_TRIES:-3\}"/);
  assert.match(text, /wait_seconds="\$\{SUPABASE_START_RETRY_WAIT:-10\}"/);
  assert.match(text, /grep -q 'address already in use'/);
  assert.match(text, /supabase stop --no-backup \|\| true/);
});
