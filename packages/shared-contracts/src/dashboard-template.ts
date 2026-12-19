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

function quoteAfter(text: string, index: number, quote: string): string {
  const character = text[index];
  if (quote !== '') {
    return character === quote && text[index - 1] !== '\\' ? '' : quote;
  }
  return character === '"' || character === "'" ? character : '';
}

function splitKey(text: string): { key: string; rest: string } | null {
  let quote = '';
  for (let index = 0; index < text.length; index += 1) {
    const wasQuoted = quote !== '';
    quote = quoteAfter(text, index, quote);
    if (wasQuoted || quote !== '' || text[index] !== ':') continue;
    const key = text.slice(0, index).trim();
    if (key === '') return null;
    return { key: unquote(key), rest: text.slice(index + 1).trim() };
  }
  return null;
}

function unquote(key: string): string {
  if (key.startsWith('"') && key.endsWith('"')) return JSON.parse(key) as string;
  if (key.startsWith("'") && key.endsWith("'")) return key.slice(1, -1).replaceAll("''", "'");
  return key;
}

function parseDoubleQuoted(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`Template YAML has an invalid quoted string: ${text}`);
  }
}

function parseSingleQuoted(text: string): string {
  if (!text.endsWith("'") || text.length < 2)
    throw new Error(`Template YAML has an unclosed quote: ${text}`);
  return text.slice(1, -1).replaceAll("''", "'");
}

function parseInlineJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`Template YAML has an invalid inline JSON value: ${text}`);
  }
}

function parseScalar(text: string): unknown {
  if (text === '') return null;
  if (text.startsWith('"')) return parseDoubleQuoted(text);
  if (text.startsWith("'")) return parseSingleQuoted(text);
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (text === 'null' || text === '~') return null;
  if (text.startsWith('[') || text.startsWith('{')) return parseInlineJson(text);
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

type MappingPairStep = { stop: true } | { stop: false; pair: { key: string; rest: string } };

function nextMappingPair(
  line: Line,
  indent: number,
  result: Record<string, unknown>,
): MappingPairStep {
  if (line.indent < indent) return { stop: true };
  if (line.indent > indent)
    throw new Error(`Template YAML has an unexpected indent at: ${line.text}`);
  if (line.text.startsWith('- ')) return { stop: true };
  const pair = splitKey(line.text);
  if (pair === null) throw new Error(`Template YAML expects key: value, got: ${line.text}`);
  if (Object.hasOwn(result, pair.key)) throw new Error(`Template YAML repeats key: ${pair.key}`);
  return { stop: false, pair };
}

function mappingValue(
  lines: readonly Line[],
  index: number,
  indent: number,
  pair: { key: string; rest: string },
): { value: unknown; next: number } {
  if (pair.rest !== '') {
    return { value: parseScalar(pair.rest), next: index + 1 };
  }
  const next = lines[index + 1];
  if (next !== undefined && next.indent > indent) return parseBlock(lines, index + 1);
  return { value: null, next: index + 1 };
}

function parseMapping(
  lines: readonly Line[],
  start: number,
  indent: number,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  let index = start;
  while (index < lines.length) {
    const step = nextMappingPair(lines[index] as Line, indent, result);
    if (step.stop) break;
    const parsed = mappingValue(lines, index, indent, step.pair);
    result[step.pair.key] = parsed.value;
    index = parsed.next;
  }
  return result;
}

function parseEmptySequenceItem(
  lines: readonly Line[],
  index: number,
  indent: number,
): { value: unknown; next: number } {
  const next = lines[index + 1];
  if (next === undefined || next.indent <= indent)
    throw new Error('Template YAML has an empty sequence item');
  return parseBlock(lines, index + 1);
}

function parseItemPair(
  lines: readonly Line[],
  index: number,
  parentIndent: number,
  pair: { key: string; rest: string },
  item: Record<string, unknown>,
): number {
  if (pair.rest !== '') {
    item[pair.key] = parseScalar(pair.rest);
    return index + 1;
  }
  const next = lines[index + 1];
  if (next !== undefined && next.indent > parentIndent) {
    const nested = parseBlock(lines, index + 1);
    item[pair.key] = nested.value;
    return nested.next;
  }
  item[pair.key] = null;
  return index + 1;
}

function continuationPair(
  line: Line,
  item: Record<string, unknown>,
): { key: string; rest: string } {
  const pair = splitKey(line.text);
  if (pair === null) {
    throw new Error(`Template YAML expects key: value, got: ${line.text}`);
  }
  if (Object.hasOwn(item, pair.key)) {
    throw new Error(`Template YAML repeats key: ${pair.key}`);
  }
  return pair;
}

function parseSequenceItem(
  lines: readonly Line[],
  start: number,
  indent: number,
  rest: string,
): { value: unknown; next: number } {
  const pair = splitKey(rest);
  if (pair === null) return { value: parseScalar(rest), next: start + 1 };
  const item: Record<string, unknown> = {};
  let index = parseItemPair(lines, start, indent, pair, item);
  while (index < lines.length && (lines[index] as Line).indent > indent) {
    const continuation = lines[index] as Line;
    if (continuation.text.startsWith('- ')) break;
    const pairForLine = continuationPair(continuation, item);
    index = parseItemPair(lines, index, continuation.indent, pairForLine, item);
  }
  return { value: item, next: index };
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
    const parsed =
      rest === ''
        ? parseEmptySequenceItem(lines, index, indent)
        : parseSequenceItem(lines, index, indent, rest);
    result.push(parsed.value);
    index = parsed.next;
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
