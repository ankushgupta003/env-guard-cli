import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  EnvGuardError,
  formatReport,
  guardEnv,
  parseEnvContent,
  parseSchemaContent,
  validateEnv,
} from '../src/index.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'env-guard-phase3-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('parser', () => {
  it('handles quoted values, escapes, inline comments, blank lines, and malformed lines', () => {
    const raw = [
      '\uFEFF# Header comment',
      '',
      '   ',
      'MALFORMED_LINE_WITHOUT_EQUALS',
      '123_INVALID_KEY=value',
      '=missing_key',
      'PLAIN=hello',
      'WITH_HASH=abc#123',
      'WITH_INLINE=bar # inline note',
      "SINGLE='literal \\n value # keep' # single quote comment",
      'DOUBLE="line1\\nline2\\t\\"ok\\"\\\\" # double quote comment',
      'EMPTY_QUOTED="" # empty double quotes',
      'export EXPORTED_VAR=yes',
    ].join('\r\n');

    const parsed = parseEnvContent(raw);
    expect(parsed).toEqual({
      PLAIN: 'hello',
      WITH_HASH: 'abc#123',
      WITH_INLINE: 'bar',
      SINGLE: 'literal \\n value # keep',
      DOUBLE: 'line1\nline2\t"ok"\\',
      EMPTY_QUOTED: '',
      EXPORTED_VAR: 'yes',
    });
  });

  it('marks keys optional via inline or immediately preceding # optional comments (case-insensitive)', () => {
    const schemaText = [
      '# Required key',
      'REQUIRED_A=abc',
      '',
      '# # optional separated by blank line does not apply below',
      '',
      'REQUIRED_B=xyz',
      'OPT_INLINE_LOWER=1 # optional',
      'OPT_INLINE_UPPER=2 # description # OPTIONAL',
      '# # Optional on previous line',
      'OPT_PREV_LINE=3',
      '# optional',
      'OPT_PREV_SIMPLE=',
      '# Normal comment without tag',
      'REQUIRED_C="value # optional inside quotes is not a comment"',
    ].join('\n');

    const entries = parseSchemaContent(schemaText);
    const byKey = Object.fromEntries(entries.map((e) => [e.key, e]));

    expect(byKey.REQUIRED_A?.required).toBe(true);
    expect(byKey.REQUIRED_B?.required).toBe(true);
    expect(byKey.OPT_INLINE_LOWER?.required).toBe(false);
    expect(byKey.OPT_INLINE_UPPER?.required).toBe(false);
    expect(byKey.OPT_PREV_LINE?.required).toBe(false);
    expect(byKey.OPT_PREV_SIMPLE?.required).toBe(false);
    expect(byKey.REQUIRED_C?.required).toBe(true);
    expect(byKey.REQUIRED_C?.exampleValue).toBe('value # optional inside quotes is not a comment');
  });
});

