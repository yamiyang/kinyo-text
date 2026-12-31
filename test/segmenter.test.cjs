const { test } = require('node:test');
const assert = require('node:assert/strict');

test('simple runs need no Unicode segmentation, complex clusters share one segmenter', () => {
  const Native = Intl.Segmenter;
  if (!Native) return;
  let created = 0;
  try {
    Intl.Segmenter = class extends Native {
      constructor(...options) {
        super(...options);
        created++;
      }
    };
    const { graphemes, ellipsize, layoutText } = require('../dist');
    const measure = (value) => value.length;
    assert.deepEqual(graphemes('90'), ['9', '0']);
    assert.equal(ellipsize('天气', 10, measure), '天气');
    assert.equal(layoutText('Motmot 42', { measure, width: 20 }).lines.length, 1);
    assert.equal(created, 0);
    assert.deepEqual(graphemes('桂林👩🏽‍💻'), ['桂', '林', '👩🏽‍💻']);
    assert.deepEqual(graphemes('a\u0301\r\n'), ['a\u0301', '\r\n']);
    assert.equal(created, 1);
  } finally {
    Intl.Segmenter = Native;
  }
});
