// Detect HDR signals in the encoded file, before any SDR canvas or metadata rewrite.
// P3, 10-bit depth and an MPF index alone are also common in SDR images.
const hdrTransfer = (value: number) => value === 16 || value === 18; // SMPTE ST 2084 (PQ), HLG
const appleMap = 'urn:com:apple:photo:2020:aux:hdrgainmap';
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function jpegGainMap(data: Buffer): boolean {
  // Apple writes the signal in the secondary JPEG. Skip entropy-coded pixels and
  // EXIF thumbnails when finding its header. Ordinary JPEGs have no second SOI.
  let start = 0;
  let multiple = false;
  while (start >= 0) {
    let p = start + 2;
    while (p + 4 <= data.length && data[p] === 0xff) {
      while (data[p] === 0xff) p++;
      const marker = data[p++];
      if (marker === 0xda || marker === 0xd9 || p + 2 > data.length) break;
      const length = data.readUInt16BE(p);
      if (length < 2 || p + length > data.length) return false;
      const payload = data.subarray(p + 2, p + length);
      if (marker === 0xe1 && (payload.includes('http://ns.adobe.com/hdr-gain-map/1.0/') ||
          payload.includes(appleMap) || payload.includes('http://ns.apple.com/HDRGainMap/'))) return true;
      if (marker === 0xe2) {
        if (payload.includes('urn:iso:std:iso:ts:21496:-1')) return true;
        if (payload.toString('ascii', 0, 4) === 'MPF\0') multiple = true;
      }
      p += length;
    }
    if (!multiple) break;
    start = data.indexOf(Buffer.from([0xff, 0xd8, 0xff]), p);
  }
  return false;
}

export function hdrMime(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/avif' | 'image/heic' | undefined {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  if (data[0] === 0xff && data[1] === 0xd8) return jpegGainMap(data) ? 'image/jpeg' : undefined;
  if (data.subarray(0, 8).equals(png)) {
    for (let p = 8; p + 12 <= data.length;) {
      const size = data.readUInt32BE(p);
      if (p + size + 12 > data.length) break;
      const type = data.toString('ascii', p + 4, p + 8);
      if (type === 'IDAT' || type === 'IEND') break;
      if (type === 'cICP' && size === 4 && hdrTransfer(data[p + 9])) return 'image/png';
      p += 12 + size;
    }
    return;
  }
  if (data.toString('ascii', 4, 8) !== 'ftyp') return;
  const size = data.readUInt32BE(0);
  if (size < 16 || size > data.length) return;
  const brands = data.subarray(8, size);
  const avif = brands.includes('avif') || brands.includes('avis');
  if (!avif && !/heic|heix|hevc|hevx|mif1|msf1/.test(brands.toString('ascii'))) return;
  const mime = avif ? 'image/avif' : 'image/heic';
  // HEIF item properties live in meta. Do not interpret arbitrary compressed
  // pixels or embedded XMP in mdat as a transfer function or a tone-map item.
  for (let p = size; p + 8 <= data.length;) {
    const length = data.readUInt32BE(p) || data.length - p;
    if (length < 8 || p + length > data.length) break;
    if (data.toString('ascii', p + 4, p + 8) === 'meta') {
      const meta = data.subarray(p + 8, p + length);
      if (meta.includes(appleMap)) return mime;
      for (let i = meta.indexOf('infe'); i >= 0; i = meta.indexOf('infe', i + 4)) {
        const type = i + (meta[i + 4] === 3 ? 14 : 12);
        if (meta.toString('ascii', type, type + 4) === 'tmap') return mime;
      }
      for (let i = meta.indexOf('colrnclx'); i >= 0 && i + 15 <= meta.length; i = meta.indexOf('colrnclx', i + 8)) {
        if (hdrTransfer(meta.readUInt16BE(i + 10))) return mime;
      }
    }
    p += length;
  }
}
