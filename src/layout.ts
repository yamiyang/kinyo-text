export type Measure = (text: string) => number;
const Segmenter = typeof Intl.Segmenter === 'function' ? Intl.Segmenter : undefined;
let segmenter: Intl.Segmenter | undefined;

export function graphemes(text: string): string[] {
  if (/^[\x20-\x7e]*$/.test(text)) return text.split('');
  if (Segmenter) {
    segmenter ??= new Segmenter(undefined, { granularity: 'grapheme' });
    return Array.from(segmenter.segment(text), (item) => item.segment);
  }
  // Older engines: keep combining marks, common emoji sequences and flags together.
  const result: string[] = [];
  for (const ch of text) {
    const last = result[result.length - 1];
    if (
      last &&
      (/[\p{Mark}\p{Emoji_Modifier}\u200d\u{e0020}-\u{e007f}]/u.test(ch) ||
        last.endsWith('\u200d') ||
        (last === '\r' && ch === '\n') ||
        (/^\p{Regional_Indicator}$/u.test(last) && /\p{Regional_Indicator}/u.test(ch)))
    ) {
      result[result.length - 1] += ch;
    } else result.push(ch);
  }
  return result;
}

// Return the longest fitting prefix. Probe nearby breaks first for long paragraphs.
function fit(from: number, end: number, fits: (to: number) => boolean) {
  let lo = from,
    hi = Math.min(end, from + 8);
  while (fits(hi)) {
    if (hi === end) return end;
    lo = hi;
    hi = Math.min(end, from + (hi - from) * 2);
  }
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

export function ellipsize(text: string, width: number, measure: Measure, suffix = '…') {
  if (width <= 0) return '';
  if (measure(text) <= width) return text;
  if (measure(suffix) > width) return '';
  const units = graphemes(text);
  const n = fit(0, units.length, (i) => measure(units.slice(0, i).join('') + suffix) <= width);
  return units.slice(0, n).join('').trimEnd() + suffix;
}

export interface LayoutOptions {
  measure: Measure;
  width?: number;
  lineHeight?: number;
  paragraphGap?: number;
  wrap?: 'word' | 'grapheme' | 'code' | 'none';
  /** Substitute one glyph per cluster without changing source offsets. */
  mask?: string;
}
export interface TextLine {
  text: string;
  /** UTF-16 range in the original source, excluding hard breaks. */
  start: number;
  end: number;
  width: number;
  /** Top of the line box, relative to the paragraph. */
  y: number;
  xAt(offset: number): number;
  indexAt(x: number): number;
}
const opening = /^[（【「『《〈“‘〔［({\[]$/u;
const closing = /^[，。、！？：；…）》〉】」』”’〕］,.:;!?)}\]]$/u;
const word = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Number}_@'./-]/u;
function breakAt(chars: string[], start: number, limit: number, wrap: LayoutOptions['wrap']) {
  if (limit === chars.length || wrap === 'grapheme') return limit;
  for (let i = limit; i > start; i--) {
    const a = chars[i - 1],
      b = chars[i];
    if (wrap === 'code') {
      if (i - start < (limit - start) * 0.44) break;
      if (/[\s,(.:]/.test(a)) return i;
    } else if (!opening.test(a) && !closing.test(b) && !(word.test(a) && word.test(b))) return i;
  }
  return limit;
}

export function layoutText(source: string, options: LayoutOptions) {
  const { measure, width = Infinity, lineHeight = 20, paragraphGap = 0, wrap = 'word', mask } = options;
  const lines: TextLine[] = [];
  let y = 0,
    longest = 0;
  function paragraph(value: string, base: number) {
    const chars = graphemes(value);
    const offsets = [base];
    for (const ch of chars) offsets.push(offsets[offsets.length - 1] + ch.length);
    const display = mask === undefined ? value : mask.repeat(chars.length);
    const slice = (i: number, j: number) =>
      mask === undefined
        ? display.slice(offsets[i] - base, offsets[j] - base)
        : display.slice(i * mask.length, j * mask.length);
    let at = 0;
    do {
      const a = at;
      const limit =
        wrap === 'none' || !Number.isFinite(width)
          ? chars.length
          : Math.max(
              a + 1,
              fit(a, chars.length, (i) => measure(slice(a, i)) <= width)
            );
      const b = chars.length === 0 ? 0 : breakAt(chars, a, limit, mask === undefined ? wrap : 'grapheme');
      const text = slice(a, b);
      const size = measure(text);
      const advance = (i: number) => (i === a ? 0 : i === b ? size : measure(slice(a, i)));
      lines.push({
        text,
        start: offsets[a],
        end: offsets[b],
        y,
        width: size,
        xAt(offset) {
          if (offset <= offsets[a]) return 0;
          if (offset >= offsets[b]) return size;
          return advance(fit(a, b, (i) => offsets[i] <= offset));
        },
        indexAt(x) {
          if (x <= 0) return offsets[a];
          if (x >= size) return offsets[b];
          const left = fit(a, b, (i) => advance(i) <= x);
          return offsets[x < (advance(left) + advance(left + 1)) / 2 ? left : left + 1];
        },
      });
      longest = Math.max(longest, size);
      y += lineHeight;
      at = b;
      // When the word fits exactly, its separator is a soft break, like a newline.
      // Keep source offsets intact without turning a single space into a blank line.
      if (
        wrap === 'word' &&
        mask === undefined &&
        at === limit &&
        chars[at] === ' ' &&
        chars[at + 1] &&
        !/\s/.test(chars[at + 1]) &&
        !/\s/.test(chars[at - 1])
      )
        at++;
    } while (at < chars.length);
  }
  let start = 0;
  for (const br of source.matchAll(/\r\n?|\n/g)) {
    paragraph(source.slice(start, br.index), start);
    start = br.index! + br[0].length;
    y += paragraphGap;
  }
  paragraph(source.slice(start), start);
  const rowAt = (top: number) => fit(0, lines.length - 1, (i) => lines[i].y <= top);
  return {
    lines,
    rowAt,
    width: longest,
    height: y,
    lineHeight,
    /** A soft break has two visual positions for one UTF-16 offset. */
    caretAt(offset: number, preferredRow?: number) {
      const row =
        preferredRow !== undefined && lines[preferredRow]?.end === offset
          ? preferredRow
          : fit(0, lines.length - 1, (i) => lines[i].start <= offset);
      return { row, x: lines[row].xAt(offset), y: lines[row].y };
    },
    hitTest(x: number, y: number) {
      return lines[rowAt(y)].indexAt(x);
    },
  };
}
