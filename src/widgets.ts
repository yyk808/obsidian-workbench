/** Portable, declarative widgets. Keep this function self-contained: its source is
 * embedded in standalone HTML and copied to the published site. */
export function mountWidgets(scope: ParentNode): void {
  const roots = Array.from(scope.querySelectorAll<HTMLElement>('.nw-widget[data-nw-widget]'));
  if (scope.nodeType === 1 && (scope as HTMLElement).matches('.nw-widget[data-nw-widget]')) roots.unshift(scope as HTMLElement);
  for (const root of roots) {
    if (root.dataset.nwMounted === 'true') continue;
    const type = root.dataset.nwWidget;
    // Live Preview places raw HTML inside a CodeMirror editable container.
    // Keep pointer and keyboard input on the native controls.
    if (root.closest('.markdown-source-view.is-live-preview')) {
      root.querySelectorAll<HTMLElement>('button, input').forEach(control => {
        for (const eventName of ['pointerdown', 'mousedown', 'click', 'keydown']) {
          control.addEventListener(eventName, event => event.stopPropagation());
        }
      });
    }
    if (type === 'tabs') {
      const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-nw-tab]'));
      const panels = Array.from(root.querySelectorAll<HTMLElement>('[data-nw-panel]'));
      const names = new Set(tabs.map(tab => tab.dataset.nwTab));
      if (!tabs.length || !panels.length || panels.some(panel => !names.has(panel.dataset.nwPanel))) continue;
      const active = tabs.find(tab => tab.hasAttribute('data-nw-active'))?.dataset.nwTab ?? tabs[0].dataset.nwTab;
      const select = (name: string | undefined): void => {
        for (const tab of tabs) {
          const selected = tab.dataset.nwTab === name;
          tab.classList.toggle('is-active', selected);
          tab.setAttribute('aria-selected', String(selected));
          tab.tabIndex = selected ? 0 : -1;
        }
        for (const panel of panels) panel.hidden = panel.dataset.nwPanel !== name;
      };
      const list = tabs[0].parentElement;
      list?.setAttribute('role', 'tablist');
      tabs.forEach((tab, index) => {
        const panel = panels.find(item => item.dataset.nwPanel === tab.dataset.nwTab);
        if (!panel) return;
        const id = `nw-tab-${Math.random().toString(36).slice(2, 10)}-${index}`;
        tab.type = 'button';
        tab.id = id;
        tab.setAttribute('role', 'tab');
        if (!panel.id) panel.id = `${id}-panel`;
        tab.setAttribute('aria-controls', panel.id);
        panel.setAttribute('role', 'tabpanel');
        panel.setAttribute('aria-labelledby', id);
        tab.addEventListener('click', () => select(tab.dataset.nwTab));
        tab.addEventListener('keydown', event => {
          const move = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
          if (!move) return;
          event.preventDefault();
          const next = tabs[(index + move + tabs.length) % tabs.length];
          select(next.dataset.nwTab);
          next.focus();
        });
      });
      select(active);
      root.dataset.nwMounted = 'true';
    } else if (type === 'range') {
      const input = root.querySelector<HTMLInputElement>('input[type="range"]');
      const output = root.querySelector<HTMLOutputElement>('[data-nw-value]');
      if (!input || !output) continue;
      const fill = root.querySelector<HTMLElement>('[data-nw-fill]');
      const inputValue = root.querySelector<HTMLElement>('[data-nw-input-value]');
      const reset = root.querySelector<HTMLButtonElement>('[data-nw-reset]');
      const initial = input.value;
      const factor = Number(root.dataset.nwFactor ?? 1);
      const decimals = Math.max(0, Math.min(4, Number(root.dataset.nwDecimals ?? 0) || 0));
      const unit = root.dataset.nwUnit ?? '';
      const update = (): void => {
        const value = Number(input.value);
        const min = Number(input.min || 0);
        const max = Number(input.max || 100);
        const scaled = Number.isFinite(factor) ? value * factor : value;
        output.textContent = `${scaled.toFixed(decimals)}${unit}`;
        output.value = output.textContent;
        if (inputValue) inputValue.textContent = input.value;
        if (fill) fill.style.width = `${Math.max(0, Math.min(100, (value - min) / (max - min || 1) * 100))}%`;
      };
      input.addEventListener('input', update);
      if (reset) {
        reset.type = 'button';
        reset.addEventListener('click', () => { input.value = initial; update(); input.focus(); });
      }
      update();
      root.dataset.nwMounted = 'true';
    }
  }
}

export function widgetBootScript(): string {
  // tsx injects __name in nested functions during tests; esbuild's app bundle
  // does not. The small identity shim keeps both serializations executable.
  return `(()=>{const __name=fn=>fn;const widgets=${mountWidgets.toString()};const mount=root=>{widgets(root);window.NWPages?.mount(root)};window.NWWidgets={mount};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>mount(document),{once:true});else mount(document)})()`;
}
