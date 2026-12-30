const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  layoutText,
  graphemes,
  ellipsize,
  metrics,
  clearMetrics,
  brushLabel,
  brushMeasure,
  drawRuns,
  drawParagraph,
} = require('../dist');
const measure = (s) => graphemes(s).length * 10;
const layout = (source, width, opts = {}) => layoutText(source, { measure, width, ...opts });
const rows = (s, w, opts) => layout(s, w, opts).lines.map((l) => l.text);

test('keeps whole words and wraps long tokens without losing characters', () => {
  assert.deepEqual(rows('one two', 50), ['one ', 'two']);
  assert.deepEqual(rows('abcdefgh', 30), ['abc', 'def', 'gh']);
  assert.deepEqual(rows('abcd', 0), ['a', 'b', 'c', 'd']);
  assert.deepEqual(rows('abc.defghi', 60, { wrap: 'code' }), ['abc.', 'defghi']);
});
test('moves Chinese opening and closing punctuation with adjacent characters', () => {
  assert.deepEqual(rows('你好，世界', 20), ['你', '好，', '世界']);
  assert.deepEqual(rows('看《新书》', 20), ['看', '《新', '书》']);
});
test('keeps blank lines and original CRLF offsets, including trailing newline', () => {
  const box = layout('A\r\n\nB\n', 90, { lineHeight: 17, paragraphGap: 3 });
  assert.deepEqual(
    box.lines.map((l) => [l.start, l.end, l.y]),
    [
      [0, 1, 0],
      [3, 3, 20],
      [4, 5, 40],
      [6, 6, 60],
    ]
  );
  assert.equal(box.height, 77);
  assert.equal(box.hitTest(9, 29), 3);
  assert.deepEqual(box.caretAt(2), { row: 0, x: 10, y: 0 });
});
test('combining marks, flags and joined emoji have one caret stop each', () => {
  const s = 'e\u0301👩🏾‍💻🇨🇳';
  const box = layout(s, 20);
  assert.deepEqual(
    box.lines.map((l) => l.text),
    ['e\u0301👩🏾‍💻', '🇨🇳']
  );
  assert.equal(box.hitTest(14, 0), 2);
  assert.equal(box.hitTest(16, 0), s.length - 4);
  assert.equal(box.hitTest(100, 200), s.length);
  assert.equal(box.caretAt(3).x, 10);
  assert.deepEqual(box.caretAt(s.length - 4), { row: 1, x: 0, y: 20 });
});
test('masked input preserves UTF-16 offsets without measuring the secret', () => {
  const box = layout('👩‍🚀x', 15, {
    mask: '•',
    wrap: 'none',
    measure: (s) => {
      assert.match(s, /^•*$/);
      return measure(s);
    },
  });
  assert.equal(box.lines[0].text, '••');
  assert.equal(box.hitTest(11, 0), 5);
});
test('ellipsis respects grapheme boundaries and the available width', () => {
  assert.equal(ellipsize('👩‍🚀xy', 20, measure), '👩‍🚀…');
  assert.equal(ellipsize('xy', 9, measure), '');
  assert.equal(ellipsize('xy', 20, measure), 'xy');
});
test('advances use shaped prefixes, not sums of individual glyphs', () => {
  const box = layout('AVA', 18, { measure: (s) => (s === 'AV' ? 17 : measure(s)) });
  assert.equal(box.lines[0].width, 17);
  assert.equal(box.lines[0].indexAt(14), 2);
});
function mock() {
  const stack = [];
  return {
    font: '10px sans-serif',
    calls: 0,
    draws: [],
    measureText(s) {
      this.calls++;
      return { width: (measure(s) * parseFloat(this.font)) / 10 };
    },
    save() {
      stack.push({
        font: this.font,
        textAlign: this.textAlign,
        textBaseline: this.textBaseline,
        fillStyle: this.fillStyle,
      });
    },
    restore() {
      Object.assign(this, stack.pop());
    },
    fillText(...args) {
      this.draws.push(args);
    },
  };
}
test('metrics are bounded, font-specific, per context and invalidatable', () => {
  const c = mock(),
    other = mock();
  metrics(c, 'X');
  metrics(c, 'X');
  metrics(other, 'X');
  assert.equal(c.calls, 1);
  assert.equal(other.calls, 1);
  c.font = '20px serif';
  assert.equal(metrics(c, 'X').width, 20);
  clearMetrics(c);
  metrics(c, 'X');
  assert.equal(c.calls, 3);
  for (let i = 0; i < 1024; i++) metrics(c, String(i));
  metrics(c, 'X');
  assert.equal(c.calls, 1028);
});
test('brush labels use logical pixels and never squeeze text with maxWidth', () => {
  const ctx = mock(),
    b = { ctx };
  assert.equal(brushMeasure(b, 2, '10pr serif')('ab'), 20);
  assert.equal(brushLabel(b, 2, 'abc', [5, 9, 20], { font: '10pr serif' }), 20);
  assert.deepEqual(ctx.draws, [['a…', 10, 18]]);
  assert.equal(ctx.font, '10px sans-serif');
});
test('mixed styles and paragraphs restore the callers drawing state', () => {
  const c = mock();
  drawRuns(
    c,
    [
      { text: 'a', font: '20px serif', gap: 5 },
      { text: 'b', dy: 2 },
    ],
    1,
    4
  );
  drawParagraph(c, layout('xy', 10), 0, 30);
  assert.deepEqual(c.draws, [
    ['a', 1, 4],
    ['b', 26, 6],
    ['x', 0, 40],
    ['y', 0, 60],
  ]);
  assert.equal(c.font, '10px sans-serif');
});

