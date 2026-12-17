/**
 * The repository's text must be UTF-8, and this is what proves it.
 *
 * A lossy write — and on Windows PowerShell 5.1 the default for `Out-File`, `>` and
 * `Set-Content` is the system codepage, not UTF-8 — does not throw. It writes the file
 * happily, replaces every character it cannot encode with U+FFFD, and produces
 * something that still parses, still lints, still passes every test, and reads as
 * slightly off. The damage is confined to prose in practice, which is exactly why
 * nothing noticed: `.github/workflows/unified-ci.yml` had **eleven** of them committed
 * across eight comments, and `apps/api/src/index.test.ts` had one, for as long as the
 * file has been on disk.
 *
 * Nothing else in the gate chain catches this. Prettier reformats; it does not repair
 * mangled bytes. ESLint parses; the comment is still a comment. `tsc` reads tokens and
 * never sees prose. The tests assert behaviour and cannot see an em-dash that became a replacement character. So a check that cannot fail sits over a class of silent corruption.
 *
 * **What this deliberately does not do.** It does not require ASCII, and it must not:
 * this repository writes em-dashes, ellipses and typographic quotes in prose on
 * purpose, and a rule that flagged non-ASCII would fail on the very characters it is
 * protecting. The test asserts that a real `—` and a real `…` are *not* flagged,
 * because a detector that flags them would be removed rather than narrowed.
 *
 * The signal was originally one code point, U+FFFD. It is now three, because a second
 * lossy path leaves a different mark: a UTF-8 file decoded as Windows-1252 and written
 * back as UTF-8 contains no replacement characters at all — it contains U+00E2 U+20AC
 * where an em-dash was, and that is just as wrong and just as invisible. A byte-order
 * mark is the third: never an author's intent in a UTF-8 text file, and it makes the
 * first byte of a file differ between a checkout and a tool that rewrites it.
 *
 * **This module does not contain a literal U+FFFD, a literal marker sequence or a
 * literal BOM, and neither does its test.** That is not incidental tidiness: the gate
 * scans untracked files as well as tracked ones, so it reads this file, and a literal
 * here would make the gate fail on its own detector. The constants are escapes, and the
 * test builds its inputs the same way. A gate that cannot be applied to itself is a gate
 * with a permanent exemption.
 */

/**
 * The one code point this module is about.
 *
 * Written as an escape, never as the character. The gate reads this file — it scans
 * untracked files precisely so a new one is covered before it is committed — and a
 * literal here would make the gate fail on its own detector.
 */
export const REPLACEMENT_CHARACTER = '\uFFFD';

/**
 * The byte-order mark, written as an escape for the same reason as the code point above:
 * the gate reads this file and a literal here would make it fail on its own detector.
 */
export const BYTE_ORDER_MARK = '\uFEFF';

/**
 * The three sequences a UTF-8 document leaves behind when it is decoded as Windows-1252
 * and then written back as UTF-8 — the second lossy path this gate has to catch. A
 * replacement character means the bytes could not be decoded at all; these mean they were
 * decoded *confidently into the wrong characters*, which renders as plausible-looking
 * Latin-1 text and survives every review that is not looking for it.
 *
 * A real em-dash is `E2 80 94`; decoded as Windows-1252 that is U+00E2 U+20AC and the
 * fourth glyph varies with the character, so the shape is always U+00E2 as a lead.
 * U+00C3 and U+00C2 are Latin-1 characters on their own: U+00C3 followed by U+2014 is a
 * multiplication sign, U+00C3 followed by U+00A9 is a lowercase e-acute, and U+00C2
 * followed by a space is a no-break space. The detector flags those prefixes rather than
 * every complete pair, because the third character varies and a closed list of pairs would
 * miss the next one.
 *
 * Each entry is written with escapes. A literal here would make this module fail the gate
 * it defines, and the tree scan deliberately includes untracked files — which this file is
 * until it is committed.
 *
 * @type {ReadonlyArray<{ sequence: string, example: string }>}
 */
export const MOJIBAKE_MARKERS = Object.freeze([
  { sequence: '\u00e2\u20ac', example: 'an em-dash or an ellipsis' },
  { sequence: '\u00c3', example: 'a Latin-1 character such as an accent or a multiplication sign' },
  { sequence: '\u00c2', example: 'a no-break space or a typographic quote' },
]);

/** How much of a file to sniff when deciding whether it is text at all. */
const SNIFF_BYTES = 8_192;

/**
 * Whether a buffer looks like text, by the standard heuristic: binary content has NUL
 * bytes near the start, prose does not. Used to skip images and archives in the
 * committed-tree scan, where decoding as UTF-8 would manufacture replacement
 * characters out of arbitrary bytes and produce findings nobody could act on.
 *
 * @param {Buffer} buffer
 * @returns {boolean}
 */
export function looksLikeText(buffer) {
  return !buffer.subarray(0, SNIFF_BYTES).includes(0);
}

