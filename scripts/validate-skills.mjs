#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(import.meta.dirname, '..', 'skills');

// claude.ai, Cowork and the Skills API accept core keys; governance metadata keys
// are allowed for skill lifecycle tracking. argument-hint stays allowed for Claude Code.
export const ALLOWED_KEYS = new Set([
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

export const BANNED = [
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

export const SECURITY_PATTERNS = [
  [
    /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\u00AD\u034F\u061C\u180E\u{E0000}-\u{E007F}]/u,
    'invisible or bidi unicode character',
    'invisible-bidi-unicode',
  ],
  [
    /\bignore\s+(?:all\s+)?previous\s+instructions\b/i,
    'prompt-injection directive (ignore previous instructions)',
    'prompt-injection',
  ],
  [
    /\bdisregard\s+(?:the\s+|your\s+)?system\s+prompt\b/i,
    'prompt-injection directive (disregard system prompt)',
    'prompt-injection',
  ],
  [
    /\b(?:curl|wget)\b[^\r\n|]*\|\s*(?:sudo\s+)?(?:ba|z|da|k|a)?sh\b/i,
    'remote pipe-to-shell command',
    'remote-pipe-to-shell',
  ],
];

// Positional arg placeholders ($0..$9) get corrupted by skill loaders, while
// currency figures ($0.25, $3/1M, $75) in existing skills must stay valid.
export const DOLLAR_DIGIT_RE = /(?<![\\A-Za-z0-9_$])\$[0-9](?!\.[0-9]|[0-9]|\/1[MK]\b)/;
const ZWNBSP_RE = /\uFEFF/;

export const MAX_TURN0_TOKENS = 256;
export const WARN_TURN0_TOKENS = 120;
export const WARN_BODY_LINES = 500;

export function estimateTokens(text) {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

export function splitFrontmatter(src) {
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

export function parseFrontmatter(src) {
  return splitFrontmatter(src)?.fields ?? null;
}

export function validateSkillDir(dir, category = path.basename(path.dirname(dir))) {
  const name = path.basename(dir);
  const errors = [];
  const warnings = [];
  const pushErr = (file, code, message, security = false) => {
    errors.push({ file, code, message, security });
  };
  const pushWarn = (file, code, message) => {
    warnings.push({ file, code, message });
  };

  const skillFile = path.join(dir, 'SKILL.md');
  if (!fs.existsSync(skillFile)) {
    pushErr('SKILL.md', 'missing-skill-md', 'missing SKILL.md', false);
    return {
      category,
      name,
      dir,
      ok: false,
      errors,
      warnings,
      frontmatter: null,
      metrics: {
        descriptionChars: 0,
        descriptionTokens: 0,
        totalLines: 0,
        bodyLines: 0,
        governanceKeys: [],
      },
      security: { passed: true, findings: [] },
    };
  }

  const rawSkill = fs.readFileSync(skillFile, 'utf8');
  const totalLines = rawSkill.length === 0 ? 0 : rawSkill.replace(/\r?\n$/, '').split(/\r?\n/).length;
  const parsed = splitFrontmatter(rawSkill);

  let descriptionChars = 0;
  let descriptionTokens = 0;
  let bodyLines = 0;
  let fields = null;
  const governanceKeys = [];

  if (!parsed) {
    pushErr('SKILL.md', 'missing-frontmatter', 'missing frontmatter', false);
  } else {
    fields = parsed.fields;
    bodyLines = parsed.body.length === 0 ? 0 : parsed.body.replace(/\r?\n$/, '').split(/\r?\n/).length;

    for (const k of Object.keys(fields)) {
      if (!ALLOWED_KEYS.has(k)) {
        pushErr('SKILL.md', 'disallowed-frontmatter-key', `disallowed frontmatter key: ${k}`, false);
      }
      if (['owner', 'review_by', 'license', 'depends_on_paths', 'eval_status'].includes(k)) {
        governanceKeys.push(k);
      }
    }

    if (fields.name !== name) {
      pushErr('SKILL.md', 'name-mismatch', `frontmatter name "${fields.name}" must equal folder name "${name}"`, false);
    }

    const desc = (fields.description ?? '').replace(/^["'|>\s]+|["']$/g, '').trim();
    descriptionChars = desc.length;
    descriptionTokens = estimateTokens(desc);

    if (desc.length < 20) {
      pushErr('SKILL.md', 'description-too-short', 'description missing or too short', false);
    }
    if (descriptionTokens > MAX_TURN0_TOKENS || desc.length > 1024) {
      pushErr(
        'SKILL.md',
        'description-token-budget',
        `description too long (${descriptionTokens} est. tokens / ${desc.length} chars; max ${MAX_TURN0_TOKENS} tokens)`,
        false,
      );
    } else if (descriptionTokens > WARN_TURN0_TOKENS) {
      pushWarn(
        'SKILL.md',
        'description-token-warn',
        `description is ${descriptionTokens} est. tokens (recommended <= ${WARN_TURN0_TOKENS})`,
      );
    }

    if (bodyLines > WARN_BODY_LINES) {
      pushWarn(
        'SKILL.md',
        'body-lines-warn',
        `SKILL.md body is ${bodyLines} lines (recommended <= ${WARN_BODY_LINES})`,
      );
    }
  }

  for (const f of walk(dir)) {
    const rel = path.relative(dir, f).replace(/\\/g, '/');
    const text = fs.readFileSync(f, 'utf8');
    const ext = path.extname(f).toLowerCase();

    for (const [re, label, code] of BANNED) {
      if (re.test(text)) {
        pushErr(rel, code, `banned pattern: ${label}`, true);
      }
    }

    for (const [re, label, code] of SECURITY_PATTERNS) {
      if (re.test(text)) {
        pushErr(rel, code, `security finding: ${label}`, true);
      }
    }

    if ((ext === '.md' || ext === '.yaml' || ext === '.yml' || ext === '.json' || ext === '.txt') && ZWNBSP_RE.test(text)) {
      pushErr(rel, 'invisible-bidi-unicode', 'security finding: invisible BOM/ZWNBSP character', true);
    }

    if (ext === '.md' && DOLLAR_DIGIT_RE.test(text)) {
      pushErr(rel, 'dollar-digit-placeholder', 'security finding: positional $<digit> placeholder in markdown prose', true);
    }
  }

  const securityFindings = errors.filter((e) => e.security);
  return {
    category,
    name,
    dir,
    ok: errors.length === 0,
    errors,
    warnings,
    frontmatter: fields,
    metrics: {
      descriptionChars,
      descriptionTokens,
      totalLines,
      bodyLines,
      governanceKeys,
    },
    security: {
      passed: securityFindings.length === 0,
      findings: securityFindings,
    },
  };
}

function runCli() {
  let failures = 0;
  let warningsCount = 0;
  const repoRoot = path.dirname(ROOT);

  for (const category of fs.readdirSync(ROOT).sort()) {
    const catDir = path.join(ROOT, category);
    if (!fs.statSync(catDir).isDirectory()) continue;
    for (const name of fs.readdirSync(catDir).sort()) {
      const dir = path.join(catDir, name);
      if (!fs.statSync(dir).isDirectory()) continue;
      const res = validateSkillDir(dir, category);
      for (const w of res.warnings) {
        warningsCount++;
        const rel = path.relative(repoRoot, path.join(dir, w.file)).replace(/\\/g, '/');
        console.warn(`WARN ${rel}: ${w.message}`);
      }
      for (const e of res.errors) {
        failures++;
        const rel = path.relative(repoRoot, path.join(dir, e.file)).replace(/\\/g, '/');
        console.error(`FAIL ${rel}: ${e.message}`);
      }
    }
  }

  if (failures) {
    console.error(`\n${failures} failure(s), ${warningsCount} warning(s)`);
    process.exit(1);
  }
  console.log(`all skills valid (${warningsCount} warning(s))`);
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
  runCli();
}
