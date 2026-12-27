import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, scrypt } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { BackupProblem } from './common.mjs';

/**
 * Encrypted file: MAGIC | backup salt (16) | file salt (32) | chunks.
 * Key: scrypt(passphrase, backup salt), then HKDF for each file, bound to its name.
 * Each chunk is AES-256-GCM. Its nonce is a counter plus a "last chunk" byte, so
 * changed, moved, swapped, missing or cut-off data cannot be opened.
 */
const MAGIC = Buffer.from('FSBACKUP1\n');
const HEADER = MAGIC.length + 48;
const CHUNK = 1024 * 1024;
const TAG = 16;
const damaged = () => new BackupProblem('Could not open the backup. The passphrase is wrong, or a file is damaged.');

export const newBackupSalt = () => randomBytes(16);
export function deriveKey(passphrase, salt) {
  return new Promise((resolve, reject) => scrypt(passphrase, salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 },
    (error, key) => (error ? reject(error) : resolve(key))));
}
function nonce(counter, last) {
  const value = Buffer.alloc(12);
  value.writeUInt32BE(counter, 7);
  value[11] = last ? 1 : 0;
  return value;
}
const fileKey = (key, fileSalt, name) => Buffer.from(hkdfSync('sha256', key, fileSalt, `fluency-backup:${name}`, 32));

export function sealer(key, backupSalt, name) {
  const fileSalt = randomBytes(32);
  const header = Buffer.concat([MAGIC, backupSalt, fileSalt]);
  const secret = fileKey(key, fileSalt, name);
  let waiting = Buffer.alloc(0);
  let counter = 0;
  const seal = (part, last) => {
    const cipher = createCipheriv('aes-256-gcm', secret, nonce(counter, last));
    counter += 1;
    cipher.setAAD(header);
    return Buffer.concat([cipher.update(part), cipher.final(), cipher.getAuthTag()]);
  };
  const stream = new Transform({
    transform(data, _encoding, done) {
      waiting = Buffer.concat([waiting, data]);
      while (waiting.length > CHUNK) { this.push(seal(waiting.subarray(0, CHUNK), false)); waiting = waiting.subarray(CHUNK); }
      done();
    },
    flush(done) { this.push(seal(waiting, true)); done(); },
  });
  stream.push(header);
  return stream;
}

function opener(key, backupSalt, name) {
  let waiting = Buffer.alloc(0);
  let header = null;
  let secret;
  let counter = 0;
  const open = (part, last) => {
    if (part.length < TAG) throw damaged();
    try {
      const decipher = createDecipheriv('aes-256-gcm', secret, nonce(counter, last));
      counter += 1;
      decipher.setAAD(header);
      decipher.setAuthTag(part.subarray(part.length - TAG));
      return Buffer.concat([decipher.update(part.subarray(0, part.length - TAG)), decipher.final()]);
    } catch { throw damaged(); }
  };
  return new Transform({
    transform(data, _encoding, done) {
      try {
        waiting = Buffer.concat([waiting, data]);
        if (!header && waiting.length >= HEADER) {
          header = Buffer.from(waiting.subarray(0, HEADER));
          waiting = waiting.subarray(HEADER);
          if (!header.subarray(0, MAGIC.length).equals(MAGIC) || !header.subarray(MAGIC.length, MAGIC.length + 16).equals(backupSalt)) throw damaged();
          secret = fileKey(key, header.subarray(MAGIC.length + 16), name);
        }
        while (header && waiting.length > CHUNK + TAG) { this.push(open(waiting.subarray(0, CHUNK + TAG), false)); waiting = waiting.subarray(CHUNK + TAG); }
        done();
      } catch (error) { done(error); }
    },
    flush(done) {
      try { if (!header) throw damaged(); this.push(open(waiting, true)); done(); } catch (error) { done(error); }
    },
  });
}

/** Counts and hashes the bytes that pass, without changing them. */
export function meter(onBytes = () => {}) {
  const hash = createHash('sha256');
  let bytes = 0;
  const stream = new Transform({
    transform(data, _encoding, done) { hash.update(data); bytes += data.length; onBytes(bytes); done(null, data); },
  });
  stream.result = () => ({ bytes, sha256: hash.digest('hex') });
  return stream;
}

/** Encrypt a stream (or a chain of them) straight into a new file. Plain data never touches the disk. */
export async function sealToFile(source, { file, key, salt, name, before = [], onBytes }) {
  const counted = meter(onBytes);
  await pipeline(...[source].flat(), counted, ...before, sealer(key, salt, name), createWriteStream(file, { flags: 'wx', flush: true, mode: 0o600 }));
  return counted.result();
}

/** Decrypt a file into `sinks`, in memory only. */
export async function openFromFile({ file, key, salt, name, after = [], sinks }) {
  await pipeline(createReadStream(file, { highWaterMark: 256 * 1024 }), opener(key, salt, name), ...after, ...sinks);
}

export async function readBackupSalt(file) {
  const parts = [];
  for await (const part of createReadStream(file, { start: 0, end: HEADER - 1 })) parts.push(part);
  const header = Buffer.concat(parts);
  if (header.length < HEADER || !header.subarray(0, MAGIC.length).equals(MAGIC)) throw damaged();
  return Buffer.from(header.subarray(MAGIC.length, MAGIC.length + 16));
}