describe('validator', () => {
  it('detects missing and empty/whitespace-only required keys while ignoring unset optional keys', () => {
    const dir = makeTempDir();
    writeFileSync(
      join(dir, '.env.example'),
      [
        'REQUIRED_MISSING=foo',
        'REQUIRED_EMPTY=bar',
        'REQUIRED_WHITESPACE=baz',
        'REQUIRED_PRESENT=ok',
        'OPT_MISSING= # optional',
        '# optional',
        'OPT_EMPTY=',
      ].join('\n'),
    );

    const result = validateEnv({
      cwd: dir,
      env: {
        REQUIRED_EMPTY: '',
        REQUIRED_WHITESPACE: '   \t  ',
        REQUIRED_PRESENT: 'hello',
        OPT_EMPTY: '   ',
      },
    });

    expect(result.valid).toBe(false);
    expect(result.missing).toEqual(['REQUIRED_MISSING']);
    expect(result.empty).toEqual(['REQUIRED_EMPTY', 'REQUIRED_WHITESPACE']);
    expect(result.invalid).toEqual([]);
    expect(result.extra).toEqual([]);
  });

  it('validates all built-in rule types (string, number, boolean, url) and custom predicates', () => {
    const dir = makeTempDir();
    writeFileSync(
      join(dir, '.env.example'),
      [
        'APP_NAME=app',
        'PORT=3000',
        'DEBUG=true',
        'API_URL=https://example.com',
        'API_KEY=pk_123',
        'SAFE_CHECK=ok',
      ].join('\n'),
    );

    const passing = validateEnv({
      cwd: dir,
      env: {
        APP_NAME: 'my-service',
        PORT: '8080',
        DEBUG: 'YES',
        API_URL: 'https://api.example.com/v1',
        API_KEY: 'pk_live_abc',
        SAFE_CHECK: 'valid',
      },
      rules: {
        APP_NAME: 'string',
        PORT: 'number',
        DEBUG: 'boolean',
        API_URL: 'url',
        API_KEY: (val) => val.startsWith('pk_'),
        SAFE_CHECK: (val) => val === 'valid',
      },
    });

    expect(passing.valid).toBe(true);
    expect(passing.invalid).toEqual([]);

    const failing = validateEnv({
      cwd: dir,
      env: {
        APP_NAME: 'ok',
        PORT: 'NaN',
        DEBUG: 'sometimes',
        API_URL: 'not a valid url',
        API_KEY: 'sk_test_123',
        SAFE_CHECK: 'boom',
      },
      rules: {
        APP_NAME: 'string',
        PORT: 'number',
        DEBUG: 'boolean',
        API_URL: 'url',
        API_KEY: (val) => val.startsWith('pk_'),
        SAFE_CHECK: () => {
          throw new Error('Custom predicate exploded');
        },
      },
    });

    expect(failing.valid).toBe(false);
    expect(failing.invalid).toEqual([
      { key: 'PORT', reason: 'Expected a valid number' },
      { key: 'DEBUG', reason: 'Expected a boolean (true, false, 1, 0, yes, no)' },
      { key: 'API_URL', reason: 'Expected a valid URL' },
      { key: 'API_KEY', reason: 'Failed custom validation predicate' },
      { key: 'SAFE_CHECK', reason: 'Custom predicate exploded' },
    ]);
  });

  it('handles strict: true vs strict: false for extra undocumented keys', () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, '.env.example'), 'KNOWN_KEY=value\n');
    writeFileSync(join(dir, '.env'), 'KNOWN_KEY=ok\nEXTRA_KEY_A=1\nEXTRA_KEY_B=2\n');

    const nonStrict = validateEnv({
      cwd: dir,
      envPath: '.env',
      strict: false,
      env: {
        KNOWN_KEY: 'ok',
        EXTRA_KEY_A: '1',
        EXTRA_KEY_B: '2',
      },
    });
    expect(nonStrict.valid).toBe(true);
    expect(nonStrict.extra).toEqual([]);

    const strictResult = validateEnv({
      cwd: dir,
      envPath: '.env',
      strict: true,
      env: {
        KNOWN_KEY: 'ok',
        EXTRA_KEY_A: '1',
        EXTRA_KEY_B: '2',
      },
    });
    expect(strictResult.valid).toBe(false);
    expect(strictResult.extra).toEqual(['EXTRA_KEY_A', 'EXTRA_KEY_B']);
  });

  it('throws clear errors when schema or explicit .env file is missing', () => {
    const dir = makeTempDir();
    expect(() => validateEnv({ cwd: dir, examplePath: 'missing.env.example' })).toThrow(
      /Schema file not found/,
    );

    writeFileSync(join(dir, '.env.example'), 'FOO=bar\n');
    expect(() => validateEnv({ cwd: dir, envPath: 'missing.env' })).toThrow(
      /Environment file not found/,
    );
  });
});

describe('guardEnv & reporter', () => {
  it('throws EnvGuardError by default and returns ValidationResult when throwOnError is false', () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, '.env.example'), 'SECRET_TOKEN=changeme\nPORT=3000\n');

    let caught: unknown;
    try {
      guardEnv({
        cwd: dir,
        env: { PORT: 'not-a-num' },
        rules: { PORT: 'number' },
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(EnvGuardError);
    const guardError = caught as EnvGuardError;
    expect(guardError.result.valid).toBe(false);
    expect(guardError.result.missing).toEqual(['SECRET_TOKEN']);
    expect(guardError.result.invalid).toEqual([{ key: 'PORT', reason: 'Expected a valid number' }]);

    const nonThrowing = guardEnv({
      cwd: dir,
      env: { PORT: 'not-a-num' },
      rules: { PORT: 'number' },
      throwOnError: false,
    });
    expect(nonThrowing.valid).toBe(false);
    expect(nonThrowing.missing).toEqual(['SECRET_TOKEN']);

    const passing = guardEnv({
      cwd: dir,
      env: { SECRET_TOKEN: 'super-secret-value', PORT: '3000' },
      rules: { PORT: 'number' },
    });
    expect(passing.valid).toBe(true);
  });

  it('formats concise color-coded reports without printing secret values', () => {
    const report = formatReport(
      {
        valid: false,
        missing: ['DB_PASSWORD'],
        empty: ['JWT_SECRET'],
        invalid: [{ key: 'API_TOKEN', reason: 'Failed custom validation predicate' }],
        extra: ['EXTRA_KEY'],
      },
      { color: false },
    );

    expect(report).toContain('Environment validation failed (4 issues)');
    expect(report).toContain('DB_PASSWORD');
    expect(report).toContain('JWT_SECRET');
    expect(report).toContain('API_TOKEN');
    expect(report).toContain('EXTRA_KEY');

    const colored = formatReport(
      {
        valid: true,
        missing: [],
        empty: [],
        invalid: [],
        extra: [],
      },
      { color: true },
    );
    expect(colored).toContain('Environment variables valid');
    expect(colored).toContain('\u001b[');
  });
});
