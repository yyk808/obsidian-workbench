import type { ConversionPreset, ImageConverterSettings } from './types';

// An ordinary, editable conversion card. Only the selection is specific to publishing.
export function blogPreset(): ConversionPreset {
    return {
        name: '博客配图', outputFormat: 'WEBP', quality: 75, colorDepth: 1,
        resizeMode: 'Width', desiredWidth: 1600, desiredHeight: 1200, desiredLongestEdge: 1600,
        enlargeOrReduce: 'Reduce', allowLargerFiles: false, skipConversionPatterns: '',
        revertToOriginalIfLarger: true, minimumCompressionSavingsInKB: 30,
    };
}

export function migrateBlogPreset(loaded: Partial<ImageConverterSettings>, settings: ImageConverterSettings): boolean {
    if (loaded.publicationConversionPreset !== undefined || !loaded.conversionPresets) return false;
    const preset = blogPreset();
    const base = preset.name;
    for (let i = 2; settings.conversionPresets.some(p => p.name === preset.name); i++) preset.name = base + ' ' + i;
    settings.conversionPresets.push(preset);
    settings.publicationConversionPreset = preset.name;
    return true;
}

export function rebindConversion(settings: ImageConverterSettings, previous: string, next: string): void {
    if (settings.publicationConversionPreset === previous) settings.publicationConversionPreset = next;
    if (settings.selectedConversionPreset === previous) settings.selectedConversionPreset = next;
    for (const group of settings.globalPresets) if (group.conversionPreset === previous) group.conversionPreset = next;
}
