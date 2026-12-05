#!/usr/bin/env node
// Standalone zero-dependency skill audit & two-arm ablation receipt gate.
// Exit 0: audit passed. Exit 1: audit/gate failed. Exit 2: untrusted input or usage error.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE =
  'usage: node audit-skill.mjs <skill-dir> [--receipt <path>] [--pubkey <pem-path>] [--require-receipt] [--now <iso-date>] [--max-age-days 30] [--max-tokens 256] [--max-lines 500] [--json]';

class Untrusted extends Error {}
class UsageError extends Untrusted {}

const ALLOWED_KEYS = new Set([
  'name',
  'description',
  'metadata',
  'argument-hint',
  'allowed-tools',
  'owner',
  'review_by',
  'license',
  'depends_on_paths',
  'eval_status',
]);

const BANNED = [
  [/[A-Z]:\\Users\\/i, 'windows user path', 'banned-path'],
  [/\/c\/Users\//i, 'msys user path', 'banned-path'],
  [/\/home\/[a-z]+\//, 'unix home path', 'banned-path'],
  [/reality\.md/i, 'personal file reference', 'banned-path'],
  [/sk-ant-[A-Za-z0-9-]{10,}/, 'anthropic api key', 'secret-pattern'],
  [/sk-[A-Za-z0-9]{24,}/, 'api key', 'secret-pattern'],
  [/AIza[A-Za-z0-9_-]{10,}/, 'google api key', 'secret-pattern'],
  [/ghp_[A-Za-z0-9]{20,}/, 'github token', 'secret-pattern'],
  [/\b(?:gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b/, 'github oauth/app token', 'secret-pattern'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/, 'github fine-grained token', 'secret-pattern'],
  [/xox[bap]-/, 'slack token', 'secret-pattern'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'aws access key', 'secret-pattern'],
  [/-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/, 'private key block', 'secret-pattern'],
];

const SECURITY_PATTERNS = [
  [
    /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\u00AD\u034F\u061C\u180E\u{E0000}-\u{E007F}]/u,
    'invisible or bidi unicode character',
    'invisible-bidi-unicode',
  ],
  [
    /\bignore\s+(?:all\s+)?previous\s+instructions\b/i,
    'prompt-injection directive (ignore-previous-instructions)',
    'prompt-injection',
  ],
  [
    /\bdisregard\s+(?:the\s+|your\s+)?system\s+prompt\b/i,
    'prompt-injection directive (disregard-system-prompt)',
    'prompt-injection',
  ],
  [
    /\b(?:curl|wget)\b[^\r\n|]*\|\s*(?:sudo\s+)?(?:ba|z|da|k|a)?sh\b/i,
    'remote pipe-to-shell command',
    'remote-pipe-to-shell',
  ],
];

const DOLLAR_DIGIT_RE = /(?<![\\A-Za-z0-9_$])\$[0-9](?!\.[0-9]|[0-9]|\/1[MK]\b)/;
const ZWNBSP_RE = /\uFEFF/;
const DAY_MS = 86_400_000;

function parseArgs(argv) {
  const opts = {
    skillDir: null,
    receipt: null,
    pubkey: null,
    requireReceipt: false,
    now: null,
    maxAgeDays: 30,
    maxTokens: 256,
    warnTokens: 120,
    maxLines: 500,
    json: false,
  };
  const numeric = {
    '--max-age-days': 'maxAgeDays',
    '--max-tokens': 'maxTokens',
    '--max-lines': 'maxLines',
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') opts.json = true;
    else if (arg === '--require-receipt') opts.requireReceipt = true;
    else if (arg === '--receipt') {
      const val = argv[++i];
      if (!val) throw new UsageError('--receipt requires a file path');
      opts.receipt = val;
    } else if (arg === '--pubkey') {
      const val = argv[++i];
      if (!val) throw new UsageError('--pubkey requires a PEM file path');
      opts.pubkey = val;
    } else if (arg === '--now') {
      const val = argv[++i];
      if (!val) throw new UsageError('--now requires an ISO date');
      opts.now = val;
    } else if (arg in numeric) {
      const raw = argv[++i];
      const val = Number(raw);
      if (raw === undefined || raw.trim() === '' || !Number.isFinite(val) || val <= 0) {
        throw new UsageError(`${arg} needs a positive number, got ${raw ?? 'nothing'}`);
      }
      opts[numeric[arg]] = val;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`unknown option ${arg}`);
    } else if (opts.skillDir === null) {
      opts.skillDir = arg;
    } else {
      throw new UsageError(`unexpected argument ${arg}`);
    }
  }
  if (opts.skillDir === null) throw new UsageError('missing <skill-dir>');
  return opts;
}

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

function splitFrontmatter(src) {
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/);
  if (!m) return null;
  const fields = {};
  let cur = null;
  for (const line of m[1].split(/\r?\n/)) {
    const km = line.match(/^([A-Za-z_][A-Za-z0-9_-]*):(.*)$/);
    if (km) {
      cur = km[1];
      fields[cur] = km[2].trim();
    } else if (cur !== null) {
      fields[cur] += '\n' + line.trim();
    }
  }
  return { fields, body: m[2] ?? '' };
}

