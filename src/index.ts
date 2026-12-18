import { type ReportOptions, formatReport } from './reporter.js';
import { type EnvRules, type ValidationResult, validateEnv } from './validator.js';

export {
  type EnvSchemaEntry,
  parseEnvContent,
  parseEnvFile,
  parseSchemaContent,
  parseSchemaFile,
} from './parser.js';
export { formatReport, printReport, type ReportOptions } from './reporter.js';
export {
  type EnvRule,
  type EnvRulePredicate,
  type EnvRules,
  type EnvRuleType,
  type InvalidEnvEntry,
  type ValidateOptions,
  type ValidationResult,
  validateEnv,
} from './validator.js';

export interface GuardOptions {
  examplePath?: string;
  envPath?: string;
  strict?: boolean;
  throwOnError?: boolean;
  rules?: EnvRules;
  cwd?: string;
  env?: Record<string, string | undefined>;
  report?: ReportOptions;
}

export class EnvGuardError extends Error {
  readonly result: ValidationResult;

  constructor(result: ValidationResult, message?: string) {
    super(message ?? formatReport(result, { color: false }));
    this.name = 'EnvGuardError';
    this.result = result;
  }
}

/**
 * Validate environment variables against `.env.example` and optional rules.
 * Throws `EnvGuardError` on failure by default (`throwOnError: true`).
 */
export function guardEnv(options: GuardOptions = {}): ValidationResult {
  const {
    examplePath = '.env.example',
    envPath,
    strict = false,
    throwOnError = true,
    rules,
    cwd,
    env,
  } = options;

  const result = validateEnv({
    examplePath,
    envPath,
    strict,
    rules,
    cwd,
    env,
  });

  if (!result.valid && throwOnError) {
    throw new EnvGuardError(result);
  }

  return result;
}
