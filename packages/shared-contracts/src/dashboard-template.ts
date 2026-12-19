import { DashboardBodySchema, type DashboardBody } from './schemas/dashboard.js';

/**
 * The small, documented YAML subset a dashboard template uses.
 *
 * The templates are files a person edits, so they are block YAML rather than JSON with a
 * `.yaml` name. Rather than pull a parser dependency into the contract package for five
 * fields, this reader accepts exactly the shape the gallery uses and refuses anything else:
 * comments, indentation-nested mappings and sequences, `key: value` items in a sequence,
 * quoted or plain scalars, and inline JSON for a widget's `config`. A tab, a duplicate key,
 * an indented line that fits nowhere, or a line that is not `key: value` is an error, not
 * a silent drop.
 */
interface Line {
  indent: number;
  text: string;
}

function tokenise(source: string): Line[] {
  const lines: Line[] = [];
  for (const raw of source.replaceAll('\r\n', '\n').split('\n')) {
    if (raw.trim() === '' || raw.trimStart().startsWith('#')) continue;
    const leading = raw.slice(0, raw.length - raw.trimStart().length);
    if (leading.includes('\t')) throw new Error('Template YAML indentation cannot contain tabs');
    const text = raw.trim();
    lines.push({ indent: leading.length, text });
  }
  return lines;
}

function splitKey(text: string): { key: string; rest: string } | null {
  let quote = '';
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quote !== '') {
      if (character === quote && text[index - 1] !== '\\') quote = '';
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === ':') {
      const key = text.slice(0, index).trim();
      if (key === '') return null;
      return { key: unquote(key), rest: text.slice(index + 1).trim() };
    }
  }
  return null;
}

function unquote(key: string): string {
  if (key.startsWith('"') && key.endsWith('"')) return JSON.parse(key) as string;
  if (key.startsWith("'") && key.endsWith("'")) return key.slice(1, -1).replaceAll("''", "'");
  return key;
}

function parseScalar(text: string): unknown {
  if (text === '') return null;
  if (text.startsWith('"')) {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new Error(`Template YAML has an invalid quoted string: ${text}`);
    }
  }
  if (text.startsWith("'")) {
    if (!text.endsWith("'") || text.length < 2)
      throw new Error(`Template YAML has an unclosed quote: ${text}`);
    return text.slice(1, -1).replaceAll("''", "'");
  }
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (text === 'null' || text === '~') return null;
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new Error(`Template YAML has an invalid inline JSON value: ${text}`);
    }
  }
  if (isNumeric(text)) return Number(text);
  return text;
}

function isNumeric(text: string): boolean {
  const unsigned = text.startsWith('-') ? text.slice(1) : text;
  if (unsigned === '' || unsigned.includes('--')) return false;
  const parts = unsigned.split('.');
  if (parts.length > 2) return false;
  const [whole, fraction] = parts;
  if (whole === undefined || !/^[0-9]+$/u.test(whole)) return false;
  if (fraction !== undefined && !/^[0-9]+$/u.test(fraction)) return false;
  return true;
}

function parseBlock(lines: readonly Line[], start: number): { value: unknown; next: number } {
  const first = lines[start];
  if (first === undefined) throw new Error('Template YAML is empty');
  if (first.text.startsWith('- ')) return parseSequence(lines, start, first.indent);
  return {
    value: parseMapping(lines, start, first.indent),
    next: mappingEnd(lines, start, first.indent),
  };
}

function mappingEnd(lines: readonly Line[], start: number, indent: number): number {
  let index = start;
  while (index < lines.length && (lines[index] as Line).indent >= indent) index += 1;
  return index;
}

function parseMapping(
  lines: readonly Line[],
  start: number,
  indent: number,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  let index = start;
  while (index < lines.length) {
    const line = lines[index] as Line;
    if (line.indent < indent) break;
    if (line.indent > indent)
      throw new Error(`Template YAML has an unexpected indent at: ${line.text}`);
    if (line.text.startsWith('- ')) break;
    const pair = splitKey(line.text);
    if (pair === null) throw new Error(`Template YAML expects key: value, got: ${line.text}`);
    if (Object.hasOwn(result, pair.key)) throw new Error(`Template YAML repeats key: ${pair.key}`);
    if (pair.rest !== '') {
      result[pair.key] = parseScalar(pair.rest);
      index += 1;
      continue;
    }
    const next = lines[index + 1];
    if (next !== undefined && next.indent > indent) {
      const parsed = parseBlock(lines, index + 1);
      result[pair.key] = parsed.value;
      index = parsed.next;
    } else {
      result[pair.key] = null;
      index += 1;
    }
  }
  return result;
}

function parseSequence(
  lines: readonly Line[],
  start: number,
  indent: number,
): { value: unknown[]; next: number } {
  const result: unknown[] = [];
  let index = start;
  while (index < lines.length) {
    const line = lines[index] as Line;
    if (line.indent !== indent || !line.text.startsWith('- ')) break;
    const rest = line.text.slice(2).trim();
    if (rest === '') {
      const next = lines[index + 1];
      if (next === undefined || next.indent <= indent)
        throw new Error('Template YAML has an empty sequence item');
      const parsed = parseBlock(lines, index + 1);
      result.push(parsed.value);
      index = parsed.next;
      continue;
    }
    const pair = splitKey(rest);
    if (pair === null) {
      result.push(parseScalar(rest));
      index += 1;
      continue;
    }
    const item: Record<string, unknown> = {};
    if (pair.rest !== '') item[pair.key] = parseScalar(pair.rest);
    else {
      const next = lines[index + 1];
      if (next !== undefined && next.indent > indent) {
        const nested = parseBlock(lines, index + 1);
        item[pair.key] = nested.value;
        index = nested.next - 1;
      } else item[pair.key] = null;
    }
    index += 1;
    while (index < lines.length && (lines[index] as Line).indent > indent) {
      const continuation = lines[index] as Line;
      if (continuation.text.startsWith('- ')) break;
      const continuationPair = splitKey(continuation.text);
      if (continuationPair === null) {
        throw new Error(`Template YAML expects key: value, got: ${continuation.text}`);
      }
      if (Object.hasOwn(item, continuationPair.key)) {
        throw new Error(`Template YAML repeats key: ${continuationPair.key}`);
      }
      if (continuationPair.rest !== '') {
        item[continuationPair.key] = parseScalar(continuationPair.rest);
        index += 1;
      } else {
        const nestedNext = lines[index + 1];
        if (nestedNext !== undefined && nestedNext.indent > continuation.indent) {
          const nested = parseBlock(lines, index + 1);
          item[continuationPair.key] = nested.value;
          index = nested.next;
        } else {
          item[continuationPair.key] = null;
          index += 1;
        }
      }
    }
    result.push(item);
  }
  return { value: result, next: index };
}

export function parseTemplateYaml(source: string): unknown {
  const lines = tokenise(source);
  if (lines.length === 0) throw new Error('Template YAML is empty');
  const parsed = parseBlock(lines, 0);
  if (parsed.next < lines.length) {
    throw new Error(`Template YAML has an unexpected line: ${lines[parsed.next]?.text ?? ''}`);
  }
  return parsed.value;
}

export function parseDashboardTemplate(source: string): DashboardBody {
  const parsed = parseTemplateYaml(source);
  const body = DashboardBodySchema.safeParse(parsed);
  if (!body.success) {
    const issues = body.error.issues
      .map((issue) => `${issue.path.join('.') || 'template'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Dashboard template does not match DashboardBodySchema: ${issues}`);
  }
  return body.data;
}