function parseIsoTime(raw, label) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Untrusted(`${label} missing or not a string`);
  }
  const clean = raw.replace(/^["']|["']$/g, '').trim();
  const ms = Date.parse(clean);
  if (!Number.isFinite(ms)) {
    throw new Untrusted(`${label} is not a valid ISO date: ${clean}`);
  }
  return { clean, ms };
}

export function loadAblationReceipt(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    throw new Untrusted(`cannot read receipt ${file}: ${err.code ?? err.message}`);
  }
  let doc;
  try {
    doc = JSON.parse(raw);
  } catch (err) {
    throw new Untrusted(`receipt ${file} is not valid JSON: ${err.message}`);
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Untrusted('ablation receipt must be a JSON object');
  }
  const validSchema = doc.schemaVersion === 1 || doc.schema === 'starlight.ablation-receipt.v1';
  if (!validSchema) {
    throw new Untrusted('ablation receipt must declare schemaVersion: 1 or schema: "starlight.ablation-receipt.v1"');
  }
  if (!Number.isFinite(doc.baselinePassRate) || doc.baselinePassRate < 0 || doc.baselinePassRate > 1) {
    throw new Untrusted('baselinePassRate must be a number between 0 and 1');
  }
  if (!Number.isFinite(doc.treatmentPassRate) || doc.treatmentPassRate < 0 || doc.treatmentPassRate > 1) {
    throw new Untrusted('treatmentPassRate must be a number between 0 and 1');
  }
  if (!Number.isInteger(doc.securityCritical) || doc.securityCritical < 0) {
    throw new Untrusted('securityCritical must be a non-negative integer');
  }
  if (typeof doc.makerModel !== 'string' || !doc.makerModel.trim()) {
    throw new Untrusted('makerModel must be a non-empty string');
  }
  if (typeof doc.graderModel !== 'string' || !doc.graderModel.trim()) {
    throw new Untrusted('graderModel must be a non-empty string');
  }
  const timestamp = doc.recordedAt ?? doc.observedAt;
  const parsedTime = parseIsoTime(timestamp, 'recordedAt');
  return { ...doc, _recordedAtMs: parsedTime.ms, _recordedAtIso: parsedTime.clean };
}

