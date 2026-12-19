import test from 'node:test';
import assert from 'node:assert/strict';
import {blogPreset, migrateBlogPreset, rebindConversion} from '../modules/media/images/src/settings/publicationPreset.ts';

test('migration installs an editable blog card without selecting it for drop/paste or replacing a user card', () => {
  const prior = {name:'博客配图',quality:30};
  const loaded = {conversionPresets:[prior],selectedConversionPreset:'博客配图'};
  const settings = structuredClone(loaded);
  assert.ok(migrateBlogPreset(loaded,settings));
  assert.equal(settings.publicationConversionPreset,'博客配图 2');
  assert.equal(settings.selectedConversionPreset,prior.name);
  assert.deepEqual(settings.conversionPresets[0],prior);
  assert.deepEqual(settings.conversionPresets[1],{...blogPreset(),name:'博客配图 2'});
  assert.equal(migrateBlogPreset(settings,settings),false);
  assert.equal(settings.conversionPresets.length,2);
});

test('conversion card rename and deletion follow every selection without changing other cards', () => {
  const settings = {publicationConversionPreset:'blog',selectedConversionPreset:'local',
    globalPresets:[{conversionPreset:'blog'},{conversionPreset:'local'}]};
  rebindConversion(settings,'blog','photos');
  assert.equal(settings.publicationConversionPreset,'photos');
  rebindConversion(settings,'photos','None');
  assert.equal(settings.publicationConversionPreset,'None');
  assert.deepEqual(settings.globalPresets.map(p=>p.conversionPreset),['None','local']);
  assert.equal(settings.selectedConversionPreset,'local');
});
