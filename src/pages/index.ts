import baseCss from './assets/base.css';
import pageCss from './page.css';
import controls from './assets/controls.html';
import calendar from './assets/calendar.js.txt';
import floatingCore from './assets/floating-core.js.txt';
import floatingDom from './assets/floating-dom.js.txt';
import lucide from './assets/lucide.js.txt';
import { startPage } from './frame';
import { createPageRuntime, type PageAssets } from './runtime';
import { widgetBootScript } from '../widgets';
import { pagePolicy } from './policy';
import { archiveBootScript } from '../archives/viewer';
export { pagePolicy, pageShellPolicy } from './policy';

const script = (source: string) => `<script>${source.replace(/<\/script/gi, '<\\/script')}</script>`;
const utilities = controls.replace(/<script\b[^>]*\bsrc="[^"]+"[^>]*><\/script>/g, '')
  .replace('<!--__INLINE_VISUALIZATION_FRAGMENT__-->', '<!--__PAGE_CONTENT__-->');
export const pageAssets: PageAssets = {
  css: baseCss + '\n' + pageCss,
  controls: script(floatingCore) + script(floatingDom) + script(lucide) + script(calendar) + utilities,
  bootstrap: startPage.toString(),
  policy: pagePolicy
};

export { createPageRuntime };
export function documentBootScript(): string {
  const assets = JSON.stringify(pageAssets).replaceAll('<', '\\u003c');
  return `(()=>{const __name=fn=>fn;const init=()=>{window.NWPages=(${createPageRuntime.toString()})(${assets})};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init()})();\n${widgetBootScript()};\n${archiveBootScript()};`;
}
