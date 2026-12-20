import { AbstractInputSuggest, getAllTags, Notice, setIcon, type App, type EventRef, type Plugin } from 'obsidian';
import { isPrivatePath } from '../private/policy';
import { availableTags, booleanChoices, channelChoices, tagHistory, tagIdentity, tagList, type TagChoice } from './model';
import { choiceControl, protectionControl } from './controls';
import { compatibleRegistry, patchPropertyWidgets, type PropertyContext, type PropertyControl, type PropertyRegistry, type PropertyWidget } from './native';

class TagHistorySuggest extends AbstractInputSuggest<TagChoice> {
  private ended = false;
  constructor(app: App, input: HTMLInputElement, private history: TagChoice[], private selected: () => string[],
    private choose: (tag: string) => void, private finish: () => void) {
    super(app, input);
    this.limit = 80;
  }
  getSuggestions(query: string): TagChoice[] { return availableTags(this.history, this.selected(), query); }
  renderSuggestion(item: TagChoice, el: HTMLElement): void {
    el.createSpan({ text: '#' + item.tag });
    el.createSpan({ cls: 'nw-property-tag-count', text: `${item.count} 篇文稿` });
  }
  selectSuggestion(item: TagChoice, event: MouseEvent | KeyboardEvent): void {
    event.preventDefault(); event.stopPropagation();
    this.choose(item.tag);
    this.close();
  }
  close(): void {
    super.close();
    if (!this.ended) { this.ended = true; this.finish(); }
  }
}

export class PropertyEnhancements {
  private restore?: () => void;
  private registry?: PropertyRegistry;
  private readonly openPickers = new Set<TagHistorySuggest>();
  private warned = false;

  constructor(private plugin: Plugin) { plugin.register(() => this.setEnabled(false)); }

  setEnabled(enabled: boolean): void {
    if (enabled === Boolean(this.restore)) return;
    if (!enabled) {
      for (const picker of [...this.openPickers]) picker.close();
      this.restore?.(); this.restore = undefined;
      this.refresh();
      return;
    }
    const registry = (this.plugin.app as App & { metadataTypeManager?: unknown }).metadataTypeManager;
    if (!compatibleRegistry(registry)) {
      this.report(new Error('属性组件接口不兼容'));
      return;
    }
    this.registry = registry;
    this.restore = patchPropertyWidgets(registry, (widget, original, container, value, context) => {
      if (isPrivatePath(context.sourcePath)) return;
      if (context.key === 'protect') return protectionControl(container, context, value);
      if (context.key === 'channel') return choiceControl(container, context, 'channel', channelChoices(value));
      if (context.key === 'publish' || context.key === 'draft' || widget.type === 'checkbox' || typeof value === 'boolean') {
        return choiceControl(container, context, 'boolean', booleanChoices(value));
      }
      if (context.key === 'tags' && widget.type === 'tags' && tagList(value)) {
        return this.tagsControl(widget, original, container, value, context);
      }
    }, error => this.report(error));
    this.refresh();
  }

  private refresh(): void {
    if (!this.registry) return;
    for (const key of new Set([...Object.keys(this.registry.properties), 'publish', 'draft', 'channel', 'tags', 'protect'])) {
      this.registry.trigger('changed', key);
    }
  }

  private report(error: unknown): void {
    console.error('写作工坊属性增强：', error);
    if (!this.warned) {
      this.warned = true;
      new Notice('属性增强暂不可用，已保留 Obsidian 原生编辑。');
    }
  }

  private tagsControl(widget: PropertyWidget, original: PropertyWidget['render'], container: HTMLElement,
    value: unknown, context: PropertyContext): PropertyControl {
    const wrapper = container.createDiv({ cls: 'nw-property-tags' });
    const nativeHost = wrapper.createDiv({ cls: 'nw-property-tags-native' });
    let selected = tagList(value)!;
    const control = original.call(widget, nativeHost, value, {
      ...context,
      onChange: next => { selected = tagList(next) ?? selected; context.onChange(next); }
    });
    if (typeof control.setValue !== 'function') throw new Error('标签组件缺少 setValue');
    const button = wrapper.createEl('button', {
      cls: 'clickable-icon nw-property-tag-button',
      attr: { type: 'button', 'aria-label': '选择已有标签', title: '选择已有标签', 'aria-expanded': 'false' }
    });
    setIcon(button, 'list-filter');
    let picker: TagHistorySuggest | undefined;
    button.addEventListener('click', event => {
      event.preventDefault(); event.stopPropagation();
      if (picker) { picker.close(); return; }
      const input = wrapper.createEl('input', {
        cls: 'nw-property-tag-search',
        attr: { type: 'search', placeholder: '搜索已有标签…', 'aria-label': '搜索已有标签' }
      });
      button.setAttribute('aria-expanded', 'true');
      const history = tagHistory(this.plugin.app.vault.getMarkdownFiles().filter(file => !isPrivatePath(file.path)).map(file => {
        const cache = this.plugin.app.metadataCache.getFileCache(file);
        return cache ? getAllTags(cache) ?? [] : [];
      }));
      const observer = new MutationObserver(() => { if (!wrapper.isConnected) picker?.close(); });
      let changeRef: EventRef | undefined;
      picker = new TagHistorySuggest(this.plugin.app, input, history, () => selected, tag => {
        if (!wrapper.isConnected || selected.some(value => tagIdentity(value) === tagIdentity(tag))) return;
        control.setValue!([...selected, tag]);
      }, () => {
        observer.disconnect();
        if (changeRef) this.plugin.app.metadataCache.offref(changeRef);
        const wasFocused = input.ownerDocument.activeElement === input;
        input.remove(); button.setAttribute('aria-expanded', 'false');
        if (picker) this.openPickers.delete(picker);
        picker = undefined;
        if (wasFocused && button.isConnected) button.focus();
      });
      this.openPickers.add(picker);
      // A different editor can update the same note while this search is open.
      // Close the stale chooser before it can replace those newer tags.
      changeRef = this.plugin.app.metadataCache.on('changed', (file, _data, cache) => {
        if (file.path === context.sourcePath && JSON.stringify(tagList(cache.frontmatter?.[context.key])) !== JSON.stringify(selected)) {
          picker?.close();
          button.blur();
        }
      });
      observer.observe(wrapper.ownerDocument.body, { childList: true, subtree: true });
      input.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); picker?.close(); }
      });
      input.focus();
    });
    return control;
  }
}
