import { createHash } from 'node:crypto';
import fontEditor from 'fonteditor-core';
import { compress, decompress } from 'woff2-encoder';
import source from '@fontsource/noto-serif-sc/files/noto-serif-sc-chinese-simplified-400-normal.woff2';
import licence from '@fontsource/noto-serif-sc/LICENSE';

// Traverse prose only. Heading text feeds the TOC and IDs. Widgets, math,
// code and controls have their own rendering and copy semantics.
const skip = 'header,footer,h1,h2,h3,h4,h5,h6,pre,code,kbd,samp,script,style,svg,math,mjx-container,.math,.katex,.nw-widget,.nw-banner,button,input,textarea,select,template';
const han = /[\u4e00-\u9fff]/g;

export async function shuffleFont(view: HTMLElement, slug: string) {
  const doc = view.ownerDocument;
  const walker = doc.createTreeWalker(view, 4 /* SHOW_TEXT */);
  const nodes: Text[] = [];
  const codes = new Set<number>();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const chars = node.textContent?.match(han);
    if (!chars || node.parentElement?.closest(skip)) continue;
    nodes.push(node as Text);
    for (const ch of chars) codes.add(ch.charCodeAt(0));
  }
  if (!nodes.length) return;

  const seed = createHash('sha256').update(JSON.stringify([slug, ...nodes.map(n => n.data)])).digest();
  // A repeatable shuffle keeps identical builds cacheable. This is not encryption.
  let state = seed.readUInt32LE() || 1;
  function random(limit: number) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) % limit;
  }
  function shuffle<T>(items: T[]) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = random(i + 1);
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }

  const bytes = await decompress(source);
  const font = new fontEditor.TTFReader({ subset: [...codes], compound2simple: true }).read(bytes.slice().buffer);
  // Never reuse an original code point, including characters absent from this font.
  const pool = shuffle(Object.keys(font.cmap).map(Number).filter(cp => cp >= 0x4e00 && cp <= 0x9fff && !codes.has(cp)));
  const mapping = new Map<string, string>();
  const glyphs = [];
  let extra = 0xe000;
  for (const glyph of font.glyf.slice(1)) {
    const originals = glyph.unicode?.filter(cp => codes.has(cp));
    if (!originals?.length || !glyph.contours.length) continue;
    const decoy = pool.pop() ?? extra++;
    if (decoy > 0xf8ff) throw new Error('字体映射可用码点不足。');
    for (const cp of originals) mapping.set(String.fromCharCode(cp), String.fromCharCode(decoy));
    glyph.unicode = [decoy];
    // Move only interior off-curve control points, by at most 1/1000 em.
    for (const contour of glyph.contours) {
      for (const point of contour) {
        if (!point.onCurve && point.x > glyph.xMin && point.x < glyph.xMax) point.x += random(2) ? 1 : -1;
      }
    }
    glyphs.push(glyph);
  }
  if (!glyphs.length) return;
  font.glyf = [font.glyf[0], ...shuffle(glyphs)];
  font.post.format = 3; // No original glyph names.
  const family = 'NW' + seed.toString('hex', 0, 8);
  Object.assign(font.name, { fontFamily: family, fullName: family, uniqueSubFamily: family, postScriptName: family, licence });
  const data = await compress(new fontEditor.TTFWriter().write(font));
  if (!data.length) throw new Error('无法生成混淆字体。');
  for (const node of nodes) {
    const text = node.data.replace(han, ch => mapping.get(ch) ?? ch);
    if (text === node.data) continue;
    const span = doc.createElement('span');
    span.className = 'nw-font-shuffle';
    span.textContent = text;
    node.replaceWith(span);
  }
  // Keep the font with its matching text, including in private KV articles.
  const url = 'data:font/woff2;base64,' + Buffer.from(data).toString('base64');
  return { css: `@font-face{font-family:${family};src:url(${url}) format("woff2");font-display:block}.nw-font-shuffle{font-family:${family},var(--nw-serif)}` };
}