/**
 * Every replacement character in a string, with enough context to find it.
 *
 * The `context` is trimmed and length-bounded deliberately: a finding has to be
 * actionable, and a gate that dumps whole files into a pull request comment is a gate
 * nobody reads.
 *
 * @param {string} text
 * @returns {Array<{ line: number, column: number, context: string }>}
 */
export function findReplacementChars(text) {
  /** @type {Array<{ line: number, column: number, context: string }>} */
  const found = [];
  let index = text.indexOf(REPLACEMENT_CHARACTER);
  while (index !== -1) {
    const before = text.slice(0, index);
    const line = before.split('\n').length;
    const column = index - (before.lastIndexOf('\n') + 1) + 1;
    found.push({ line, column, context: contextAround(text, index) });
    index = text.indexOf(REPLACEMENT_CHARACTER, index + 1);
  }
  return found;
}

/**
 * Every piece of damage in a string: a replacement character, a byte-order mark, or one
 * of the Windows-1252 markers above, each with the line, column and a short quote.
 *
 * The three are one finding type on purpose. They have one cause — a file that was not
 * read and written as UTF-8 — and one fix, so a reader should see one list rather than
 * learn three vocabulary words for the same mistake.
 *
 * @param {string} text
 * @returns {Array<{ line: number, column: number, context: string, reason: string }>}
 */
export function findEncodingDamage(text) {
  /** @type {Array<{ index: number, reason: string }>} */
  const hits = [];
  let replacement = text.indexOf(REPLACEMENT_CHARACTER);
  while (replacement !== -1) {
    hits.push({ index: replacement, reason: 'a U+FFFD replacement character (undecodable bytes)' });
    replacement = text.indexOf(REPLACEMENT_CHARACTER, replacement + 1);
  }
  let bom = text.indexOf(BYTE_ORDER_MARK);
  while (bom !== -1) {
    hits.push({ index: bom, reason: 'a byte-order mark' });
    bom = text.indexOf(BYTE_ORDER_MARK, bom + 1);
  }
  for (const marker of MOJIBAKE_MARKERS) {
    let at = text.indexOf(marker.sequence);
    while (at !== -1) {
      hits.push({ index: at, reason: `a Windows-1252 decoding of ${marker.example}` });
      at = text.indexOf(marker.sequence, at + marker.sequence.length);
    }
  }
  return hits
    .sort((left, right) => left.index - right.index)
    .map(({ index, reason }) => {
      const before = text.slice(0, index);
      return {
        line: before.split('\n').length,
        column: index - (before.lastIndexOf('\n') + 1) + 1,
        context: contextAround(text, index),
        reason,
      };
    });
}

/** How much of the offending line a finding quotes. */
const CONTEXT_WIDTH = 100;

/**
 * A short window of the line *around* a character, for a failure message.
 *
 * Centred on the character rather than taken from the start of the line, which is the
 * version this replaced and the version that was wrong: on a long line it could quote
 * 97 characters and omit the very damage it was reporting, so the finding pointed at a
 * place with nothing wrong in it. A truncated context is only useful if what was cut is
 * on the far side of the thing being reported.
 *
 * @param {string} text
 * @param {number} index
 * @returns {string}
 */
function contextAround(text, index) {
  const start = text.lastIndexOf('\n', index) + 1;
  const end = text.indexOf('\n', index);
  const line = text.slice(start, end === -1 ? text.length : end);
  const at = index - start;
  if (line.length <= CONTEXT_WIDTH) return line.trim();

  const half = Math.floor(CONTEXT_WIDTH / 2);
  const from = Math.max(0, at - half);
  const to = Math.min(line.length, from + CONTEXT_WIDTH);
  return [from > 0 ? '…' : '', line.slice(from, to).trim(), to < line.length ? '…' : ''].join('');
}

/**
 * The problems with one file's text, phrased so the fix is obvious.
 *
 * The cause is named in the message because the fix is not guessable: a reader who has
 * never hit a lossy write will assume the character is a font or a terminal artifact and
 * will dismiss the finding, which is how it survived the first time.
 *
 * @param {string} file
 * @param {string} text
 * @returns {string[]}
 */
export function encodingProblems(file, text) {
  const found = findEncodingDamage(text);
  if (found.length === 0) return [];
  const where = found
    .slice(0, 5)
    .map(
      (hit) => `line ${String(hit.line)} col ${String(hit.column)}: ${hit.reason}; ${hit.context}`,
    )
    .join('; ');
  const more = found.length > 5 ? ` (+${String(found.length - 5)} more)` : '';
  return [
    `${file}: ${String(found.length)} character(s) left by a lossy encoding — U+FFFD means ` +
      `undecodable bytes, and a Windows-1252 prefix (U+00E2 U+20AC, U+00C3, U+00C2) means ` +
      `UTF-8 decoded and rewritten as the wrong characters. Nothing in the gate chain sees ` +
      `prose: prettier reformats, eslint parses, tests assert behaviour. Restore the ` +
      `intended characters, write UTF-8 with no byte-order mark, or build a fixture from an ` +
      `escape rather than a literal (${where}${more}).`,
  ];
}
