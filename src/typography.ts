/**
 * Adapted from Contextual Typography 2.2.5, mgmeyers, GPL-3.0.
 * Original: src/main.ts. See THIRD_PARTY_NOTICES.md and licenses/.
 * Keeps the semantic wrapper tags used by themes; omits legacy paragraph rewriting.
 */
import type { Plugin } from 'obsidian';

export function tagTypography(element: HTMLElement): void {
  if (element.classList.contains('markdown-preview-view') || element.dataset.tagName) return;
  const child = element.firstElementChild as HTMLElement | null;
  if (!child) return;
  const tag = child.tagName.toLowerCase();
  element.dataset.tagName = tag;
  element.classList.add(`el-${tag}`);
  const embed = child.matches('.internal-embed, img') ? child : child.querySelector('.internal-embed, img');
  if (embed) {
    const src = embed.getAttribute('src') ?? '';
    const ext = src.split(/[?#]/)[0].split('.').pop()?.toLowerCase() ?? '';
    const type = embed.tagName === 'IMG' || /^(bmp|png|jpe?g|gif|svg|webp|avif)$/.test(ext) ? 'image'
      : /^(mp3|wav|m4a|3gp|flac|ogg|oga)$/.test(ext) ? 'audio'
      : /^(mp4|webm|ogv)$/.test(ext) ? 'video' : src.includes('#^') ? 'block' : src.includes('#') ? 'heading' : 'page';
    element.dataset.isEmbed = 'true';
    element.dataset.embedType = type;
    element.classList.add(`el-embed-${type}`);
  }
  for (const className of child.classList) {
    if (className.startsWith('block-language-')) {
      const language = className.slice('block-language-'.length);
      element.dataset.blockLanguage = language;
      element.classList.add(`el-lang-${language}`);
    }
  }
}

export function registerTypography(plugin: Plugin): void {
  document.body.classList.add('contextual-typography');
  plugin.registerMarkdownPostProcessor(tagTypography);
  plugin.register(() => document.body.classList.remove('contextual-typography'));
}
