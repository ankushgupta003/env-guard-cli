#!/usr/bin/env node
import process from 'node:process';
import { parseArgs } from 'node:util';
import { printReport } from './reporter.js';
import { validateEnv } from './validator.js';

function printHelp(): void {
  const helpText = `env-guard - Zero-dependency environment variable validator

Usage:
  env-guard [options]

Options:
      --example <path>  Path to .env.example schema file (default: .env.example)
      --env <path>      Path to .env file to validate alongside process.env
      --strict          Flag undocumented variables not present in .env.example
  -h, --help            Show this help message
`;
  process.stdout.write(helpText);
}

function runCli(): number {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: process.argv.slice(2),
      allowPositionals: false,
      options: {
        example: { type: 'string' },
        env: { type: 'string' },
        strict: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
  } catch (err) {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  }

  const values = parsed.values;

  if (values.help) {
    printHelp();
    return 0;
  }

  try {
    const result = validateEnv({
      examplePath: typeof values.example === 'string' ? values.example : '.env.example',
      envPath: typeof values.env === 'string' ? values.env : undefined,
      strict: Boolean(values.strict),
    });

    printReport(result);
    return result.valid ? 0 : 1;
  } catch (err) {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  }
}

process.exitCode = runCli();