test('a full line consumes one word separator without creating an empty row', () => {
  const box = layout('hello world', 50);
  assert.deepEqual(
    box.lines.map((l) => [l.text, l.start, l.end]),
    [
      ['hello', 0, 5],
      ['world', 6, 11],
    ]
  );
  assert.equal(box.hitTest(0, 20), 6);
  assert.equal(box.caretAt(5).x, 50);
  assert.deepEqual(rows('a café', 50), ['a ', 'café']);
});

test('a click at a soft break can keep the caret on either visual line', () => {
  const box = layout('甲乙丙丁', 20);
  const i = box.hitTest(25, 5);
  assert.equal(i, box.hitTest(0, 25));
  assert.deepEqual(box.caretAt(i, box.rowAt(5)), { row: 0, x: 20, y: 0 });
  assert.deepEqual(box.caretAt(i, box.rowAt(25)), { row: 1, x: 0, y: 20 });
});

test('a complete unconstrained brush label can share a scaled run with the renderer', () => {
  const ctx = mock();
  const labels = [];
  const brush = {
    ctx,
    paintLabel: (run) => {
      labels.push(run);
      return 37;
    },
  };
  const style = { font: '12pr monospace', fillStyle: '#fedcba', textAlign: 'center', textBaseline: 'middle' };
  assert.equal(brushLabel(brush, 2, 'Hi', [3, 7], style), 18.5);
  assert.equal(labels[0].font, '24px monospace');
  assert.deepEqual([labels[0].x, labels[0].y, labels[0].value], [6, 14, 'Hi']);
  clearMetrics();
  brushLabel(brush, 1, 'Hi', [3, 7], style);
  assert.notEqual(labels[0].epoch, labels[1].epoch);
  assert.equal(labels[1].font, '12px monospace');
  brushLabel(brush, 1, 'Hi', [3, 7, 24], style);
  brushLabel(brush, 1, 'Hi', [3, 7], { ...style, globalAlpha: 0.7 });
  assert.equal(labels.length, 2);
  assert.equal(ctx.draws.length, 2);
});

test('primitive label commands preserve backing coordinates, font epochs and legacy fallback', () => {
  const ctx = mock();
  const runs = [];
  let legacy = 0;
  const brush = {
    ctx,
    paintLabel() {
      legacy++;
      return 50;
    },
    paintTextRun(...args) {
      runs.push(args);
      return 37;
    },
  };
  const style = { font: '12pr monospace', fillStyle: '#125fed', textAlign: 'center', textBaseline: 'middle' };
  assert.equal(brushLabel(brush, 2, '文字', [3, 7], style), 18.5);
  assert.deepEqual(runs[0].slice(0, 7), ['文字', 6, 14, '24px monospace', '#125fed', 'center', 'middle']);
  clearMetrics();
  brushLabel(brush, 1, '文字', [3, 7], style);
  assert.notEqual(runs[0][7], runs[1][7]);
  brushLabel(brush, 1, '文字', [3, 7, 30], style);
  brushLabel(brush, 1, '文字', [3, 7], { ...style, globalAlpha: 0.6 });
  assert.equal(ctx.draws.length, 2);
  assert.equal(runs.length, 2);
  assert.equal(legacy, 0);
  delete brush.paintTextRun;
  assert.equal(brushLabel(brush, 2, '文字', [3, 7], style), 25);
  assert.equal(legacy, 1);
});
