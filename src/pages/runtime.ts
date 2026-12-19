export interface PageAssets { css: string; controls: string; bootstrap: string; policy: string }

/** Shared native page host. Serialized unchanged for standalone HTML and the site. */
export function createPageRuntime(assets: PageAssets) {
  type Entry = { frame: HTMLIFrameElement; ready: Promise<void>; preparePrint: () => Promise<void>; cleanup: () => void; theme: () => void };
  const entries = new Map<HTMLElement, Entry>();
  const waiting = new Map<HTMLElement, ResizeObserver>();
  const escape = (text: string) => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
  const json = (value: unknown) => JSON.stringify(value).replaceAll('<', '\\u003c');
  const themeFor = (root: HTMLElement) => {
    const style = getComputedStyle(root);
    const probe = document.createElement('span');
    root.append(probe);
    const color = (property: string, fallback: string) => {
      probe.style.color = `var(${property}, ${fallback})`;
      return getComputedStyle(probe).color;
    };
    const foreground = color('--text-normal', style.color);
    const background = color('--background-primary', 'Canvas');
    const accent = color('--interactive-accent', foreground);
    const secondary = color('--background-secondary', background);
    const muted = color('--text-muted', foreground);
    const border = color('--background-modifier-border', muted);
    const variables: Record<string, string> = {
      '--background': background, '--foreground': foreground,
      '--card': secondary, '--card-foreground': foreground,
      '--popover': secondary, '--popover-foreground': foreground,
      '--primary': accent, '--primary-foreground': color('--text-on-accent', background),
      '--secondary': secondary, '--secondary-foreground': foreground,
      '--muted': secondary, '--muted-foreground': muted,
      '--accent': secondary, '--accent-foreground': accent,
      '--destructive': color('--text-error', accent), '--border': border, '--input': border, '--ring': accent,
      '--font-sans': style.fontFamily, '--font-size-base': style.fontSize,
      '--font-mono': style.getPropertyValue('--font-monospace').trim() || 'monospace',
      '--nw-viz-foreground': foreground, '--nw-viz-muted': muted, '--nw-viz-grid': border,
      '--nw-viz-track': secondary, '--nw-viz-accent': accent
    };
    const names = ['blue', 'orange', 'green', 'red', 'purple', 'yellow'];
    names.forEach((name, i) => {
      variables[`--${name}`] = color(`--color-${name}`, `color-mix(in srgb, ${accent} ${85 - i * 12}%, ${foreground})`);
    });
    variables['--viz-series-1'] = accent;
    ['orange', 'green', 'red', 'purple', 'blue'].forEach((name, i) => { variables[`--viz-series-${i + 2}`] = variables[`--${name}`]; });
    probe.remove();
    const theme = root.closest('.theme-light, .theme-dark')?.classList.contains('theme-dark') ? 'dark' : 'light';
    return { variables, theme };
  };
  const unmount = (root: HTMLElement) => {
    waiting.get(root)?.disconnect(); waiting.delete(root);
    entries.get(root)?.cleanup(); entries.delete(root);
  };
  const mount = (scope: ParentNode) => {
    const roots = Array.from(scope.querySelectorAll<HTMLElement>('[data-nw-page-source]'));
    if (scope instanceof HTMLElement && scope.matches('[data-nw-page-source]')) roots.unshift(scope);
    for (const root of roots) {
      if (!root.isConnected || entries.has(root) || root.closest('.nw-render-host')) continue;
      // Editors keep a hidden copy of the other view. Scripts must start with a real width.
      if (!root.getBoundingClientRect().width) {
        if (!waiting.has(root)) {
          const observer = new ResizeObserver(() => {
            if (!root.isConnected || !root.getBoundingClientRect().width) return;
            observer.disconnect(); waiting.delete(root); mount(root);
          });
          waiting.set(root, observer); observer.observe(root);
        }
        continue;
      }
      waiting.get(root)?.disconnect(); waiting.delete(root);
      const source = root.dataset.nwPageSource ?? '';
      if (new TextEncoder().encode(source).length > 1_000_000) {
        root.dataset.nwPageStatus = 'error'; root.textContent = '组件内容超过 1 MB。'; continue;
      }
      root.replaceChildren();
      const frame = document.createElement('iframe');
      frame.className = 'nw-page-frame';
      frame.title = root.getAttribute('aria-label') || '交互页面';
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.referrerPolicy = 'no-referrer';
      const channel = Array.from(crypto.getRandomValues(new Uint32Array(4)), value => value.toString(16)).join('-');
      let printSize: { width: number; height: number } | null = null;
      let printDone: (() => void) | undefined;
      let resolve!: () => void;
      let reject!: (error: Error) => void;
      const ready = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
      // Export awaits ready; live rendering reports errors in the component itself.
      void ready.catch(() => {});
      const status = document.createElement('div');
      status.className = 'nw-page-status';
      status.setAttribute('role', 'alert');
      status.hidden = true;
      const error = (message: string) => {
        clearTimeout(timer);
        root.dataset.nwPageStatus = 'error';
        status.hidden = false; status.textContent = message;
        reject(new Error(message));
      };
      const timer = setTimeout(() => error('交互页面加载超时，请检查脚本或外部依赖。'), 20000);
      const message = (event: MessageEvent) => {
        if (event.source !== frame.contentWindow || event.data?.channel !== channel) return;
        const data = event.data;
        if (data.type === 'select-block') {
          root.dispatchEvent(new CustomEvent('nw:select-block', { bubbles: true }));
          return;
        }
        if (data.type === 'context-menu' && Number.isFinite(data.x) && Number.isFinite(data.y)) {
          const rect = frame.getBoundingClientRect();
          root.dispatchEvent(new CustomEvent('nw:context-menu', { bubbles: true, detail: { x: rect.left + data.x, y: rect.top + data.y } }));
          return;
        }
        if (data.type === 'print-ready' && Number.isFinite(data.width) && data.width > 0 && Number.isFinite(data.height) && data.height >= 0 && data.height <= 30000) {
          printSize = { width: data.width, height: data.height }; printDone?.();
        } else if (data.type === 'height' && Number.isFinite(data.height) && data.height >= 0 && data.height <= 30000) {
          frame.style.height = `${Math.max(1, data.height)}px`;
        } else if (data.type === 'error') error(String(data.message).slice(0, 500));
        else if (data.type === 'ready' && root.dataset.nwPageStatus !== 'error') {
          clearTimeout(timer); root.dataset.nwPageStatus = 'ready'; resolve();
        }
      };
      window.addEventListener('message', message);
      const beforePrint = () => {
        if (printSize) frame.style.height = `${Math.ceil(printSize.height * frame.getBoundingClientRect().width / printSize.width)}px`;
      };
      const afterPrint = () => { if (printSize) frame.style.height = `${Math.ceil(printSize.height)}px`; };
      window.addEventListener('beforeprint', beforePrint);
      window.addEventListener('afterprint', afterPrint);
      let previousTheme = '';
      const theme = () => {
        const next = themeFor(root);
        const serialized = json(next);
        if (serialized === previousTheme) return;
        previousTheme = serialized;
        frame.contentWindow?.postMessage({ channel, type: 'theme', ...next }, '*');
      };
      const initial = themeFor(root);
      const variables = Object.entries(initial.variables).map(([key, value]) => `${key}:${value}`).join(';');
      const bootstrap = `(${assets.bootstrap})(${json(channel)},${!!root.closest('.markdown-source-view.is-live-preview')})`;
      frame.srcdoc = `<!doctype html><html lang="zh-CN" data-theme="${initial.theme}" style="${escape(variables)}"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${escape(assets.policy)}"><style>${assets.css.replace(/<\/style/gi, '<\\/style')}</style><script>${bootstrap.replace(/<\/script/gi, '<\\/script')}</script></head><body>${assets.controls.replace('<!--__PAGE_CONTENT__-->', () => source)}</body></html>`;
      root.dataset.nwPageStatus = 'loading';
      root.append(frame, status);
      const preparePrint = () => new Promise<void>((resolvePrint, rejectPrint) => {
        const deadline = setTimeout(() => rejectPrint(new Error('交互页面未响应打印准备。')), 5000);
        printDone = () => { clearTimeout(deadline); resolvePrint(); };
        frame.contentWindow?.postMessage({ channel, type: 'prepare-print' }, '*');
      });
      entries.set(root, { frame, ready, theme, preparePrint, cleanup: () => {
        clearTimeout(timer); window.removeEventListener('message', message);
        window.removeEventListener('beforeprint', beforePrint); window.removeEventListener('afterprint', afterPrint); printDone?.();
        frame.remove(); status.remove(); resolve(); delete root.dataset.nwPageStatus;
      } });
    }
  };
  const themeObserver = new MutationObserver(() => entries.forEach(entry => entry.theme()));
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
  themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
  const stylesObserver = new MutationObserver(() => entries.forEach(entry => entry.theme()));
  stylesObserver.observe(document.head, { childList: true, subtree: true, characterData: true });
  const removalObserver = new MutationObserver(records => {
    for (const root of entries.keys()) if (!root.isConnected) unmount(root);
    for (const root of waiting.keys()) if (!root.isConnected) unmount(root);
    // Live Preview may stage or clone a rendered block before putting it in the editor.
    for (const record of records) for (const node of record.addedNodes) {
      if (node instanceof HTMLElement && node.isConnected) mount(node);
    }
  });
  removalObserver.observe(document.body, { childList: true, subtree: true });
  const ready = async () => {
    const error = document.querySelector<HTMLElement>('[data-nw-page-status="error"]');
    if (error) throw new Error(error.querySelector('.nw-page-status')?.textContent || error.textContent || '交互页面渲染失败。');
    await Promise.all(Array.from(entries.values(), entry => entry.ready));
    for (const root of entries.keys()) if (root.dataset.nwPageStatus === 'error') throw new Error(root.querySelector('.nw-page-status')?.textContent || '交互页面渲染失败。');
  };
  const preparePrint = async () => { await ready(); await Promise.all(Array.from(entries.values(), entry => entry.preparePrint())); };
  return { mount, unmount, ready, preparePrint, dispose: () => {
    themeObserver.disconnect(); stylesObserver.disconnect(); removalObserver.disconnect();
    for (const root of entries.keys()) unmount(root);
    for (const root of waiting.keys()) unmount(root);
  } };
}
