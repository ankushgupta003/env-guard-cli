import process from 'node:process';
import * as util from 'node:util';
import type { ValidationResult } from './validator.js';

export interface ReportOptions {
  color?: boolean;
  stream?: NodeJS.WriteStream;
}

type StyleTextFn = (
  format: string | readonly string[],
  text: string,
  options?: { validateStream?: boolean },
) => string;

function getStyleText(): StyleTextFn | undefined {
  const candidate = (util as { styleText?: unknown }).styleText;
  return typeof candidate === 'function' ? (candidate as StyleTextFn) : undefined;
}

function paint(format: string | readonly string[], text: string, useColor: boolean): string {
  if (!useColor) {
    return text;
  }
  const styleTextFn = getStyleText();
  if (!styleTextFn) {
    return text;
  }
  try {
    return styleTextFn(format, text, { validateStream: false });
  } catch {
    return text;
  }
}

function shouldUseColor(options: ReportOptions): boolean {
  if (options.color !== undefined) {
    return options.color;
  }
  if (process.env.NO_COLOR !== undefined) {
    return false;
  }
  if (process.env.FORCE_COLOR !== undefined && process.env.FORCE_COLOR !== '0') {
    return true;
  }
  const stream = options.stream ?? process.stdout;
  return Boolean(stream.isTTY);
}

/**
 * Format a concise, color-coded diff report for a ValidationResult.
 * Never prints actual environment variable values — only key names and reasons.
 */
export function formatReport(result: ValidationResult, options: ReportOptions = {}): string {
  const useColor = shouldUseColor(options);

  if (result.valid) {
    return `${paint('green', '✓', useColor)} ${paint('bold', 'Environment variables valid', useColor)}`;
  }

  const totalIssues =
    result.missing.length + result.empty.length + result.invalid.length + result.extra.length;

  const lines: string[] = [
    `${paint('red', '✗', useColor)} ${paint(['red', 'bold'], `Environment validation failed (${totalIssues} issue${totalIssues === 1 ? '' : 's'})`, useColor)}`,
  ];

  for (const key of result.missing) {
    lines.push(
      `  ${paint('red', '-', useColor)} ${paint(['red', 'bold'], key, useColor)}  missing required variable`,
    );
  }

  for (const key of result.empty) {
    lines.push(
      `  ${paint('red', '-', useColor)} ${paint(['red', 'bold'], key, useColor)}  present but empty`,
    );
  }

  for (const entry of result.invalid) {
    lines.push(
      `  ${paint('red', '!', useColor)} ${paint(['red', 'bold'], entry.key, useColor)}  ${entry.reason}`,
    );
  }

  for (const key of result.extra) {
    lines.push(
      `  ${paint('yellow', '+', useColor)} ${paint(['yellow', 'bold'], key, useColor)}  extra variable not in schema`,
    );
  }

  return lines.join('\n');
}

/**
 * Print the formatted validation report to stdout (on success) or stderr (on failure).
 */
export function printReport(result: ValidationResult, options: ReportOptions = {}): void {
  const targetStream = options.stream ?? (result.valid ? process.stdout : process.stderr);
  const output = formatReport(result, { ...options, stream: targetStream });
  targetStream.write(`${output}\n`);
}
