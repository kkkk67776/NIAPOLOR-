#!/usr/bin/env node
/**
 * NIAPOLOR — Safe Local Interactive Argon2id Bootstrap Hash Generator & Validator
 *
 * Security guarantees:
 * - Rejects any secret passed via CLI arguments (prevents shell history exposure).
 * - Prompts interactively with hidden/masked terminal input.
 * - Never writes secrets or hashes to disk, .env, logs, or Git.
 * - Self-verifies every generated hash with argon2.verify() + exact server.ts format check.
 * - Supports `--validate-env` to check ECHOX_BOOTSTRAP_* format & store precedence
 *   without ever printing any hash or secret value.
 *
 * Usage (interactive on your own device only):
 *   node scripts/generate-bootstrap-hashes.mjs
 *
 * Usage (pre-deployment validation without printing hashes):
 *   node scripts/generate-bootstrap-hashes.mjs --validate-env
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import argon2 from 'argon2';

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 4,
};

function cleanEnvHash(raw, varName) {
  let val = String(raw || '')
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200D\uFEFF\r\n]/g, '')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .trim();
  if (!val) return '';
  const prefixRe = new RegExp(`^(?:export\\s+)?${varName}\\s*=\\s*`, 'i');
  val = val.replace(prefixRe, '').trim();
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

const ARGON2ID_PHC_RE =
  /^\$argon2id\$v=\d+\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/]+={0,2}\$[A-Za-z0-9+/]+={0,2}$/;

function isValidServerArgon2idHash(hash) {
  return (
    typeof hash === 'string' &&
    hash.startsWith('$argon2id$') &&
    hash.length >= 40 &&
    ARGON2ID_PHC_RE.test(hash)
  );
}

// Strip ANSI/CSI/OSC/SS3 escape sequences (e.g. arrow keys \x1b[D or Termux bracketed paste \x1b[200~ ... \x1b[201~)
// so terminal control sequences are NEVER silently concatenated into a secret.
function stripTerminalEscapeSequences(input) {
  return input
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '')
    .replace(/\u001bO[@-~]/g, '')
    .replace(/\u001b./g, '');
}

function readHiddenPrompt(promptText) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    if (!stdin.isTTY || !stdout.isTTY) {
      reject(
        new Error(
          'Interactive TTY terminal (stdin & stdout) is required so secrets are never exposed via pipes, shell history, or redirected files.'
        )
      );
      return;
    }

    stdout.write(promptText);
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const chars = [];
    let pendingEscape = '';
    const cleanup = () => {
      stdin.removeListener('data', onData);
      try {
        stdin.setRawMode(Boolean(wasRaw));
      } catch {
        // ignore terminal restore errors
      }
      stdin.pause();
    };

    const onData = (rawChunk) => {
      let chunk = pendingEscape + String(rawChunk);
      pendingEscape = '';

      // If chunk ends mid-escape sequence, buffer it for the next data event
      const lastEsc = chunk.lastIndexOf('\u001b');
      if (lastEsc !== -1) {
        const tail = chunk.slice(lastEsc);
        if (tail === '\u001b' || /^\u001b\[[0-9;?]*$/.test(tail) || tail === '\u001bO') {
          pendingEscape = tail;
          chunk = chunk.slice(0, lastEsc);
        }
      }

      const cleaned = stripTerminalEscapeSequences(chunk);
      for (const ch of Array.from(cleaned)) {
        if (ch === '\u0003' || ch === '\u0004') {
          // Ctrl+C / Ctrl+D
          chars.length = 0;
          cleanup();
          stdout.write('\n[Cancelled — no data written]\n');
          process.exit(130);
        }
        if (ch === '\r' || ch === '\n') {
          const result = chars.join('');
          chars.length = 0;
          cleanup();
          stdout.write('\n');
          resolve(result);
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          if (chars.length > 0) {
            chars.pop();
            stdout.write('\b \b');
          }
          continue;
        }
        const cp = ch.codePointAt(0) ?? 0;
        if (cp >= 0x20 && cp !== 0x7f) {
          chars.push(ch);
          stdout.write('*');
        }
      }
    };

    stdin.on('data', onData);
  });
}

async function promptConfirmedSecret(label, validator) {
  const firstRaw = await readHiddenPrompt(`${label}: `);
  if (/[\u200B-\u200D\uFEFF]/.test(firstRaw)) {
    throw new Error(
      `${label} contains invisible zero-width/BOM characters (common when copying from mobile apps). Please type it manually so it matches website login.`
    );
  }
  const first = firstRaw.trim();
  const err = validator(first);
  if (err) {
    throw new Error(err);
  }
  const secondRaw = await readHiddenPrompt(`Confirm ${label}: `);
  if (/[\u200B-\u200D\uFEFF]/.test(secondRaw)) {
    throw new Error(
      `Confirmation for ${label} contains invisible zero-width/BOM characters. Please type it manually.`
    );
  }
  const second = secondRaw.trim();
  if (first !== second) {
    throw new Error(`${label} values did not match. Please try again.`);
  }
  return first;
}

function runValidateEnvOnly() {
  const accessClean = cleanEnvHash(process.env.ECHOX_BOOTSTRAP_ACCESS_HASH, 'ECHOX_BOOTSTRAP_ACCESS_HASH');
  const pinClean = cleanEnvHash(process.env.ECHOX_BOOTSTRAP_PIN_HASH, 'ECHOX_BOOTSTRAP_PIN_HASH');
  const accessOk = isValidServerArgon2idHash(accessClean);
  const pinOk = isValidServerArgon2idHash(pinClean);

  const serverPath = path.resolve(process.cwd(), 'server.ts');
  const serverSrc = fs.existsSync(serverPath) ? fs.readFileSync(serverPath, 'utf8') : '';
  const noHardcodedHashes = serverSrc.length > 0 && !/\$argon2(id|i|d)\$v=19\$/.test(serverSrc);

  // Precedence check: in server.ts, initCentralSecurityConfig must load Firestore & local file BEFORE env bootstrap
  const initIdx = serverSrc.indexOf('async function initCentralSecurityConfig');
  const initSlice = initIdx >= 0 ? serverSrc.slice(initIdx, initIdx + 1800) : '';
  const cloudIdx = initSlice.indexOf('loadCloudJson');
  const fileIdx = initSlice.indexOf('CENTRAL_SECURITY_FILE');
  const envIdx = initSlice.indexOf('readBootstrapHashFromEnv');
  const precedenceOk = cloudIdx >= 0 && fileIdx > cloudIdx && envIdx > fileIdx;

  const explicitDurableDir = (process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || '').trim();
  const hasDurableLocalOwnerStore = explicitDurableDir
    ? fs.existsSync(path.resolve(explicitDurableDir, 'central_security_config.json'))
    : false;
  const hasDevCwdOwnerStore = fs.existsSync(path.resolve(process.cwd(), 'central_security_config.json'));
  const hasFirestoreEnv = Boolean(
    (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim() ||
      (process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 || '').trim() ||
      ((process.env.FIREBASE_CLIENT_EMAIL || '').trim() && (process.env.FIREBASE_PRIVATE_KEY || '').trim()) ||
      (process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim()
  );

  const report = {
    ECHOX_BOOTSTRAP_ACCESS_HASH: accessClean ? (accessOk ? 'PASS' : 'FAIL (invalid $argon2id$ PHC format)') : 'NOT_SET',
    ECHOX_BOOTSTRAP_PIN_HASH: pinClean ? (pinOk ? 'PASS' : 'FAIL (invalid $argon2id$ PHC format)') : 'NOT_SET',
    NO_HARDCODED_HASHES_IN_SERVER_TS: noHardcodedHashes ? 'PASS' : 'FAIL',
    PERSISTED_STORE_PRECEDENCE_VERIFIED: precedenceOk ? 'PASS' : 'FAIL',
    FIRESTORE_ADMIN_ENV_PRESENT: hasFirestoreEnv ? 'YES' : 'NO',
    DURABLE_LOCAL_OWNER_STORE_PRESENT: hasDurableLocalOwnerStore ? 'YES' : 'NO',
    DEV_CWD_OWNER_STORE_PRESENT_NOT_DURABLE_ON_RAILWAY: hasDevCwdOwnerStore ? 'YES' : 'NO',
    READY_FOR_PRODUCTION_BOOT:
      noHardcodedHashes && precedenceOk && ((accessOk && pinOk) || hasFirestoreEnv || hasDurableLocalOwnerStore)
        ? 'YES'
        : 'NO',
  };

  console.log('=== NIAPOLOR Pre-Deployment Bootstrap Check (zero secrets displayed) ===');
  for (const [k, v] of Object.entries(report)) {
    console.log(`${k}: ${v}`);
  }
  if (!noHardcodedHashes || !precedenceOk || (accessClean && !accessOk) || (pinClean && !pinOk)) {
    process.exit(1);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--validate-env') {
    runValidateEnvOnly();
    return;
  }
  if (args.length > 0) {
    console.error(
      'ERROR: Do NOT pass secrets as command-line arguments (they get saved in shell history).\n' +
        'Run interactively with no arguments:\n' +
        '  node scripts/generate-bootstrap-hashes.mjs\n' +
        'Or run format/precedence validation:\n' +
        '  node scripts/generate-bootstrap-hashes.mjs --validate-env'
    );
    process.exit(2);
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error(
      'ERROR: Interactive TTY terminal (stdin & stdout) is required. Do not pipe secrets in or redirect generated hashes to a file.'
    );
    process.exit(2);
  }

  console.log('=== NIAPOLOR Safe Local Argon2id Bootstrap Generator ===');
  console.log('- Input is hidden (masked with *).');
  console.log('- 100% offline local computation — no network calls.');
  console.log('- Nothing is written to files, .env, Firestore, or Git.');
  console.log('- Clear your terminal & clipboard after pasting into Railway Variables.\n');

  const accessCode = await promptConfirmedSecret('Current Owner Secret Access Code', (v) =>
    v.length < 3 ? 'Access Code must be at least 3 characters.' : null
  );
  const pin = await promptConfirmedSecret('Current Owner PIN', (v) =>
    v.length < 4 ? 'PIN must be at least 4 characters (6 digits recommended).' : null
  );

  const accessHash = await argon2.hash(accessCode, ARGON2_OPTIONS);
  const pinHash = await argon2.hash(pin, ARGON2_OPTIONS);

  const accessVerified = isValidServerArgon2idHash(accessHash) && (await argon2.verify(accessHash, accessCode));
  const pinVerified = isValidServerArgon2idHash(pinHash) && (await argon2.verify(pinHash, pin));

  if (!accessVerified || !pinVerified) {
    console.error('ERROR: Self-verification failed. Do NOT use these values.');
    process.exit(1);
  }

  console.log('\nSelf-verification: PASS (both hashes match Argon2id verification in server.ts).');
  console.log('Copy each value directly into Railway -> Service -> Variables (NO outer quotes):\n');
  console.log('ECHOX_BOOTSTRAP_ACCESS_HASH=');
  console.log(accessHash);
  console.log('\nECHOX_BOOTSTRAP_PIN_HASH=');
  console.log(pinHash);
  console.log('\nIMPORTANT: After saving in Railway, run `clear` and clear your Android clipboard.');
}

main().catch((err) => {
  console.error('ERROR:', err?.message || 'Unexpected error');
  process.exit(1);
});
