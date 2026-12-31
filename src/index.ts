export * from './layout';
import { ellipsize, layoutText, Measure } from './layout';

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Typography = {
  letterSpacing?: string;
  wordSpacing?: string;
  fontKerning?: string;
  fontStretch?: string;
  fontVariantCaps?: string;
  textRendering?: string;
  lang?: string;
};
let epoch = 0;
let caches = new WeakMap<Context, Map<string, TextMetrics>>();
export function clearMetrics(context?: Context) {
  epoch++;
  if (context) caches.delete(context);
  else caches = new WeakMap();
}
// FontFaceSet is available on document and in font-enabled workers.
const fonts =
  typeof document === 'undefined' ? (globalThis as { fonts?: FontFaceSet }).fonts : document.fonts;
fonts?.addEventListener('loadingdone', () => clearMetrics());
fonts?.addEventListener('loadingerror', () => clearMetrics());

export function metrics(c: Context, text: string): TextMetrics {
  if (text.length > 512) return c.measureText(text);
  let cache = caches.get(c);
  if (!cache) caches.set(c, (cache = new Map()));
  const t: Typography = c as Context & Typography;
  const key = [
    c.font,
    c.direction,
    c.textAlign,
    c.textBaseline,
    t.letterSpacing,
    t.wordSpacing,
    t.fontKerning,
    t.fontStretch,
    t.fontVariantCaps,
    t.textRendering,
    t.lang,
    text,
  ].join('\0');
  const cached = cache.get(key);
  if (cached) return cached;
  const result = c.measureText(text);
  if (cache.size >= 1024) cache.delete(cache.keys().next().value);
  cache.set(key, result);
  return result;
}

export function drawText(c: Context, value: string, x: number, y: number, width?: number) {
  const text = width === undefined ? value : ellipsize(value, width, (s) => metrics(c, s).width);
  if (text) c.fillText(text, x, y);
  return metrics(c, text);
}

export interface TextRun {
  text: string;
  font?: string;
  color?: string;
  gap?: number;
  dy?: number;
  letterSpacing?: string;
}
/** Paint styled spans from a left anchor. Each run inherits the caller's defaults. */
export function drawRuns(c: Context, runs: readonly TextRun[], x: number, y: number) {
  return runs.map((run) => {
    c.save();
    try {
      c.textAlign = 'left';
      if (run.font) c.font = run.font;
      if (run.color) c.fillStyle = run.color;
      if (run.letterSpacing) (c as Context & Typography).letterSpacing = run.letterSpacing;
      const top = y + (run.dy ?? 0);
      const box = drawText(c, run.text, x, top);
      const result = { x, y: top, metrics: box };
      x += box.width + (run.gap ?? 0);
      return result;
    } finally {
      c.restore();
    }
  });
}

export function drawParagraph(c: Context, layout: ReturnType<typeof layoutText>, x: number, y: number) {
  c.save();
  try {
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    for (const line of layout.lines) drawText(c, line.text, x, y + line.y + layout.lineHeight / 2);
  } finally {
    c.restore();
  }
}

// A Motmot brush uses backing-store coordinates; public widths and positions are logical.
interface Brush {
  readonly ctx: Context;
  paintTextRun?(
    value: string,
    x: number,
    y: number,
    font: string,
    color: string,
    align: CanvasTextAlign,
    baseline: CanvasTextBaseline,
    epoch: number
  ): number;
  paintLabel?(label: {
    value: string;
    x: number;
    y: number;
    font: string;
    color: string;
    align: CanvasTextAlign;
    baseline: CanvasTextBaseline;
    epoch: number;
  }): number;
}
interface Style {
  font?: string;
  fillStyle?: Context['fillStyle'];
  textBaseline?: CanvasTextBaseline;
  textAlign?: CanvasTextAlign;
  globalAlpha?: number;
}
let lastFont: { font: string; ratio: number; scaled: string } | undefined;
function scaledFont(font: string, ratio: number) {
  if (lastFont && lastFont.font === font && lastFont.ratio === ratio) return lastFont.scaled;
  const scaled = font.replace(/([\d.]+)pr\b/g, (_, n) => Number(n) * ratio + 'px');
  lastFont = { font, ratio, scaled };
  return scaled;
}

export function brushMeasure(brush: Brush, ratio: number, font: string): Measure {
  const c = brush.ctx;
  const scaled = scaledFont(font, ratio);
  return (text) => {
    const previous = c.font;
    try {
      c.font = scaled;
      return metrics(c, text).width / ratio;
    } finally {
      c.font = previous;
    }
  };
}

export function brushLabel(
  brush: Brush,
  ratio: number,
  value: string,
  [x, y, width]: readonly [number, number, number?],
  style: Style = {}
) {
  if (
    width === undefined &&
    brush.paintLabel &&
    style.font &&
    typeof style.fillStyle === 'string' &&
    style.textAlign &&
    style.textBaseline &&
    style.globalAlpha === undefined
  ) {
    if (brush.paintTextRun) {
      return (
        brush.paintTextRun(
          value,
          x * ratio,
          y * ratio,
          scaledFont(style.font, ratio),
          style.fillStyle,
          style.textAlign,
          style.textBaseline,
          epoch
        ) / ratio
      );
    }
    return (
      brush.paintLabel({
        value,
        x: x * ratio,
        y: y * ratio,
        font: scaledFont(style.font, ratio),
        color: style.fillStyle,
        align: style.textAlign,
        baseline: style.textBaseline,
        epoch,
      }) / ratio
    );
  }
  const c = brush.ctx;
  c.save();
  try {
    if (style.font) c.font = scaledFont(style.font, ratio);
    if (style.fillStyle !== undefined) c.fillStyle = style.fillStyle;
    if (style.textAlign) c.textAlign = style.textAlign;
    if (style.textBaseline) c.textBaseline = style.textBaseline;
    if (style.globalAlpha !== undefined) c.globalAlpha = style.globalAlpha;
    // A label without a width constraint needs no fitting pass. Measure it
    // once without constructing a full typography key for each surface.
    if (width === undefined) {
      if (value) c.fillText(value, x * ratio, y * ratio);
      return c.measureText(value).width / ratio;
    }
    return drawText(c, value, x * ratio, y * ratio, width * ratio).width / ratio;
  } finally {
    c.restore();
  }
}
