import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { Notice } from 'obsidian';
import { hdrMime } from '../../../../shared/image-hosting/hdr';
import { assetId, imageMime, type PublicationImage } from '../../../../shared/image-hosting/model';
import type { HostingService } from '../../../../shared/image-hosting/service';
import type { ConversionPreset, ImageConverterSettings } from './settings/types';
import type { ImageProcessor } from './ImageProcessor';
import { getRevertPolicy, reasonToKeepOriginal } from './utils/keepOriginal';

// Avoid temporary copies of camera files. Core Image reads the original orientation
// and reports dimensions before the regular conversion preset resolves the geometry.
function native(executable: string, args: string[], bytes: Uint8Array): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        const child = execFile(executable, args, { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: 60_000 },
            (error, stdout, stderr) => {
                if (!error) return resolve(stdout);
                reject(new Error(stderr.toString().trim().slice(0, 180) || error.message));
            });
        child.stdin!.on('error', reject);
        child.stdin!.end(bytes);
    });
}

async function encodeHDR(directory: string, bytes: Uint8Array, preset: ConversionPreset, processor: ImageProcessor) {
    if (process.platform !== 'darwin') throw new Error('HDR 编码需要 macOS 15 或更新版本');
    const executable = join(directory, 'notes-hdr');
    const size = await native(executable, ['size'], bytes);
    const [naturalWidth, naturalHeight] = size.toString().split(' ').map(Number);
    const { imageWidth, imageHeight } = processor.calculateDesiredDimensions({ naturalWidth, naturalHeight },
        preset.resizeMode, preset.desiredWidth, preset.desiredHeight, preset.desiredLongestEdge, preset.enlargeOrReduce);
    if (preset.enlargeOrReduce === 'Reduce' && (imageWidth > naturalWidth || imageHeight > naturalHeight)) return;
    const quality = ['WEBP', 'JPEG', 'ORIGINAL'].includes(preset.outputFormat) ? preset.quality : 100;
    const result = await native(executable, [Math.max(1, Math.trunc(imageWidth)), Math.max(1, Math.trunc(imageHeight)), quality / 100].map(String), bytes);
    if (hdrMime(result) !== 'image/jpeg') throw new Error('编码结果缺少 HDR 增益图');
    return Uint8Array.from(result).buffer;
}

function animated(bytes: Uint8Array, mime: string): boolean {
    const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
    if (mime === 'image/webp') return b.toString('ascii', 12, 16) === 'VP8X' && !!(b[20] & 2);
    if (mime === 'image/png') {
        for (let i = 8; i + 12 <= b.length; i += b.readUInt32BE(i) + 12) {
            const type = b.toString('ascii', i + 4, i + 8);
            if (type === 'acTL') return true;
            if (type === 'IDAT') break;
        }
    }
    return mime === 'image/gif' || (mime === 'image/avif' && b.toString('ascii', 8, 12) === 'avis');
}

/** Only the encoder differs. Both paths share a conversion card, savings rule,
 * original-file fallback, and the host service's content-addressed cache. */
export async function publicationImage(
    source: PublicationImage & { name: string; mime: string }, settings: ImageConverterSettings, processor: ImageProcessor,
    skip: (name: string, preset: ConversionPreset) => boolean, directory: string, service: HostingService
): Promise<PublicationImage> {
    const { name, bytes } = source;
    const preset = settings.conversionPresets.find(p => p.name === settings.publicationConversionPreset);
    if (!preset) throw new Error('找不到发布转换预设，请在图片设置中重新选择。');
    if ((preset.outputFormat === 'NONE' && preset.resizeMode === 'None') || skip(name, preset)) return source;
    const hdr = settings.preserveHDR && hdrMime(bytes);
    const mime = hdr || imageMime(bytes) || source.mime;
    if (!['image/jpeg','image/avif','image/webp','image/png','image/heic','image/bmp'].includes(mime) || animated(bytes, mime)) return source;
    const policy = getRevertPolicy(settings, preset);
    // Renaming a card, changing a skip pattern or moving the source is not a re-encode.
    const { name: _label, skipConversionPatterns: _patterns, ...options } = preset;
    const key = assetId(Buffer.from(JSON.stringify([2, assetId(bytes), options, policy, settings.preserveHDR, settings.metadataMode])));
    const cached = await service.cachedVariant(key);
    if (cached) return { bytes: cached, variantKey: key };
    const format = hdr ? 'JPEG' : preset.outputFormat;
    let converted: ArrayBuffer | undefined;
    if (hdr) {
        try { converted = await encodeHDR(directory, bytes, preset, processor); }
        catch (error) {
            new Notice(`${name} 无法生成 HDR 副本，保留原图。${error instanceof Error ? error.message : error}`);
            return source;
        }
    } else {
        const file = new File([Uint8Array.from(bytes)], name, { type: mime });
        converted = await processor.processImage(file, format, preset.quality / 100, preset.colorDepth,
            preset.resizeMode, preset.desiredWidth, preset.desiredHeight, preset.desiredLongestEdge,
            preset.enlargeOrReduce, preset.allowLargerFiles, preset, settings);
    }
    if (!converted) return source;
    if (!hdr && preset.outputFormat === 'AVIF' && !imageMime(new Uint8Array(converted))) {
        throw new Error('当前图床流程不能直接发布普通 AVIF，请在图片设置中选择 WebP 或 JPEG 发布预设。');
    }
    const keep = reasonToKeepOriginal(bytes.length, converted, format, policy);
    if (keep === 'notConverted') return source;
    if (keep === 'smallSaving' && imageMime(bytes)) return { bytes, variantKey: key };
    return { bytes: new Uint8Array(converted), variantKey: key };
}
