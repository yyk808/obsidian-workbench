/** Runs inside each native HTML page, before authored scripts. No application APIs. */
export function startPage(channel: string, editable = false): void {
  const send = (type: string, extra: Record<string, unknown> = {}) => parent.postMessage({ channel, type, ...extra }, '*');
  // Text and empty space select the owning editor block; controls and drawing surfaces keep their input.
  document.addEventListener('click', event => {
    const target = event.target;
    if (!(target instanceof Element) || target.closest('button,input,select,textarea,a,canvas,svg,[contenteditable="true"],[contenteditable=""],[role="button"],[role="slider"],[role="tab"],[role="checkbox"],[role="radio"],[role="switch"],[role="combobox"],[tabindex],[data-tooltip]')) return;
    send('select-block');
  });
  if (editable) document.addEventListener('contextmenu', event => {
    event.preventDefault();
    send('context-menu', { x: event.clientX, y: event.clientY });
  });
  const pending: Promise<unknown>[] = [];
  let failed = false;
  let lastHeight = 0;
  let printSize: { width: number; height: number } | null = null;
  // Obsidian can render a note while its window is in the background, where rAF pauses.
  const nextFrame = () => new Promise<void>(resolve => {
    const timer = setTimeout(done, 50);
    const frame = requestAnimationFrame(done);
    function done() { clearTimeout(timer); cancelAnimationFrame(frame); resolve(); }
  });
  const fail = (error: unknown) => {
    failed = true;
    send('error', { message: String(error instanceof Error ? error.message : error).slice(0, 500) });
  };
  // Async initialization can register work that must finish before PDF printing.
  (window as unknown as { NWPage: unknown }).NWPage = Object.freeze({
    waitUntil: (work: Promise<unknown>) => { pending.push(Promise.resolve(work).catch(fail)); }
  });
  window.addEventListener('error', (event: Event) => {
    if (event instanceof ErrorEvent && event.message.startsWith('ResizeObserver loop')) return;
    if (event instanceof ErrorEvent) fail(event.message);
    else if (event.target instanceof HTMLScriptElement || event.target instanceof HTMLLinkElement) fail('组件依赖加载失败。');
  }, true);
  window.addEventListener('unhandledrejection', event => fail(event.reason));
  const measure = () => {
    // Body height can shrink; document.scrollHeight is at least the iframe height.
    const height = Math.ceil(document.body.getBoundingClientRect().height);
    if (height !== lastHeight) { lastHeight = height; send('height', { height }); }
  };
  window.addEventListener('message', async event => {
    if (event.source !== parent || event.data?.channel !== channel) return;
    if (event.data.type === 'prepare-print') {
      await nextFrame();
      await nextFrame();
      const bounds = document.body.getBoundingClientRect();
      printSize = { width: bounds.width, height: bounds.height };
      send('print-ready', printSize);
      return;
    }
    if (event.data.type !== 'theme') return;
    const { variables, theme } = event.data;
    for (const [key, value] of Object.entries(variables)) document.documentElement.style.setProperty(key, String(value));
    document.documentElement.dataset.theme = theme;
    window.dispatchEvent(new CustomEvent('nw:themechange', { detail: { theme } }));
    // Canvas renderers commonly listen for resize as well as theme changes.
    window.dispatchEvent(new Event('resize'));
  });
  const originalPrintStyles = { width: '', zoom: '' };
  window.addEventListener('beforeprint', () => {
    if (!printSize?.width) return;
    originalPrintStyles.width = document.body.style.width;
    originalPrintStyles.zoom = document.body.style.zoom;
    document.body.style.width = `${printSize.width}px`;
    document.body.style.zoom = String(innerWidth / printSize.width);
  });
  window.addEventListener('afterprint', () => {
    if (!printSize) return;
    document.body.style.width = originalPrintStyles.width;
    document.body.style.zoom = originalPrintStyles.zoom;
  });
  window.addEventListener('load', async () => {
    try {
      await document.fonts.ready;
      await Promise.all(Array.from(document.images, image => image.decode()));
      for (let i = 0; i < pending.length; i++) await pending[i];
      await nextFrame();
      await nextFrame();
      measure();
      let scheduled = false;
      new ResizeObserver(() => {
        if (scheduled) return;
        scheduled = true;
        void nextFrame().then(() => { scheduled = false; measure(); });
      }).observe(document.body);
      if (!failed) send('ready');
    } catch (error) { fail(error); }
  }, { once: true });
}
