import { readFileSync } from 'node:fs';

export interface EnvSchemaEntry {
  key: string;
  required: boolean;
  exampleValue: string;
  line: number;
}

const VALID_KEY_RE = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const OPTIONAL_TAG_RE = /#\s*optional\b/i;

function normalizeLineEndings(input: string): string {
  const withoutBom = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  return withoutBom.replace(/\r\n?/g, '\n');
}

function unescapeDoubleQuoted(raw: string): string {
  let result = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      switch (next) {
        case 'n':
          result += '\n';
          i++;
          break;
        case 'r':
          result += '\r';
          i++;
          break;
        case 't':
          result += '\t';
          i++;
          break;
        case '"':
          result += '"';
          i++;
          break;
        case '\\':
          result += '\\';
          i++;
          break;
        default:
          result += ch;
          break;
      }
    } else {
      result += ch;
    }
  }
  return result;
}

interface ParsedLine {
  key: string;
  value: string;
  inlineComment: string;
  line: number;
}

function parseKeyValueLine(rawLine: string, lineNumber: number): ParsedLine | null {
  const trimmed = rawLine.trimStart();
  if (trimmed.length === 0 || trimmed.startsWith('#')) {
    return null;
  }

  const eqIndex = trimmed.indexOf('=');
  if (eqIndex === -1) {
    return null;
  }

  let rawKey = trimmed.slice(0, eqIndex).trim();
  if (rawKey.startsWith('export ') || rawKey.startsWith('export\t')) {
    rawKey = rawKey.slice(6).trim();
  }

  if (!VALID_KEY_RE.test(rawKey)) {
    return null;
  }

  const afterEq = trimmed.slice(eqIndex + 1);
  const valStartTrimmed = afterEq.trimStart();
  const hadSpaceAfterEq = valStartTrimmed.length < afterEq.length;

  let value = '';
  let inlineComment = '';

  const firstChar = valStartTrimmed[0];
  if (firstChar === '"' || firstChar === "'") {
    const quote = firstChar;
    let i = 1;
    let closed = false;

    while (i < valStartTrimmed.length) {
      const ch = valStartTrimmed[i];
      if (quote === '"' && ch === '\\' && i + 1 < valStartTrimmed.length) {
        i += 2;
        continue;
      }
      if (ch === quote) {
        closed = true;
        break;
      }
      i++;
    }

    const inner = valStartTrimmed.slice(1, i);
    value = quote === '"' ? unescapeDoubleQuoted(inner) : inner;

    if (closed) {
      const trailing = valStartTrimmed.slice(i + 1).trimStart();
      if (trailing.startsWith('#')) {
        inlineComment = trailing;
      }
    }
  } else {
    // Unquoted value: strip inline comment when '#' is preceded by whitespace
    let commentStart = -1;
    let prevWasSpace = hadSpaceAfterEq;

    for (let i = 0; i < valStartTrimmed.length; i++) {
      const ch = valStartTrimmed[i];
      if (ch === '#' && prevWasSpace) {
        commentStart = i;
        break;
      }
      prevWasSpace = ch === ' ' || ch === '\t';
    }

    if (commentStart !== -1) {
      value = valStartTrimmed.slice(0, commentStart).trim();
      inlineComment = valStartTrimmed.slice(commentStart).trim();
    } else {
      value = valStartTrimmed.trim();
    }
  }

  return {
    key: rawKey,
    value,
    inlineComment,
    line: lineNumber,
  };
}

/**
 * Parse `.env` content line by line into a key-value record.
 */
export function parseEnvContent(content: string): Record<string, string> {
  const lines = normalizeLineEndings(content).split('\n');
  const result: Record<string, string> = {};

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    if (rawLine === undefined) {
      continue;
    }
    const parsed = parseKeyValueLine(rawLine, i + 1);
    if (parsed) {
      result[parsed.key] = parsed.value;
    }
  }

  return result;
}

/**
 * Read and parse a `.env` file from disk.
 */
export function parseEnvFile(filePath: string): Record<string, string> {
  const content = readFileSync(filePath, 'utf8');
  return parseEnvContent(content);
}

/**
 * Parse `.env.example` content line by line into structured schema entries.
 * Marks a key as optional if its line or the comment line immediately above it
 * contains `# optional` (case-insensitive).
 */
export function parseSchemaContent(content: string): EnvSchemaEntry[] {
  const lines = normalizeLineEndings(content).split('\n');
  const byKey = new Map<string, EnvSchemaEntry>();
  let previousCommentLine: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    if (rawLine === undefined) {
      continue;
    }
    const trimmed = rawLine.trim();

    if (trimmed.length === 0) {
      previousCommentLine = null;
      continue;
    }

    if (trimmed.startsWith('#')) {
      previousCommentLine = trimmed;
      continue;
    }

    const parsed = parseKeyValueLine(rawLine, i + 1);
    if (parsed) {
      const isOptional =
        OPTIONAL_TAG_RE.test(parsed.inlineComment) ||
        (previousCommentLine !== null && OPTIONAL_TAG_RE.test(previousCommentLine));

      byKey.set(parsed.key, {
        key: parsed.key,
        required: !isOptional,
        exampleValue: parsed.value,
        line: parsed.line,
      });
    }

    previousCommentLine = null;
  }

  return Array.from(byKey.values());
}

/**
 * Read and parse a `.env.example` schema file from disk.
 */
export function parseSchemaFile(filePath: string): EnvSchemaEntry[] {
  const content = readFileSync(filePath, 'utf8');
  return parseSchemaContent(content);
}
