import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { type EnvSchemaEntry, parseEnvFile, parseSchemaFile } from './parser.js';

export type EnvRuleType = 'string' | 'number' | 'boolean' | 'url';

export type EnvRulePredicate = (val: string) => boolean;

export type EnvRule = EnvRuleType | EnvRulePredicate;

export type EnvRules = Record<string, EnvRule>;

export interface InvalidEnvEntry {
  key: string;
  reason: string;
}

export interface ValidateOptions {
  examplePath?: string;
  envPath?: string;
  strict?: boolean;
  rules?: EnvRules;
  cwd?: string;
  env?: Record<string, string | undefined>;
  schema?: EnvSchemaEntry[];
}

export interface ValidationResult {
  valid: boolean;
  missing: string[];
  empty: string[];
  invalid: InvalidEnvEntry[];
  extra: string[];
}

const BOOLEAN_VALUES = new Set(['true', 'false', '1', '0', 'yes', 'no']);

function checkBuiltinType(value: string, type: EnvRuleType): string | null {
  switch (type) {
    case 'string':
      return null;
    case 'number': {
      const trimmed = value.trim();
      if (trimmed.length === 0 || !Number.isFinite(Number(trimmed))) {
        return 'Expected a valid number';
      }
      return null;
    }
    case 'boolean': {
      if (!BOOLEAN_VALUES.has(value.trim().toLowerCase())) {
        return 'Expected a boolean (true, false, 1, 0, yes, no)';
      }
      return null;
    }
    case 'url': {
      try {
        const parsed = new URL(value);
        if (!parsed.protocol) {
          return 'Expected a valid URL';
        }
        return null;
      } catch {
        return 'Expected a valid URL';
      }
    }
  }
}

function checkRule(value: string, rule: EnvRule): string | null {
  if (typeof rule === 'function') {
    try {
      return rule(value) ? null : 'Failed custom validation predicate';
    } catch (err) {
      return err instanceof Error ? err.message : 'Failed custom validation predicate';
    }
  }
  return checkBuiltinType(value, rule);
}

/**
 * Validate `process.env` (and optionally a `.env` file) against a parsed
 * `.env.example` schema and custom rules.
 */
export function validateEnv(options: ValidateOptions = {}): ValidationResult {
  const cwd = options.cwd ?? process.cwd();
  const strict = options.strict ?? false;
  const examplePath = resolve(cwd, options.examplePath ?? '.env.example');

  if (!options.schema && !existsSync(examplePath)) {
    throw new Error(`Schema file not found: ${examplePath}`);
  }

  const schema = options.schema ?? parseSchemaFile(examplePath);

  let dotEnvVars: Record<string, string> = {};
  if (options.envPath !== undefined) {
    const resolvedEnvPath = resolve(cwd, options.envPath);
    if (!existsSync(resolvedEnvPath)) {
      throw new Error(`Environment file not found: ${resolvedEnvPath}`);
    }
    dotEnvVars = parseEnvFile(resolvedEnvPath);
  }

  // Merge: explicit options.env > process.env > provided .env file
  const actualEnv: Record<string, string | undefined> = { ...dotEnvVars };
  if (options.env !== undefined) {
    for (const [key, val] of Object.entries(options.env)) {
      actualEnv[key] = val;
    }
  } else {
    for (const [key, val] of Object.entries(process.env)) {
      if (val !== undefined) {
        actualEnv[key] = val;
      }
    }
  }

  const missing: string[] = [];
  const empty: string[] = [];
  const invalid: InvalidEnvEntry[] = [];
  const extra: string[] = [];

  const schemaKeys = new Set<string>();
  for (const entry of schema) {
    schemaKeys.add(entry.key);
    const val = actualEnv[entry.key];

    if (val === undefined) {
      if (entry.required) {
        missing.push(entry.key);
      }
      continue;
    }

    if (val.trim().length === 0) {
      if (entry.required) {
        empty.push(entry.key);
      }
      continue;
    }

    const rule = options.rules?.[entry.key];
    if (rule !== undefined) {
      const failureReason = checkRule(val, rule);
      if (failureReason !== null) {
        invalid.push({ key: entry.key, reason: failureReason });
      }
    }
  }

  // Also check any rules for keys not explicitly listed in .env.example
  if (options.rules) {
    for (const [key, rule] of Object.entries(options.rules)) {
      if (schemaKeys.has(key)) {
        continue;
      }
      schemaKeys.add(key);
      const val = actualEnv[key];
      if (val === undefined) {
        missing.push(key);
        continue;
      }
      if (val.trim().length === 0) {
        empty.push(key);
        continue;
      }
      const failureReason = checkRule(val, rule);
      if (failureReason !== null) {
        invalid.push({ key, reason: failureReason });
      }
    }
  }

  if (strict) {
    // Check undocumented keys from the provided .env file or explicit options.env
    const candidateSource = options.env !== undefined ? options.env : dotEnvVars;
    for (const key of Object.keys(candidateSource)) {
      if (!schemaKeys.has(key) && candidateSource[key] !== undefined) {
        extra.push(key);
      }
    }
  }

  const valid =
    missing.length === 0 && empty.length === 0 && invalid.length === 0 && extra.length === 0;

  return {
    valid,
    missing,
    empty,
    invalid,
    extra,
  };
}
