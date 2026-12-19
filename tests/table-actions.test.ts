import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyModel } from '../src/tables/model';
import { mergeRange } from '../src/tables/ops';
import { cellRange, tableActions, pasteCells, copyCells } from '../src/tables/actions';
import { validateTable, tableCellOffset, tablePresentationChange, readTable, tableBlocks, writeTable } from '../src/tables/source';

const fixture = () => {
  const m = emptyModel(5, 4);
  m.rows.forEach((row, r) => row.forEach((cell, c) => { cell.raw = `${r}:${c}`; }));
  return m;
};
test('selection expands through merged cells and actions preserve all merged text', () => {
  const m = mergeRange(fixture(), 1, 1, 2, 2);
  const range = cellRange(m, { r: 2, c: 2 }, { r: 3, c: 3 });
  assert.deepEqual(range, { top: 1, left: 1, bottom: 3, right: 3 });
  const merge = tableActions(m, range).find(a => a.id === 'merge')!;
  assert.equal(merge.disabled, false);
  const next = merge.run(m);
  validateTable(next);
  assert.equal(next.rows[1][1].rowspan, 3);
  assert.equal(next.rows[1][1].colspan, 3);
  for (let r = 1; r <= 3; r++) for (let c = 1; c <= 3; c++) assert.ok(next.rows[1][1].raw.includes(`${r}:${c}`));
  assert.equal(next.rows[4][0].raw, '4:0');
});
test('header, final column, dimensions and merge boundaries disable unsafe actions', () => {
  const header = tableActions(fixture(), cellRange(fixture(), { r: 0, c: 0 }, { r: 1, c: 0 }));
  for (const id of ['row-above', 'delete-rows', 'merge', 'merge-down']) assert.equal(header.find(a => a.id === id)!.disabled, true, id);
  const m = emptyModel(200, 30), actions = tableActions(m, cellRange(m, { r: 199, c: 0 }, { r: 199, c: 29 }));
  for (const id of ['row-above', 'row-below', 'col-left', 'col-right', 'delete-cols', 'merge-down']) assert.equal(actions.find(a => a.id === id)!.disabled, true, id);
});
test('inserting beside a merged region uses its outer edge and supports roundtrip', () => {
  const m = mergeRange(fixture(), 1, 1, 2, 2), actions = tableActions(m, cellRange(m, { r: 1, c: 1 }));
  const next = actions.find(a => a.id === 'row-below')!.run(m);
  assert.equal(next.rows[1][1].rowspan, 2);
  assert.equal(next.rows[3][0].raw, '');
  assert.equal(next.rows[4][0].raw, '3:0');
  assert.deepEqual(readTable(tableBlocks(writeTable(next))[0]).rows, next.rows);
});
test('copy and rectangular paste preserve values; invalid paste is atomic', () => {
  const m = fixture(), original = JSON.stringify(m);
  const next = pasteCells(m, { r: 1, c: 1 }, '你好\t[[笔记|别名]]\r\n第二行\t**粗体**\r\n');
  assert.equal(copyCells(next, cellRange(next, { r: 1, c: 1 }, { r: 2, c: 2 })), '你好\t[[笔记|别名]]\n第二行\t**粗体**');
  assert.equal(JSON.stringify(m), original);
  assert.throws(() => pasteCells(m, { r: 4, c: 3 }, 'a\tb'), /超过/);
  const merged = mergeRange(m, 1, 1, 2, 2), before = JSON.stringify(merged);
  assert.throws(() => pasteCells(merged, { r: 1, c: 0 }, 'a\tb'), /拆分/);
  assert.equal(JSON.stringify(merged), before);
});
test('post-action cursor finds the chosen cell despite escaped pipes and wiki aliases', () => {
  const m = fixture();
  m.rows[1][0].raw = '[[文章|别名]] 与 a|b';
  m.rows[1][1].raw = '中文';
  const text = writeTable(m);
  assert.ok(text.slice(tableCellOffset(text, 1, 1)).startsWith('中文'));
  assert.ok(text.slice(tableCellOffset(text, 0, 2)).startsWith('0:2'));
  assert.ok(text.slice(tableCellOffset(text, 4, 3)).startsWith('4:3'));
});
test('presentation changes touch only metadata and preserve native table source and identity', () => {
  const table = '| A  | B |\n| :--- | ---: |\n| [[笔记\\|别名]] | **内容** |';
  for (const prefix of ['', '<!-- notes-workbench:table -->\n\n', '<!-- notes-workbench:table -->\n<!-- notes-workbench:visual {"id":"tbl-original","caption":"题注"} -->\n\n']) {
    const source = '# 标题\n\n' + prefix + table + '\n\n尾段';
    const block = tableBlocks(source)[0];
    const change = tablePresentationChange(source, block, { ...block.presentation, widths: [270, 130] });
    const next = source.slice(0, change.from) + change.insert + source.slice(change.to);
    const resized = tableBlocks(next)[0];
    assert.equal(resized.text, table);
    assert.equal(resized.managed, block.managed);
    assert.deepEqual(resized.presentation?.widths, [270, 130]);
    if (block.presentation?.id) assert.equal(resized.presentation?.id, block.presentation.id);
    else assert.match(resized.presentation!.id!, /^tbl-/);
    assert.equal(resized.presentation?.caption, block.presentation?.caption);
    assert.equal(next.slice(-4), '\n\n尾段');
    assert.equal(source.slice(change.from, change.to).includes('|'), false);
    const reset = tablePresentationChange(next, resized, { ...resized.presentation, widths: undefined });
    const cleared = next.slice(0, reset.from) + reset.insert + next.slice(reset.to);
    assert.equal(tableBlocks(cleared)[0].presentation?.id, resized.presentation?.id);
    assert.equal(tableBlocks(cleared)[0].presentation?.widths, undefined);
  }
});
