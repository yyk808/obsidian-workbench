import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { emptyModel, anchorOf } from '../src/tables/model';
import { mergeRange, splitCell, insertRow, deleteCol } from '../src/tables/ops';
import { parseTable } from '../src/tables/parser';
import { tableBlocks, readTable, writeTable, TABLE_MARKER } from '../src/tables/source';
import { applyTableSpans, prepareTableExport } from '../src/tables/display';

const fixture = () => { const m = emptyModel(4, 4); m.rows.forEach((row, r) => row.forEach((cell, c) => { cell.raw = `行${r}列${c}`; })); return m; };
test('rectangular merges preserve every cell value and survive repeated serialization', () => {
  const m = mergeRange(fixture(), 1, 0, 2, 1);
  assert.equal(m.rows[1][0].raw, '行1列0 行1列1 行2列0 行2列1');
  let text = writeTable(m);
  for (let i = 0; i < 4; i++) {
    const parsed = readTable(tableBlocks(text)[0]);
    assert.equal(parsed.rows[1][0].rowspan, 2); assert.equal(parsed.rows[1][0].colspan, 2);
    assert.deepEqual(anchorOf(parsed, 2, 1), { r: 1, c: 0 });
    const next = writeTable(parsed); assert.equal(next, text); text = next;
  }
  const split = splitCell(m, 2, 1);
  assert.equal(split.rows[1][0].raw, m.rows[1][0].raw);
  assert.ok(split.rows.every(row => row.every(c => c.isAnchor)));
});
test('ordinary Markdown blank cells and literal markers keep their meaning until adopted', () => {
  const b = tableBlocks('| A | B | C |\n| --- | --- | --- |\n| a || ^^ |')[0];
  assert.equal(b.managed, false);
  const m = readTable(b); assert.ok(m.rows.every(r => r.every(c => c.isAnchor)));
  const again = readTable(tableBlocks(writeTable(m))[0]);
  assert.ok(again.rows.every(r => r.every(c => c.isAnchor)));
});
test('cell pipes, escaped backslashes, wiki aliases, line breaks and reserved markers round-trip', () => {
  const m = emptyModel(2, 4);
  m.rows[1][0].raw = 'a|b\\|c\\\\|d';
  m.rows[1][1].raw = '[[文章|别名]]\n第二行'; m.rows[1][2].raw = '<'; m.rows[1][3].raw = '^^';
  const text = writeTable(m), result = readTable(tableBlocks(text)[0]);
  assert.equal(result.cols, 4);
  assert.equal(result.rows[1][1].raw, '[[文章\\|别名]]<br>第二行');
  assert.equal(result.rows[1][2].isAnchor, true); assert.equal(result.rows[1][3].isAnchor, true);
  assert.equal(writeTable(result), text);
  assert.equal(parseTable('| a | b |\n| --- | --- |\n| x\\\\| y |', false).model.cols, 2);
});
test('scanner excludes examples, frontmatter, indented code and blockquote tables', () => {
  const t = '| a | b |\n| --- | --- |\n| c | d |';
  const src = '---\ntitle: "a|b"\n---\n```md\n' + t + '\n```\n~~~\n' + t + '\n~~~\n' + t.split('\n').map(x => '    ' + x).join('\n') + '\n\n' + t.split('\n').map(x => '> ' + x).join('\n') + '\n\n' + TABLE_MARKER + '\n\n' + t + '\n\n' + t;
  const blocks = tableBlocks(src); assert.equal(blocks.length, 2); assert.equal(blocks[0].managed, true); assert.equal(blocks[1].managed, false);
});
test('invalid spans are rejected, and header/body merge is a no-op', () => {
  const m = fixture(); assert.deepEqual(mergeRange(m, 0, 0, 1, 0), m);
  assert.throws(() => readTable(tableBlocks(TABLE_MARKER + '\n\n| a | b |\n| --- | --- |\n| x | < |\n| ^^ | y |')[0]), /矩形/);
  assert.throws(() => readTable(tableBlocks(TABLE_MARKER + '\n\n| a | b |\n| --- | --- |\n| ^^ | y |')[0]), /表头/);
});
test('inserting and deleting through merges produces a valid table without losing unrelated cells', () => {
  const m = mergeRange(fixture(), 1, 0, 2, 1);
  const next = deleteCol(insertRow(m, 1, 'below'), 3);
  const parsed = readTable(tableBlocks(writeTable(next))[0]);
  assert.equal(parsed.cols, 3); assert.equal(parsed.rows.length, 5);
  assert.equal(parsed.rows[1][0].raw, m.rows[1][0].raw);
});
test('portable HTML retains native inline markup, removes covered cells, preserves spans', () => {
  const m = mergeRange(fixture(), 1, 0, 2, 1);
  const prepared = prepareTableExport(writeTable(m));
  const marker = prepared.source.match(/<div[^>]+><\/div>/)![0];
  const dom = new JSDOM(`<article>${marker}<table><thead><tr>${m.rows[0].map(c => `<th>${c.raw}</th>`).join('')}</tr></thead><tbody>${m.rows.slice(1).map(row => '<tr>' + row.map(c => `<td><strong>${c.raw}</strong></td>`).join('') + '</tr>').join('')}</tbody></table></article>`);
  const root = dom.window.document.querySelector('article')!;
  prepared.finish(root);
  const merged = root.querySelector('td[rowspan="2"]')!;
  assert.equal(merged.getAttribute('colspan'), '2'); assert.ok(merged.querySelector('strong'));
  assert.equal(root.querySelectorAll('th,td').length, 13); assert.equal(root.querySelectorAll('[data-nw-table-marker],.nw-covered-cell').length, 0);
  assert.throws(() => applyTableSpans(dom.window.document.createElement('table'), m), /结构/);
});
