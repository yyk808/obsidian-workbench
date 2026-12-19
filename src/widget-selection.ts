import { Menu, editorLivePreviewField, type Plugin } from 'obsidian';
import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view';
import { componentSourceEditor } from './widget-source';

const interactive = 'button,input,select,textarea,a,canvas,svg,[contenteditable="true"],[contenteditable=""],[role="button"],[role="slider"],[role="tab"],[role="checkbox"],[role="radio"],[role="switch"],[role="combobox"],[tabindex],[data-tooltip]';

/** Select rendered components through CodeMirror's native block ranges. */
export function registerWidgetSelection(plugin: Plugin): void {
  const source = componentSourceEditor(plugin.app);
  plugin.registerEditorExtension(source.extension);
  plugin.registerEditorExtension(ViewPlugin.fromClass(class {
    private readonly observer: MutationObserver;
    private readonly decorated = new Set<HTMLElement>();
    private menu: Menu | null = null;
    private destroyed = false;

    constructor(private readonly view: EditorView) {
      view.dom.addEventListener('mousedown', this.onMouseDown, true);
      view.dom.addEventListener('click', this.onClick, true);
      view.dom.addEventListener('dblclick', this.onClick, true);
      view.dom.addEventListener('contextmenu', this.onContextMenu, true);
      view.dom.addEventListener('nw:select-block', this.onFrameSelection);
      view.dom.addEventListener('nw:context-menu', this.onFrameMenu);
      this.observer = new MutationObserver(() => this.refresh());
      this.observer.observe(view.contentDOM, { childList: true, subtree: true });
      this.refresh();
    }

    private block(root: HTMLElement) {
      if (!this.view.state.field(editorLivePreviewField, false)) return null;
      const shell = root.closest<HTMLElement>('.nw-component-editor,.cm-preview-code-block,.cm-html-embed');
      if (!shell || !this.view.contentDOM.contains(shell)) return null;
      const block = shell.matches('.nw-component-editor') ? source.state(shell) : this.view.lineBlockAt(this.view.posAtDOM(shell));
      if (!block) return null;
      return block.to > block.from || shell.matches('.nw-component-editor') ? { root, shell, from: block.from, to: block.to } : null;
    }

    private target(event: Event): HTMLElement | null {
      if (!(event.target instanceof Element) || event.target.closest('.nw-component-source')) return null;
      const shell = event.target.closest('.nw-component-editor,.nw-component-block');
      return event.target.closest<HTMLElement>('.nw-widget') ?? shell?.querySelector<HTMLElement>('.nw-widget') ?? null;
    }

    private select(root: HTMLElement, extend = false): void {
      const block = this.block(root);
      if (!block) return;
      const anchor = extend ? this.view.state.selection.main.anchor : block.from;
      const head = anchor > block.from ? block.from : block.to;
      this.view.dispatch({ selection: { anchor, head }, effects: this.view.scrollSnapshot(), userEvent: 'select.pointer' });
      this.view.focus();
    }

    private onMouseDown = (event: MouseEvent): void => {
      if (event.button !== 0 || event.defaultPrevented || !(event.target instanceof Element)) return;
      const root = this.target(event);
      if (!root || !this.block(root)) return;
      const control = event.target.closest(interactive);
      if (control && root.contains(control)) return;
      event.preventDefault(); event.stopImmediatePropagation();
      this.select(root, event.shiftKey);
    };

    private onClick = (event: MouseEvent): void => {
      const root = this.target(event);
      if (!root || !this.block(root)) return;
      const control = (event.target as Element).closest(interactive);
      if (control && root.contains(control)) return;
      event.preventDefault(); event.stopImmediatePropagation();
    };

    private showMenu(root: HTMLElement, x: number, y: number): void {
      const block = this.block(root);
      if (!block) return;
      const current = source.state(block.shell);
      const editing = current?.from === block.from && current.mode === 'source';
      const doc = this.view.state.doc, scrollTop = this.view.scrollDOM.scrollTop;
      const bounds = { from: block.from, to: block.to, height: block.shell.getBoundingClientRect().height };
      this.menu?.hide();
      const menu = this.menu = new Menu();
      const surface = editing ? null : block.shell.querySelector<HTMLElement>('.nw-widget');
      surface?.classList.add('nw-widget-menu');
      menu.onHide(() => surface?.classList.remove('nw-widget-menu'));
      menu.addItem(item => item.setTitle(editing ? '切换到组件预览' : '编辑组件源码').setIcon(editing ? 'eye' : 'code-2').onClick(() => {
        // Obsidian may rebuild the native widget while dismissing the menu.
        if (!this.view.dom.isConnected || this.view.state.doc !== doc) return;
        source.toggle(this.view, bounds);
        this.view.scrollDOM.scrollTop = scrollTop;
      }));
      menu.showAtPosition({ x, y }, this.view.dom.ownerDocument);
    }

    private onContextMenu = (event: MouseEvent): void => {
      const target = event.target as HTMLElement;
      const root = target.closest<HTMLElement>('.nw-component-editor') ?? this.target(event);
      if (!root || !this.block(root)) return;
      event.preventDefault(); event.stopImmediatePropagation();
      this.showMenu(root, event.clientX, event.clientY);
    };

    private onFrameMenu = (event: Event): void => {
      if (!(event.target instanceof HTMLElement)) return;
      const { x, y } = (event as CustomEvent<{ x: number; y: number }>).detail;
      this.showMenu(event.target, x, y);
    };

    private onFrameSelection = (event: Event): void => {
      if (event.target instanceof HTMLElement && event.target.matches('.nw-page')) this.select(event.target);
    };

    private refresh(): void {
      this.view.requestMeasure({
        key: this,
        read: () => Array.from(this.view.contentDOM.querySelectorAll<HTMLElement>('.nw-widget,.nw-component-editor.is-source'))
          .map(root => this.block(root)).filter(block => block !== null)
          .map(block => ({ ...block, height: block.shell.getBoundingClientRect().height })),
        write: blocks => {
          for (const root of this.decorated) root.classList.remove('nw-widget-selected');
          this.decorated.clear();
          for (const { root, shell, from, to } of blocks) {
            shell.classList.add('nw-component-block');
            const selected = this.view.state.selection.ranges.some(range => !range.empty && range.from <= from && range.to >= to);
            root.classList.toggle('nw-widget-selected', selected);
            this.decorated.add(root);
          }
          // Own the preview as well as the source editor. Native embeds otherwise
          // reveal Markdown when focus crosses an iframe or a selection changes.
          const fresh = blocks.filter(block => !block.shell.matches('.nw-component-editor'));
          if (fresh.length) {
            const doc = this.view.state.doc;
            queueMicrotask(() => {
              if (!this.destroyed && this.view.state.doc === doc) source.preview(this.view, fresh.filter(block => block.shell.isConnected));
            });
          }
        }
      });
    }

    update(update: ViewUpdate): void {
      // Like native image selection, keep the block selection for copy/delete
      // while suppressing both CodeMirror's drawn caret and the browser caret.
      this.view.dom.classList.toggle('nw-component-selection', source.isSelected(this.view));
      if (update.docChanged || update.selectionSet || update.viewportChanged || update.geometryChanged) this.refresh();
    }

    destroy(): void {
      this.destroyed = true;
      this.observer.disconnect();
      this.menu?.hide();
      this.view.dom.classList.remove('nw-component-selection');
      this.view.dom.removeEventListener('mousedown', this.onMouseDown, true);
      this.view.dom.removeEventListener('click', this.onClick, true);
      this.view.dom.removeEventListener('dblclick', this.onClick, true);
      this.view.dom.removeEventListener('contextmenu', this.onContextMenu, true);
      this.view.dom.removeEventListener('nw:select-block', this.onFrameSelection);
      this.view.dom.removeEventListener('nw:context-menu', this.onFrameMenu);
      for (const root of this.decorated) root.classList.remove('nw-widget-selected');
      this.view.contentDOM.querySelectorAll('.nw-component-block').forEach(shell => shell.classList.remove('nw-component-block'));
    }
  }));
}
