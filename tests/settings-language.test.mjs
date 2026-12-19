import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const result = await build({
  entryPoints: ['modules/storage/sync/src/i18n.ts'], bundle: true, write: false,
  platform: 'node', format: 'esm', plugins: [{ name: 'obsidian-locale', setup(builder) {
    builder.onResolve({filter: /^obsidian$/}, () => ({path: 'obsidian', namespace: 'fixture'}));
    builder.onLoad({filter: /.*/, namespace: 'fixture'}, () => ({contents: 'export const moment = { locale: () => globalThis.fixtureLocale };'}));
  }}],
});
const { I18n } = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
test('explicit sync language takes precedence over the application locale', () => {
  globalThis.fixtureLocale = 'en';
  assert.equal(new I18n('zh_cn', async () => {}).t('settings_s3_urlstyle'), 'S3 地址样式');
  assert.equal(new I18n('en', async () => {}).t('settings_s3_urlstyle'), 'S3 URL style');
});
test('automatic sync language recognizes Chinese locale aliases', () => {
  for (const locale of ['zh-CN', 'zh', 'zh-Hans']) {
    globalThis.fixtureLocale = locale;
    assert.equal(new I18n('auto', async () => {}).t('settings_s3_urlstyle'), 'S3 地址样式');
  }
});
test('changing sync language persists the choice and uses it immediately', async () => {
  let saved;
  const language = new I18n('en', async value => { saved = value; });
  await language.changeTo('zh_cn');
  assert.equal(saved, 'zh_cn');
  assert.equal(language.t('settings_s3_urlstyle'), 'S3 地址样式');
});
