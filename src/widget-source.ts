import { Component, MarkdownRenderer, editorInfoField, editorLivePreviewField, type App } from 'obsidian';
import { Annotation, Prec, StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';

interface SourceBlock { from: number; to: number; height: number }
interface SourceState extends SourceBlock { id: object; mode: 'source' | 'preview'; text: string; path: string }
const changeMode = StateEffect.define<SourceState>();
const sourceInput = Annotation.define<object>();

/** One inline editor owns its source range; edits still use the note's normal save/undo pipeline. */
export function componentSourceEditor(app: App) {
  const controllers = new WeakMap<HTMLElement, SourceEditor>();
  class SourceEditor {
    state!: SourceState;
    private readonly preview: HTMLDivElement;
    private readonly input: HTMLTextAreaElement;
    private component: Component | null = null;
    private rendered: string | null = null;
    private pending = false;
    private revision = 0;
    constructor(private readonly view: EditorView, readonly dom: HTMLElement) {
      dom.className = 'nw-component-editor nw-component-block markdown-rendered';
      dom.contentEditable = 'false';
      this.preview = dom.createDiv({ cls: 'nw-component-preview' });
      this.input = dom.createEl('textarea', { cls: 'nw-component-source', attr: { 'aria-label': '组件源码', spellcheck: 'false', wrap: 'off' } });
      this.input.addEventListener('input', event => {
        event.stopPropagation();
        const state = view.state.field(field).find(item => item.id === this.state.id);
        if (!state) return;
        const before = state.text, after = this.input.value;
        if (before === after) return;
        // Keep surrounding positions and the note's undo history intact.
        let start = 0, end = 0;
        while (start < Math.min(before.length, after.length) && before[start] === after[start]) start++;
        while (end < Math.min(before.length, after.length) - start && before[before.length - end - 1] === after[after.length - end - 1]) end++;
        view.dispatch({
          changes: { from: state.from + start, to: state.to - end, insert: after.slice(start, after.length - end) },
          annotations: sourceInput.of(state.id), userEvent: 'input.component', effects: view.scrollSnapshot()
        });
      });
      // Source and note share one undo history, including after the preview is reopened.
      this.input.addEventListener('keydown', event => {
        event.stopPropagation();
        if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
        const key = event.key.toLowerCase();
        if (key !== 'z' && key !== 'y') return;
        event.preventDefault();
        const editor = view.state.field(editorInfoField, false)?.editor;
        const snapshot = view.scrollSnapshot();
        if (key === 'y' || event.shiftKey) editor?.redo(); else editor?.undo();
        view.dispatch({ effects: snapshot });
      });
    }
    update(state: SourceState): void {
      this.state = state;
      const source = state.mode === 'source';
      this.dom.classList.toggle('is-source', source);
      this.dom.style.height = source || this.pending ? `${state.height}px` : '';
      this.input.hidden = !source;
      this.preview.setAttribute('aria-hidden', String(source));
      if (this.input.value !== state.text) {
        const { selectionStart, selectionEnd, scrollTop, scrollLeft } = this.input;
        this.input.value = state.text;
        this.input.setSelectionRange(selectionStart, selectionEnd);
        this.input.scrollTop = scrollTop; this.input.scrollLeft = scrollLeft;
      }
      if (!source && this.rendered !== state.text) {
        this.rendered = state.text;
        this.pending = true;
        const revision = ++this.revision;
        this.component?.unload();
        this.component = new Component(); this.component.load();
        this.preview.replaceChildren();
        // Reserve the last preview height until asynchronous HTML pages are ready.
        this.dom.style.height = `${state.height}px`;
        void MarkdownRenderer.render(app, state.text, this.preview, state.path, this.component).then(() => {
          if (revision !== this.revision) return;
          const release = () => {
            if (revision !== this.revision) return;
            const pending = this.preview.querySelector('[data-nw-page-source]:not([data-nw-page-status="ready"]):not([data-nw-page-status="error"])');
            if (pending) return;
            this.pending = false;
            if (this.input.hidden) this.dom.style.height = '';
            observer.disconnect();
          };
          const observer = new MutationObserver(release);
          observer.observe(this.preview, { subtree: true, attributes: true, childList: true });
          this.component?.register(() => observer.disconnect());
          release();
        }).catch(() => {
          if (revision !== this.revision) return;
          this.pending = false;
          this.preview.textContent = '组件预览失败，请查看源码。';
          if (this.input.hidden) this.dom.style.height = '';
        });
      }
    }
    destroy(): void { this.revision++; this.component?.unload(); }
  }
  class SourceWidget extends WidgetType {
    constructor(readonly state: SourceState) { super(); }
    eq(other: SourceWidget): boolean { return this.state === other.state; }
    get estimatedHeight(): number { return this.state.height; }
    toDOM(view: EditorView): HTMLElement {
      const dom = view.dom.ownerDocument.createElement('div');
      const controller = new SourceEditor(view, dom);
      controllers.set(dom, controller); controller.update(this.state);
      return dom;
    }
    updateDOM(dom: HTMLElement): boolean { controllers.get(dom)!.update(this.state); return true; }
    ignoreEvent(): boolean { return true; }
    destroy(dom: HTMLElement): void { controllers.get(dom)?.destroy(); controllers.delete(dom); }
  }
  const decorations = (states: SourceState[]) => Decoration.set(states.map(state => (state.from === state.to
      ? Decoration.widget({ widget: new SourceWidget(state), block: true })
      : Decoration.replace({ widget: new SourceWidget(state), block: true })).range(state.from, state.to)), true);
  const field = StateField.define<SourceState[]>({
    create: () => [],
    update(values, tr) {
      if (!tr.state.field(editorLivePreviewField, false)) return [];
      const path = tr.state.field(editorInfoField, false)?.file?.path ?? '';
      // Loading another document or deleting this block must not retain a stale editor.
      let next = values.flatMap(value => {
        if (value.path !== path) return [];
        if (!tr.docChanged) return [value];
        const ownEdit = tr.annotation(sourceInput) === value.id || value.mode === 'source' && (tr.isUserEvent('undo') || tr.isUserEvent('redo'));
        if (!ownEdit && tr.changes.touchesRange(value.from, value.to) === 'cover') return [];
        const from = tr.changes.mapPos(value.from, ownEdit ? -1 : 1), to = tr.changes.mapPos(value.to, ownEdit ? 1 : -1);
        return [{ ...value, from, to, text: tr.newDoc.sliceString(from, to) }];
      });
      for (const effect of tr.effects) if (effect.is(changeMode)) next = [...next.filter(value => value.id !== effect.value.id), effect.value];
      return next;
    },
    provide: field => EditorView.decorations.from(field, decorations)
  });
  return {
    extension: Prec.highest(field),
    state: (shell: HTMLElement) => controllers.get(shell)?.state,
    isSelected(view: EditorView): boolean {
      const { main, ranges } = view.state.selection;
      return ranges.length === 1 && !main.empty && view.state.field(field).some(block =>
        block.mode === 'preview' && main.from === block.from && main.to === block.to);
    },
    preview(view: EditorView, blocks: SourceBlock[]): void {
      const current = view.state.field(field);
      const fresh = blocks.filter(block => !current.some(item => item.from === block.from));
      if (!fresh.length) return;
      const path = view.state.field(editorInfoField, false)?.file?.path ?? '';
      view.dispatch({ effects: [view.scrollSnapshot(), ...fresh.map(({ from, to, height }) => changeMode.of({
        id: {}, from, to, height, mode: 'preview', text: view.state.doc.sliceString(from, to), path
      }))] });
    },
    toggle(view: EditorView, block: SourceBlock): void {
      const current = view.state.field(field).find(item => item.from === block.from);
      const mode = current?.mode === 'source' ? 'preview' : 'source';
      const { from, to, height } = block;
      view.dispatch({
        effects: [view.scrollSnapshot(), changeMode.of({ id: current?.id ?? {}, from, to, height, mode, text: view.state.doc.sliceString(from, to), path: view.state.field(editorInfoField, false)?.file?.path ?? '' })],
        selection: { anchor: from }
      });
      // Do not scroll the note when focusing a source editor opened from its menu.
      if (mode === 'source') Array.from(view.dom.querySelectorAll<HTMLElement>('.nw-component-editor'))
        .find(dom => controllers.get(dom)?.state.from === from)?.querySelector<HTMLTextAreaElement>('textarea')?.focus({ preventScroll: true });
    }
  };
}
