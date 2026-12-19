import test from 'node:test';
import assert from 'node:assert/strict';
import { hdrMime } from '../shared/image-hosting/hdr';
import { imageMime } from '../shared/image-hosting/model';

function segment(marker: number, value: string) {
  return Buffer.concat([Buffer.from([255, marker, 0, value.length + 2]), Buffer.from(value)]);
}
function box(type: string, payload: Buffer) {
  return Buffer.concat([Buffer.from([0, 0, 0, payload.length + 8]), Buffer.from(type), payload]);
}
const soi = Buffer.from([255, 216]), scan = Buffer.from([255, 218, 0, 2, 255, 217]);
const mpf = segment(226, 'MPF\0');
const adobe = segment(225, 'http://ns.adobe.com/hdr-gain-map/1.0/');
const apple = segment(225, 'urn:com:apple:photo:2020:aux:hdrgainmap');

test('JPEG reads XMP and ISO gain maps, including Apple secondary images, not MPF or pixel text alone', () => {
  for (const parts of [[adobe], [segment(226, 'urn:iso:std:iso:ts:21496:-1\0')], [mpf, scan, soi, apple]]) {
    assert.equal(hdrMime(Buffer.concat([soi, ...parts, scan])), 'image/jpeg');
  }
  for (const parts of [[mpf, scan, soi], [scan, adobe], [segment(225, 'Exif\0Display P3')]]) {
    assert.equal(hdrMime(Buffer.concat([soi, ...parts, scan])), undefined);
  }
});

test('PQ and HLG preserve PNG/AVIF, SDR and color gamut alone do not', () => {
  for (const transfer of [16,18,13,1]) {
    const hdr = transfer === 16 || transfer === 18;
    const png = Buffer.from([137,80,78,71,13,10,26,10,0,0,0,4,99,73,67,80,9,transfer,0,1,0,0,0,0]);
    assert.equal(hdrMime(png), hdr ? 'image/png' : undefined);
    const colr = box('colr', Buffer.from([110,99,108,120,0,9,0,transfer,0,9,128]));
    const avif = Buffer.concat([box('ftyp',Buffer.from('avif0000')),box('meta',colr)]);
    assert.equal(hdrMime(avif), hdr ? 'image/avif' : undefined);
    assert.equal(imageMime(avif), hdrMime(avif));
    const heic = Buffer.concat([box('ftyp',Buffer.from('heic0000')),box('meta',colr)]);
    assert.equal(hdrMime(heic), hdr ? 'image/heic' : undefined);
    assert.equal(imageMime(heic), undefined);
  }
});

test('AVIF gain map item is detected in metadata only, truncated headers never throw', () => {
  const item = box('infe',Buffer.concat([Buffer.from([2,0,0,0,0,1,0,0]),Buffer.from('tmap')]));
  const ftyp = box('ftyp',Buffer.from('avif0000'));
  assert.equal(hdrMime(Buffer.concat([ftyp,box('mdat',item)])), undefined);
  const avif = Buffer.concat([ftyp,box('meta',item)]);
  assert.equal(hdrMime(avif), 'image/avif');
  for (const sample of [avif,Buffer.concat([soi,mpf,scan,soi,apple]),Buffer.from([255,216,255,255,255,255])]) {
    for (let n = 0; n < sample.length; n++) assert.equal(hdrMime(sample.subarray(0,n)), undefined);
  }
});

test('EXIF privacy edits keep the Apple MPF index and gain map at the same offsets', async () => {
  const { readExif, replaceExifInPlace } = await import('../modules/media/images/src/metadata/containers/jpeg');
  const original = Buffer.concat([soi,mpf,segment(225,'Exif\0\0sensitive GPS'),scan,soi,apple,scan]);
  for (const replacement of [segment(225,'Exif\0\0safe'),Buffer.alloc(0)]) {
    const cleaned = Buffer.concat([soi,replacement,mpf,scan,soi,apple,scan]);
    const result = Buffer.from(replaceExifInPlace(original,cleaned));
    assert.equal(result.length, original.length);
    assert.equal(result.indexOf(mpf), original.indexOf(mpf));
    assert.equal(result.lastIndexOf(soi), original.lastIndexOf(soi));
    assert.equal(result.includes('GPS'), false);
    assert.equal(hdrMime(result), 'image/jpeg');
    if (replacement.length) assert.ok(Buffer.from(readExif(result)!).toString().startsWith('safe'));
    else assert.equal(readExif(result), null);
  }
});
