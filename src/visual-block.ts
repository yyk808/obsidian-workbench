import { MarkdownRenderChild, MarkdownRenderer, type MarkdownPostProcessorContext, type Plugin } from 'obsidian';
import { createPageRuntime, pageAssets } from './pages';

/** Native HTML pages and the existing static Markdown/SVG block. */
export function registerVisualBlock(plugin: Plugin): void {
  const pages = createPageRuntime(pageAssets);
  plugin.register(() => pages.dispose());
  const renderPage = (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
    const root = el.createDiv({ cls: 'nw-widget nw-page', attr: { 'data-nw-widget': 'page', 'data-nw-page-source': source } });
    const child = new MarkdownRenderChild(root);
    ctx.addChild(child);
    child.register(() => pages.unmount(root));
    pages.mount(root);
  };
  plugin.registerMarkdownCodeBlockProcessor('nw-page', renderPage);
  plugin.registerMarkdownCodeBlockProcessor('nw-viz', async (source, el, ctx) => {
    // Existing static Markdown blocks keep their rendering; scripts use the native page renderer.
    if (/<script\b/i.test(source)) { renderPage(source, el, ctx); return; }
    const root = el.createDiv({ cls: 'nw-widget nw-viz' });
    const child = new MarkdownRenderChild(root);
    ctx.addChild(child);
    await MarkdownRenderer.render(plugin.app, source, root, ctx.sourcePath, child);
  });
}
