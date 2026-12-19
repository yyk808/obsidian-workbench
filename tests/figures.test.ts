import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { EditorState, EditorSelection } from '@codemirror/state';
import { readVisualMeta, visualMetaLine } from '../src/visual-meta';
import { visualBlocks, visualReferences, withVisualMeta } from '../src/figures/source';
import { applyVisualCaption, applyVisualReferences, prepareFigureExport } from '../src/figures/display';
import { tableBlocks, readTable, writeTable } from '../src/tables/source';
import { emptyModel } from '../src/tables/model';
import { insertCol, deleteCol, insertRow, deleteRow, mergeRange } from '../src/tables/ops';
import { applyTableLayout, resizeColumns } from '../src/tables/layout';
import { prepareTableExport } from '../src/tables/display';

const table = '| A | B |\n| --- | --- |\n| 一 | 二 |';
test('visual metadata safely round-trips captions and refuses executable or unbounded values', () => {
  const meta = { id: 'fig-demo', caption: '--><img src=x onerror=alert(1)>\n中文', mode: 'scroll' as const, widths: [80, 340], heights: [0, 65] };
  const line = visualMetaLine(meta);
  assert.ok(!line.includes('<img')); assert.deepEqual(readVisualMeta(line), meta);
  assert.deepEqual(readVisualMeta('<!-- notes-workbench:visual {"id":"javascript:x","mode":"bad","widths":[-1,0]} -->'), {});
  assert.equal(readVisualMeta('<!-- notes-workbench:visual invalid -->'), undefined);
});
test('numbering comes from full source and excludes code, frontmatter, inline icons and note embeds', () => {
  const source = '---\ntitle: test\n---\n```md\n![[example.png]]\n' + table + '\n```\n    ![[code.png]]\nInline ![icon](icon.png)\n![[note]]\n![[first.png|300]]\n\n' + table + '\n\n![second](<image with spaces.png>)';
  assert.deepEqual(visualBlocks(source).map(b => [b.kind, b.number]), [['figure', 1], ['table', 1], ['figure', 2]]);
});
test('examples, inline references and multiple images on one line cannot acquire figure identities', () => {
  assert.equal(visualBlocks('<!--\n' + table + '\n![hidden](a.png)\n-->\n![a](a.png) ![b](b.png)').length, 0);
  assert.equal(visualBlocks('![a](<a b.png> "caption")\n![b](a(b).png)').length, 2);
  const text = '`[图](#fig-code)`\n```md\n[图](#fig-fenced)\n```\n[图](#fig-real)';
  assert.deepEqual(visualReferences(text).map(r => [text.slice(r.from, r.to), r.id]), [['[图](#fig-real)', 'fig-real']]);
});
test('caption edits preserve exact Markdown, stable ids survive reorder and removing captions', () => {
  const source = '![[image.png]]\n\n' + table;
  const first = withVisualMeta(source, visualBlocks(source)[1], { caption: '试验' });
  const b = visualBlocks(first.source)[1];
  assert.equal(b.meta.caption, '试验'); assert.equal(b.meta.id, first.id);
  assert.ok(first.source.includes(table));
  const second = withVisualMeta(first.source, b, { caption: '' });
  assert.equal(second.id, first.id); assert.equal(second.addedLines, 0);
  const reordered = visualBlocks(table + '\n\n' + second.source);
  assert.equal(reordered.find(b => b.meta.id === first.id)?.number, 2);
  const copied = visualBlocks(second.source + '\n\n' + second.source);
  assert.ok(copied.filter(b => b.meta.id === first.id).every(b => b.duplicate));
  assert.notEqual(withVisualMeta(second.source + '\n\n' + second.source, copied[3]).id, first.id);
});
test('caption changes map the existing selection without replacing document text', () => {
  for (const visual of [table, '![[image.png]]']) for (const existing of [false, true]) {
    const source = '# 标题\n\n正文之前。\n\n' + (existing ? visualMetaLine({ id: visual === table ? 'tbl-selection' : 'fig-selection', caption: '旧题注' }) + '\n\n' : '') + visual + '\n\n继续编辑这里。';
    const next = withVisualMeta(source, visualBlocks(source)[0], { caption: '新题注' });
    assert.equal(source.slice(0, next.change.from) + next.change.insert + source.slice(next.change.to), next.source);
    assert.ok(!source.slice(next.change.from, next.change.to).includes(visual));
    for (const selected of ['正文之前', '继续编辑这里']) {
      const from = source.indexOf(selected), to = from + selected.length;
      const state = EditorState.create({ doc: source, selection: EditorSelection.single(to, from) });
      const updated = state.update({ changes: next.change }).state;
      assert.equal(updated.doc.sliceString(updated.selection.main.from, updated.selection.main.to), selected);
      assert.equal(updated.selection.main.anchor > updated.selection.main.head, true);
      assert.equal(updated.selection.main.from, next.source.indexOf(selected));
    }
  }
});
test('row and column operations preserve identity and track dimensions beside their content', () => {
  const m = emptyModel(3, 2); m.presentation = { id: 'tbl-sizes', mode: 'scroll', widths: [100, 260], heights: [0, 70, 90], caption: '尺寸' };
  const n = insertRow(insertCol(m, 0, 'right'), 1, 'below');
  assert.deepEqual(n.presentation?.widths, [100, 160, 260]);
  assert.deepEqual(n.presentation?.heights, [0, 70, 0, 90]);
  const restored = deleteRow(deleteCol(n, 1), 2);
  assert.deepEqual(restored.presentation, m.presentation);
  const parsed = readTable(tableBlocks(writeTable(restored))[0]);
  assert.deepEqual(parsed.presentation, m.presentation);
  assert.equal(writeTable(parsed), writeTable(restored));
});
test('dragging fit columns preserves total width and scrolling grows only the chosen column', () => {
  assert.deepEqual(resizeColumns([200, 200, 200], 0, 70, true), [270, 130, 200]);
  assert.deepEqual(resizeColumns([200, 200], 0, 999, true), [352, 48]);
  assert.deepEqual(resizeColumns([200, 200], 1, 90, false), [200, 290]);
  assert.deepEqual(resizeColumns([200, 200], 1, 90, true), [200, 200]);
});
test('rendering retains merged geometry, stable reference anchors, captions and resettable layout', () => {
  const m = mergeRange(emptyModel(3, 2), 1, 0, 1, 1);
  m.presentation = { id: 'tbl-example', caption: '<strong>plain text</strong>', mode: 'scroll', widths: [200, 400], heights: [0, 80, 0] };
  const prepared = prepareTableExport(writeTable(m));
  const marker = prepared.source.match(/<div[^>]+><\/div>/)![0];
  const dom = new JSDOM(`<article>${marker}<table><tr><th>A</th><th>B</th></tr><tr><td>one</td><td>&lt;</td></tr><tr><td>two</td><td>three</td></tr></table><a href="#tbl-example">表</a><a href="#fig-missing">图</a></article>`);
  const root = dom.window.document.querySelector('article')!;
  prepared.finish(root);
  const t = root.querySelector('table')!;
  assert.equal(t.id, 'tbl-example'); assert.equal(t.style.width, '600px'); assert.equal(t.rows[1].style.height, '80px');
  assert.equal(t.rows[1].cells[0].colSpan, 2); assert.equal(t.rows[1].cells.length, 1);
  assert.equal(t.caption?.textContent, '表 1　<strong>plain text</strong>'); assert.ok(!t.caption?.querySelector('strong'));
  const visibleCaption = root.querySelector<HTMLElement>('.nw-table-caption')!;
  assert.equal(visibleCaption.textContent, t.caption?.textContent);
  assert.equal(visibleCaption.closest('.nw-table-scroll'), null);
  assert.equal(visibleCaption.previousElementSibling, t.parentElement);
  assert.equal(t.getAttribute('aria-labelledby'), visibleCaption.id);
  applyVisualCaption(t, visualBlocks(writeTable(m))[0]);
  assert.equal(root.querySelectorAll('.nw-table-caption').length, 1);
  applyVisualReferences(root, visualBlocks(writeTable(m)));
  assert.equal(root.querySelector('a')!.textContent, '表 1'); assert.ok(root.querySelector('.nw-reference-missing'));
  m.presentation = { mode: 'fit' }; applyTableLayout(t, m);
  assert.equal(t.style.width, '100%'); assert.equal(t.rows[1].style.height, ''); assert.equal(t.style.minWidth, '');
});
test('image and table export preparations compose and repeated images get independent captions', () => {
  const source = visualMetaLine({ id: 'tbl-a' }) + '\n\n' + table + '\n\n' + visualMetaLine({ id: 'fig-a', caption: '第一张' }) + '\n\n![[same.png]]\n\n![[same.png]]\n\n[图](#fig-a)';
  const tables = prepareTableExport(source), figures = prepareFigureExport(tables.source);
  const markers = [...figures.source.matchAll(/<div data-nw-figure-marker[^>]+><\/div>/g)].map(m => m[0]);
  const dom = new JSDOM(`<article>${markers[0]}<p><span class="image-embed"><img src="same.png"></span></p>${markers[1]}<p><img src="same.png"></p><a href="#tbl-a">表</a><a href="#fig-a">图</a></article>`);
  const root = dom.window.document.querySelector('article')!;
  figures.finish(root);
  assert.deepEqual([...root.querySelectorAll('.nw-visual-caption')].map(e => e.textContent), ['图 1　第一张', '图 2']);
  assert.equal(root.querySelector('img')!.id, 'fig-a');
  assert.deepEqual([...root.querySelectorAll('a')].map(e => e.textContent), ['表 1', '图 1']);
  applyVisualCaption(root.querySelector('img')!, visualBlocks(source)[1]);
  assert.equal(root.querySelectorAll('.nw-visual-caption').length, 2);
});

test('figure export finds an image after a marker nested in the preceding list', () => {
  const source = '- 最后一项\n<!-- notes-workbench:visual {"id":"fig-after-list","caption":"运行效果展示"} -->\n![[result.webp]]';
  const prepared = prepareFigureExport(source);
  const marker = prepared.source.match(/<div data-nw-figure-marker[^>]+><\/div>/)?.[0];
  assert.ok(marker);
  const dom = new JSDOM(`<article><ul><li>最后一项${marker}</li></ul><p><span class="image-embed"><img src="result.webp"></span></p></article>`);
  const root = dom.window.document.querySelector('article')!;
  prepared.finish(root);
  assert.equal(root.querySelector('img')?.id, 'fig-after-list');
  assert.equal(root.querySelector('.nw-visual-caption')?.textContent, '图 1　运行效果展示');
});