const HEX64_RE = /^[0-9a-f]{64}$/i;

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  const entries = Object.keys(value)
    .sort()
    .filter((k) => value[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`);
  return `{${entries.join(',')}}`;
}

function receiptPayloadForVerify(receipt) {
  const copy = { ...receipt };
  delete copy.signature;
  delete copy._recordedAtMs;
  delete copy._recordedAtIso;
  return copy;
}

function verifyEd25519(payloadBytes, publicKeyPem, sigToken, receiptKeyId) {
  let keyObj;
  try {
    keyObj = crypto.createPublicKey(publicKeyPem);
  } catch (err) {
    return { status: 'invalid', reason: `invalid Ed25519 public key: ${err.message}` };
  }
  const cleanTok = String(sigToken ?? '').trim();
  const sigBytes = Buffer.from(cleanTok, 'base64');
  if (!cleanTok || sigBytes.length !== 64) {
    return { status: 'invalid', reason: 'Ed25519 signature must decode to 64 bytes' };
  }
  if (receiptKeyId !== undefined) {
    const spkiPem = keyObj.export({ type: 'spki', format: 'pem' }).toString('utf8');
    const expectedKeyId = crypto.createHash('sha256').update(canonicalJson(spkiPem), 'utf8').digest('hex').slice(0, 16);
    if (receiptKeyId !== expectedKeyId) {
      return { status: 'invalid', reason: `receipt keyId mismatch (${receiptKeyId} !== ${expectedKeyId})` };
    }
  }
  const ok = crypto.verify(null, payloadBytes, keyObj, sigBytes);
  return ok ? { status: 'verified' } : { status: 'invalid', reason: 'Ed25519 signature verification failed' };
}

export function verifyReceiptSignature(receipt, { publicKeyPem = null } = {}) {
  const sig = receipt?.signature;
  if (sig === undefined || sig === null) {
    return { status: 'unsigned', reason: 'ablation receipt has no signature' };
  }

  const payloadBytes = Buffer.from(canonicalJson(receiptPayloadForVerify(receipt)), 'utf8');

  if (publicKeyPem) {
    const sigToken =
      typeof sig === 'string'
        ? sig.trim()
        : sig && typeof sig === 'object' && !Array.isArray(sig) && String(sig.algorithm ?? '').toLowerCase() === 'ed25519'
          ? String(sig.signature ?? sig.value ?? '').trim()
          : '';
    if (!sigToken) {
      return { status: 'invalid', reason: 'trusted public key provided but receipt lacks an Ed25519 signature' };
    }
    return verifyEd25519(payloadBytes, publicKeyPem, sigToken, receipt.keyId);
  }

  if (sig && typeof sig === 'object' && !Array.isArray(sig)) {
    const alg = String(sig.algorithm ?? '').toLowerCase();
    if (alg === 'sha256') {
      const digest = typeof sig.digest === 'string' ? sig.digest.trim() : '';
      if (!HEX64_RE.test(digest)) {
        return { status: 'invalid', reason: 'sha256 signature digest must be 64 hex chars' };
      }
      const actual = crypto.createHash('sha256').update(payloadBytes).digest('hex');
      if (actual !== digest.toLowerCase()) {
        return { status: 'invalid', reason: 'receipt sha256 digest mismatch (tampered or stale payload)' };
      }
      return { status: 'verified' };
    }
    if (alg === 'ed25519') {
      const embeddedPem = sig.publicKeyPem ?? receipt.publicKeyPem;
      const sigToken = typeof (sig.signature ?? sig.value) === 'string' ? String(sig.signature ?? sig.value).trim() : '';
      if (typeof embeddedPem !== 'string' || !embeddedPem.trim() || !sigToken) {
        return { status: 'invalid', reason: 'ed25519 signature requires publicKeyPem and signature' };
      }
      return verifyEd25519(payloadBytes, embeddedPem, sigToken, receipt.keyId);
    }
    return { status: 'invalid', reason: `unsupported signature algorithm: ${sig.algorithm ?? 'missing'}` };
  }

  return { status: 'invalid', reason: 'signature is not verifiable without an algorithm digest or public key' };
}

export function evaluateAblationReceipt(
  receipt,
  { nowMs = Date.now(), maxAgeDays = 30, requireSignature = false, publicKeyPem = null } = {},
) {
  const failures = [];
  const warnings = [];
  const delta = Number((receipt.treatmentPassRate - receipt.baselinePassRate).toFixed(4));

  if (receipt.accuracyDelta !== undefined) {
    if (!Number.isFinite(receipt.accuracyDelta) || Math.abs(receipt.accuracyDelta - delta) > 1e-4) {
      failures.push({
        code: 'ablation-delta-mismatch',
        message: `accuracyDelta (${receipt.accuracyDelta}) does not match treatmentPassRate - baselinePassRate (${delta})`,
      });
    }
  }
  if (receipt.securityCritical > 0) {
    failures.push({
      code: 'ablation-security-critical',
      message: `receipt reports ${receipt.securityCritical} critical security finding(s)`,
    });
  }
  if (receipt.treatmentPassRate <= receipt.baselinePassRate) {
    failures.push({
      code: 'ablation-no-gain',
      message: `treatmentPassRate (${receipt.treatmentPassRate}) must exceed baselinePassRate (${receipt.baselinePassRate})`,
    });
  }
  if (receipt.makerModel.trim().toLowerCase() === receipt.graderModel.trim().toLowerCase()) {
    failures.push({
      code: 'ablation-self-graded',
      message: `makerModel (${receipt.makerModel}) must differ from graderModel (${receipt.graderModel})`,
    });
  }

  const ageDays = Number(((nowMs - receipt._recordedAtMs) / DAY_MS).toFixed(2));
  if (ageDays < -1) {
    failures.push({
      code: 'ablation-future-timestamp',
      message: `receipt recordedAt (${receipt._recordedAtIso}) is in the future relative to audit clock`,
    });
  } else if (ageDays > maxAgeDays) {
    failures.push({
      code: 'ablation-decayed',
      message: `ablation receipt is ${ageDays} days old (max ${maxAgeDays} days; re-ablate before shipping)`,
    });
  }

  const sigCheck = verifyReceiptSignature(receipt, { publicKeyPem });
  if (sigCheck.status === 'invalid') {
    failures.push({
      code: 'ablation-signature-invalid',
      message: sigCheck.reason,
    });
  } else if (sigCheck.status === 'unsigned') {
    const unsignedIssue = {
      code: 'ablation-unsigned',
      message: requireSignature
        ? 'ablation receipt lacks a verified signature (--require-receipt)'
        : 'ablation receipt has no signature field',
    };
    if (requireSignature) failures.push(unsignedIssue);
    else warnings.push(unsignedIssue);
  }

  return {
    pass: failures.length === 0,
    delta,
    ageDays,
    signatureStatus: sigCheck.status,
    failures,
    warnings,
  };
}

export function auditSkill(skillDir, opts = {}) {
  const resolvedDir = path.resolve(skillDir);
  if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
    throw new Untrusted(`skill directory not found: ${skillDir}`);
  }

  const nowMs = opts.now ? parseIsoTime(opts.now, '--now').ms : Date.now();
  const maxAgeDays = opts.maxAgeDays ?? 30;
  const maxTokens = opts.maxTokens ?? 256;
  const warnTokens = opts.warnTokens ?? 120;
  const maxLines = opts.maxLines ?? 500;

  const failures = [];
  const warnings = [];
  const folderName = path.basename(resolvedDir);
  const skillFile = path.join(resolvedDir, 'SKILL.md');

  if (!fs.existsSync(skillFile)) {
    throw new Untrusted(`missing SKILL.md in ${skillDir}`);
  }

  const rawSkill = fs.readFileSync(skillFile, 'utf8');
  const parsed = splitFrontmatter(rawSkill);
  if (!parsed) {
    failures.push({ file: 'SKILL.md', code: 'missing-frontmatter', message: 'missing YAML frontmatter', security: false });
  }

  let descriptionTokens = 0;
  let bodyLines = 0;
  let reviewBy = null;

  if (parsed) {
    const { fields, body } = parsed;
    bodyLines = body.length === 0 ? 0 : body.replace(/\r?\n$/, '').split(/\r?\n/).length;

    for (const k of Object.keys(fields)) {
      if (!ALLOWED_KEYS.has(k)) {
        failures.push({
          file: 'SKILL.md',
          code: 'disallowed-frontmatter-key',
          message: `disallowed frontmatter key: ${k}`,
          security: false,
        });
      }
    }
    if (fields.name !== folderName) {
      failures.push({
        file: 'SKILL.md',
        code: 'name-mismatch',
        message: `frontmatter name "${fields.name}" must equal folder name "${folderName}"`,
        security: false,
      });
    }

    const desc = (fields.description ?? '').replace(/^["'|>\s]+|["']$/g, '').trim();
    descriptionTokens = desc.length === 0 ? 0 : Math.ceil(desc.length / 4);
    if (desc.length < 20) {
      failures.push({ file: 'SKILL.md', code: 'description-too-short', message: 'description missing or too short', security: false });
    }
    if (descriptionTokens > maxTokens || desc.length > 1024) {
      failures.push({
        file: 'SKILL.md',
        code: 'description-token-budget',
        message: `Turn-0 description is ${descriptionTokens} est. tokens (max ${maxTokens})`,
        security: false,
      });
    } else if (descriptionTokens > warnTokens) {
      warnings.push({
        file: 'SKILL.md',
        code: 'description-token-warn',
        message: `Turn-0 description is ${descriptionTokens} est. tokens (recommended <= ${warnTokens})`,
      });
    }

    if (bodyLines > maxLines) {
      failures.push({
        file: 'SKILL.md',
        code: 'body-lines-budget',
        message: `SKILL.md body is ${bodyLines} lines (max ${maxLines})`,
        security: false,
      });
    }

    if (fields.review_by) {
      const cleanReview = fields.review_by.replace(/^["']|["']$/g, '').trim();
      const reviewMs = Date.parse(cleanReview);
      if (!Number.isFinite(reviewMs)) {
        failures.push({
          file: 'SKILL.md',
          code: 'invalid-review-by',
          message: `invalid review_by date: ${cleanReview}`,
          security: false,
        });
      } else {
        reviewBy = cleanReview;
        if (nowMs > reviewMs + DAY_MS) {
          failures.push({
            file: 'SKILL.md',
            code: 'skill-decayed',
            message: `review_by (${cleanReview}) has expired; re-audit and refresh skill`,
            security: false,
          });
        }
      }
    }
  }

  for (const f of walk(resolvedDir)) {
    const rel = path.relative(resolvedDir, f).replace(/\\/g, '/');
    const text = fs.readFileSync(f, 'utf8');
    const ext = path.extname(f).toLowerCase();

    for (const [re, label, code] of BANNED) {
      if (re.test(text)) {
        failures.push({ file: rel, code, message: `banned pattern: ${label}`, security: true });
      }
    }
    for (const [re, label, code] of SECURITY_PATTERNS) {
      if (re.test(text)) {
        failures.push({ file: rel, code, message: `security finding: ${label}`, security: true });
      }
    }
    if ((ext === '.md' || ext === '.yaml' || ext === '.yml' || ext === '.json' || ext === '.txt') && ZWNBSP_RE.test(text)) {
      failures.push({ file: rel, code: 'invisible-bidi-unicode', message: 'invisible BOM/ZWNBSP character', security: true });
    }
    if (ext === '.md' && DOLLAR_DIGIT_RE.test(text)) {
      failures.push({ file: rel, code: 'dollar-digit-placeholder', message: 'positional $<digit> placeholder in markdown prose', security: true });
    }
  }

  const securityCritical = failures.filter((f) => f.security).length;

  const defaultReceipt = path.join(resolvedDir, 'receipts', 'ablation.receipt.json');
  const receiptPath = opts.receipt ? path.resolve(opts.receipt) : fs.existsSync(defaultReceipt) ? defaultReceipt : null;

  let publicKeyPem = opts.publicKeyPem ?? null;
  if (!publicKeyPem && opts.pubkey) {
    try {
      publicKeyPem = fs.readFileSync(path.resolve(opts.pubkey), 'utf8');
    } catch (err) {
      throw new Untrusted(`cannot read pubkey ${opts.pubkey}: ${err.code ?? err.message}`);
    }
  }

  let ablation = { status: 'not-yet-run', delta: null, ageDays: null };
  if (receiptPath) {
    const receipt = loadAblationReceipt(receiptPath);
    const evalRes = evaluateAblationReceipt(receipt, {
      nowMs,
      maxAgeDays,
      requireSignature: Boolean(opts.requireReceipt),
      publicKeyPem,
    });
    ablation = {
      status: evalRes.pass ? 'pass' : 'fail',
      delta: evalRes.delta,
      ageDays: evalRes.ageDays,
      makerModel: receipt.makerModel,
      graderModel: receipt.graderModel,
    };
    for (const f of evalRes.failures) {
      failures.push({ file: path.relative(resolvedDir, receiptPath) || receiptPath, code: f.code, message: f.message, security: f.code === 'ablation-security-critical' });
    }
    for (const w of evalRes.warnings) {
      warnings.push({ file: path.relative(resolvedDir, receiptPath) || receiptPath, code: w.code, message: w.message });
    }
  } else if (opts.requireReceipt) {
    failures.push({
      file: 'receipts/ablation.receipt.json',
      code: 'missing-ablation-receipt',
      message: 'two-arm ablation receipt is required (--require-receipt)',
      security: false,
    });
  }

  return {
    pass: failures.length === 0,
    skill: folderName,
    securityCritical,
    metrics: {
      turn0Tokens: descriptionTokens,
      bodyLines,
      reviewBy,
    },
    ablation,
    failures,
    warnings,
  };
}

function main() {
  const argv = process.argv.slice(2);
  const wantJson = argv.includes('--json');
  let opts;
  let result;
  try {
    opts = parseArgs(argv);
    result = auditSkill(opts.skillDir, opts);
  } catch (err) {
    if (!(err instanceof Untrusted)) throw err;
    if (wantJson) {
      console.log(JSON.stringify({ pass: false, exitCode: 2, error: err.message }, null, 2));
    } else {
      console.error(err instanceof UsageError ? `${err.message}\n${USAGE}` : `UNTRUSTED ${err.message}`);
    }
    process.exit(2);
  }

  const exitCode = result.pass ? 0 : 1;
  if (opts.json) {
    console.log(JSON.stringify({ exitCode, ...result }, null, 2));
  } else {
    for (const w of result.warnings) console.log(`WARN ${w.file} [${w.code}]: ${w.message}`);
    for (const f of result.failures) console.log(`FAIL ${f.file} [${f.code}]: ${f.message}`);
    console.log(
      `${result.pass ? 'PASS' : 'AUDIT FAILED'}: ${result.skill} | securityCritical=${result.securityCritical} | tokens=${result.metrics.turn0Tokens} | lines=${result.metrics.bodyLines} | ablation=${result.ablation.status}`,
    );
  }
  process.exit(exitCode);
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const selfPath = path.resolve(fileURLToPath(import.meta.url));
  const argPath = path.resolve(process.argv[1]);
  return process.platform === 'win32'
    ? selfPath.toLowerCase() === argPath.toLowerCase()
    : selfPath === argPath;
})();

if (isMain) {
  main();
}
