import type { App } from 'obsidian';
import { bannerFromFrontmatter, type BannerData } from './banner';

interface BannerApi {
  version: 1;
  getBanner(path: string, frontmatter: Record<string, unknown>): BannerData | null;
}

export function noteBanner(app: App, path: string, frontmatter: Record<string, unknown>): BannerData | null {
  const api = (app as App & { plugins?: { plugins?: Record<string, { suiteApi?: BannerApi }> } })
    .plugins?.plugins?.['notes-banners']?.suiteApi;
  return api?.version === 1 ? api.getBanner(path, frontmatter) : bannerFromFrontmatter(frontmatter);
}
