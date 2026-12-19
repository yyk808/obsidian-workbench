import { Setting } from 'obsidian';

import { settingsText } from '@/i18n/settingsText';

const ALL_PROVIDERS_KEY = 'all';
const VISIBLE_MODELS_DESCRIPTION = ('Choose which models are available in the chat selector. Drag to reorder them; the provider uses the first currently usable model as its default. Select at least one model to use this provider.');

export function reorderProviderModelIds(
  selectedIds: readonly string[],
  modelId: string,
  targetIndex: number,
): string[] {
  const currentIndex = selectedIds.indexOf(modelId);
  if (currentIndex < 0) {
    return [...selectedIds];
  }

  const next = [...selectedIds];
  next.splice(currentIndex, 1);
  const boundedIndex = Math.max(0, Math.min(targetIndex, next.length));
  next.splice(boundedIndex, 0, modelId);
  return next;
}

export interface ProviderModelPickerModel {
  aliasPlaceholder?: string;
  catalogBadge?: string;
  description?: string;
  id: string;
  isAvailable?: boolean;
  name: string;
  providerKey?: string;
  providerLabel?: string;
  unavailableMessage?: string;
  unavailableTitle?: string;
}

export interface ProviderModelPickerState {
  aliases: Record<string, string>;
  defaultModelId?: string | null;
  discoveredCount: number;
  models: ProviderModelPickerModel[];
  selectedIds: string[];
}

export interface ProviderModelPickerController {
  refresh(): void;
}

export interface ProviderModelPickerOptions {
  checkCatalogFreshnessWhenCached?: boolean;
  container: HTMLElement;
  emptyCatalogText: string;
  failedCatalogText: string;
  getState(): ProviderModelPickerState;
  initiallyOpen?: boolean;
  loadCatalog(force: boolean): Promise<'empty' | 'failed' | 'loaded'>;
  loadCatalogOnRender?: boolean;
  loadingCatalogText: string;
  modifier: string;
  onAliasesChange(aliases: Record<string, string>): Promise<void>;
  onModelSelected?(model: ProviderModelPickerModel): Promise<void>;
  onSelectedIdsChange(selectedIds: string[]): Promise<void>;
  providerName: string;
  searchPlaceholder?: string;
}

export function renderProviderModelPicker(
  options: ProviderModelPickerOptions,
): ProviderModelPickerController {
  const visibleModelsSetting = new Setting(options.container)
    .setName(settingsText('Visible models'))
    .setDesc(settingsText(VISIBLE_MODELS_DESCRIPTION));
  visibleModelsSetting.settingEl.addClass('claudian-provider-model-picker-setting');

  const pickerEl = options.container.createDiv({
    cls: `claudian-provider-model-picker claudian-provider-model-picker--${options.modifier}`,
  });
  let searchQuery = '';
  let providerFilter = ALL_PROVIDERS_KEY;
  let loadingCatalog = false;
  let catalogLoadFailed = false;
  let draggedModelId: string | null = null;

  const summaryEl = pickerEl.createDiv({ cls: 'claudian-provider-model-picker-summary' });
  const selectedEl = pickerEl.createDiv({ cls: 'claudian-provider-model-picker-selected' });
  const catalogEl = pickerEl.createEl('details', { cls: 'claudian-provider-model-picker-catalog' });
  catalogEl.open = options.initiallyOpen ?? options.getState().selectedIds.length === 0;

  const catalogSummaryEl = catalogEl.createEl('summary', {
    cls: 'claudian-provider-model-picker-catalog-summary',
  });
  catalogSummaryEl.createSpan({
    cls: 'claudian-provider-model-picker-catalog-caret',
    text: '▸',
  });
  catalogSummaryEl.createSpan({
    cls: 'claudian-provider-model-picker-catalog-title',
    text: settingsText('Browse models'),
  });
  const catalogSummaryCountEl = catalogSummaryEl.createSpan({
    cls: 'claudian-provider-model-picker-catalog-count',
  });

  const controlsEl = catalogEl.createDiv({ cls: 'claudian-provider-model-picker-controls' });
  const searchInput = controlsEl.createEl('input', {
    cls: 'claudian-provider-model-picker-search',
    type: 'search',
  });
  searchInput.placeholder = options.searchPlaceholder ?? settingsText('Filter by model, provider, or ID...');
  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value.trim().toLowerCase();
    renderList();
  });

  const providerSelectEl = controlsEl.createEl('select', {
    cls: 'claudian-provider-model-picker-provider',
  });
  providerSelectEl.addEventListener('change', () => {
    providerFilter = providerSelectEl.value;
    renderList();
  });

  const catalogActionEl = controlsEl.createEl('button', {
    cls: 'claudian-provider-model-picker-action',
    text: settingsText('Discover'),
  });
  catalogActionEl.setAttribute('type', 'button');
  catalogActionEl.addEventListener('click', () => {
    void loadCatalog(true);
  });

  const listEl = catalogEl.createDiv({ cls: 'claudian-provider-model-picker-list' });

  const renderSummary = (): void => {
    summaryEl.empty();
    const state = options.getState();
    const providerCount = new Set(
      state.models.map(model => model.providerKey).filter((key): key is string => Boolean(key)),
    ).size;

    summaryEl.createSpan({ text: settingsText('Visible: ') });
    summaryEl.createSpan({
      cls: 'claudian-provider-model-picker-summary-value',
      text: String(state.selectedIds.length),
    });
    summaryEl.createSpan({
      text: providerCount > 0
        ? settingsText(" of {0} discovered | {1} {2}", [state.discoveredCount, providerCount, providerCount === 1 ? settingsText('provider') : settingsText('providers')])
        : settingsText(" of {0} discovered", [state.discoveredCount]),
    });

    catalogSummaryCountEl.setText(
      loadingCatalog
        ? settingsText('Loading models...')
        : state.discoveredCount > 0
        ? settingsText("{0} available", [state.discoveredCount])
        : settingsText('No models discovered yet'),
    );
    catalogActionEl.disabled = loadingCatalog;
    catalogActionEl.setText(
      loadingCatalog
        ? settingsText('Loading...')
        : state.discoveredCount > 0
        ? settingsText('Refresh')
        : settingsText('Discover'),
    );
  };

  const persistAlias = async (modelId: string, value: string): Promise<void> => {
    const state = options.getState();
    const existing = state.aliases[modelId] ?? '';
    const next = value.trim();
    if (next === existing) {
      return;
    }

    const aliases = { ...state.aliases };
    if (next) {
      aliases[modelId] = next;
    } else {
      delete aliases[modelId];
    }
    await options.onAliasesChange(aliases);
    renderSelected();
  };

  const renderSelected = (): void => {
    selectedEl.empty();
    const state = options.getState();
    if (state.selectedIds.length === 0) {
      selectedEl.toggleClass('claudian-hidden', true);
      return;
    }

    selectedEl.toggleClass('claudian-hidden', false);
    const modelsById = new Map(state.models.map(model => [model.id, model] as const));
    const defaultModelId = state.defaultModelId === undefined
      ? state.selectedIds[0]
      : state.defaultModelId;
    const headerEl = selectedEl.createDiv({ cls: 'claudian-provider-model-picker-selected-header' });
    headerEl.createSpan({
      cls: 'claudian-provider-model-picker-selected-label',
      text: settingsText("Selected ({0})", [state.selectedIds.length]),
    });
    const clearAllButton = headerEl.createEl('button', {
      cls: 'claudian-provider-model-picker-selected-clear',
      text: settingsText('Clear all'),
    });
    clearAllButton.setAttribute('type', 'button');
    clearAllButton.setAttribute('aria-label', settingsText("Clear all selected {0} models", [options.providerName]));
    clearAllButton.addEventListener('click', () => {
      void persistSelectedIds([]);
    });

    const rowsEl = selectedEl.createDiv({ cls: 'claudian-provider-model-picker-selected-rows' });
    for (const modelId of state.selectedIds) {
      const model = modelsById.get(modelId) ?? {
        id: modelId,
        isAvailable: false,
        name: modelId,
      };
      const defaultLabel = model.aliasPlaceholder
        ?? (model.providerLabel ? `${model.providerLabel}/${model.name}` : model.name);
      const rowEl = rowsEl.createDiv({ cls: 'claudian-provider-model-picker-selected-row' });
      rowEl.setAttribute('data-model-id', modelId);
      if (model.isAvailable === false) {
        rowEl.classList.add('claudian-provider-model-picker-selected-row--unavailable');
      }

      rowEl.addEventListener('dragover', (event) => {
        if (!draggedModelId || draggedModelId === modelId) {
          return;
        }
        event.preventDefault();
        rowEl.classList.add('claudian-provider-model-picker-selected-row--drop-target');
      });
      rowEl.addEventListener('dragleave', () => {
        rowEl.classList.remove('claudian-provider-model-picker-selected-row--drop-target');
      });
      rowEl.addEventListener('drop', (event) => {
        event.preventDefault();
        rowEl.classList.remove('claudian-provider-model-picker-selected-row--drop-target');
        const sourceModelId = draggedModelId ?? event.dataTransfer?.getData('text/plain') ?? '';
        draggedModelId = null;
        if (!sourceModelId || sourceModelId === modelId) {
          return;
        }
        const targetIndex = options.getState().selectedIds.indexOf(modelId);
        void persistSelectedIds(reorderProviderModelIds(
          options.getState().selectedIds,
          sourceModelId,
          targetIndex,
        ));
      });

      const dragHandle = rowEl.createEl('button', {
        cls: 'claudian-provider-model-picker-selected-drag',
        text: '⋮⋮',
      });
      dragHandle.setAttribute('type', 'button');
      dragHandle.setAttribute(
        'aria-label',
        settingsText("Reorder {0}; drag or use the Up and Down Arrow keys", [defaultLabel]),
      );
      dragHandle.setAttribute('title', settingsText('Drag or use arrow keys to reorder'));
      dragHandle.draggable = state.selectedIds.length > 1;
      dragHandle.addEventListener('dragstart', (event) => {
        draggedModelId = modelId;
        rowEl.classList.add('claudian-provider-model-picker-selected-row--dragging');
        event.dataTransfer?.setData('text/plain', modelId);
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move';
        }
      });
      dragHandle.addEventListener('dragend', () => {
        draggedModelId = null;
        rowEl.classList.remove('claudian-provider-model-picker-selected-row--dragging');
      });
      dragHandle.addEventListener('keydown', (event) => {
        const offset = event.key === 'ArrowUp'
          ? -1
          : event.key === 'ArrowDown'
          ? 1
          : 0;
        if (offset === 0) {
          return;
        }

        event.preventDefault();
        const selectedIds = options.getState().selectedIds;
        const currentIndex = selectedIds.indexOf(modelId);
        const targetIndex = currentIndex + offset;
        if (currentIndex < 0 || targetIndex < 0 || targetIndex >= selectedIds.length) {
          return;
        }
        void persistSelectedIds(reorderProviderModelIds(
          selectedIds,
          modelId,
          targetIndex,
        ));
      });

      const infoEl = rowEl.createDiv({ cls: 'claudian-provider-model-picker-selected-info' });
      const titleEl = infoEl.createDiv({ cls: 'claudian-provider-model-picker-selected-title' });
      if (model.providerLabel) {
        titleEl.createSpan({
          cls: 'claudian-provider-model-picker-selected-badge',
          text: model.providerLabel,
        });
      }
      titleEl.createSpan({
        cls: 'claudian-provider-model-picker-selected-name',
        text: model.name,
      });
      if (modelId === defaultModelId) {
        titleEl.createSpan({
          cls: 'claudian-provider-model-picker-selected-default',
          text: settingsText('Default'),
        });
      }
      if (model.isAvailable === false && model.unavailableMessage) {
        infoEl.createDiv({
          cls: 'claudian-provider-model-picker-selected-unavailable',
          text: model.unavailableMessage,
        });
      }
      infoEl.createDiv({
        cls: 'claudian-provider-model-picker-selected-id',
        text: model.id,
      });

      const rowControlsEl = rowEl.createDiv({ cls: 'claudian-provider-model-picker-selected-controls' });
      const aliasFieldEl = rowControlsEl.createEl('label', {
        cls: 'claudian-provider-model-picker-selected-alias-field',
      });
      aliasFieldEl.createSpan({
        cls: 'claudian-provider-model-picker-selected-alias-label',
        text: settingsText('Alias (optional)'),
      });
      const aliasInput = aliasFieldEl.createEl('input', {
        cls: 'claudian-provider-model-picker-selected-alias',
        type: 'text',
      });
      aliasInput.placeholder = defaultLabel;
      aliasInput.value = state.aliases[model.id] ?? '';
      aliasInput.setAttribute('aria-label', settingsText("Alias for {0}", [defaultLabel]));
      aliasInput.title = settingsText('Custom label shown in the model selector. Leave empty to use the default.');
      aliasInput.addEventListener('blur', () => {
        void persistAlias(model.id, aliasInput.value);
      });
      aliasInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          aliasInput.blur();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          aliasInput.value = options.getState().aliases[model.id] ?? '';
          aliasInput.blur();
        }
      });

      const removeButton = rowControlsEl.createEl('button', {
        cls: 'claudian-provider-model-picker-selected-remove',
        text: '×',
      });
      removeButton.setAttribute('type', 'button');
      removeButton.setAttribute('aria-label', settingsText("Remove {0}", [defaultLabel]));
      removeButton.addEventListener('click', () => {
        void persistSelectedIds(options.getState().selectedIds.filter(id => id !== model.id));
      });
    }
  };

  const renderProviderSelect = (): void => {
    const providers = new Map<string, { count: number; label: string }>();
    const models = options.getState().models;
    for (const model of models) {
      if (!model.providerKey || !model.providerLabel) {
        continue;
      }
      const existing = providers.get(model.providerKey);
      if (existing) {
        existing.count += 1;
      } else {
        providers.set(model.providerKey, { count: 1, label: model.providerLabel });
      }
    }

    providerSelectEl.toggleClass('claudian-hidden', providers.size === 0);
    providerSelectEl.empty();
    providerSelectEl.createEl('option', {
      text: settingsText("All providers ({0})", [models.length]),
      value: ALL_PROVIDERS_KEY,
    });
    for (const [key, { count, label }] of Array.from(providers.entries())
      .sort(([, left], [, right]) => left.label.localeCompare(right.label))) {
      providerSelectEl.createEl('option', {
        text: `${label} (${count})`,
        value: key,
      });
    }

    if (providerFilter !== ALL_PROVIDERS_KEY && !providers.has(providerFilter)) {
      providerFilter = ALL_PROVIDERS_KEY;
    }
    providerSelectEl.value = providerFilter;
  };

  const matchesFilter = (model: ProviderModelPickerModel): boolean => {
    if (providerFilter !== ALL_PROVIDERS_KEY && model.providerKey !== providerFilter) {
      return false;
    }
    if (!searchQuery) {
      return true;
    }

    return [model.id, model.name, model.providerLabel ?? '', model.description ?? '']
      .some(value => value.toLowerCase().includes(searchQuery));
  };

  const persistSelectedIds = async (selectedIds: string[]): Promise<void> => {
    await options.onSelectedIdsChange(selectedIds);
    renderAll();
  };

  const renderList = (): void => {
    listEl.empty();
    const state = options.getState();
    const selectedIds = new Set(state.selectedIds);
    const models = state.models.filter(matchesFilter);

    if (models.length === 0) {
      listEl.createDiv({
        cls: 'claudian-provider-model-picker-empty',
        text: loadingCatalog
          ? options.loadingCatalogText
          : catalogLoadFailed
          ? options.failedCatalogText
          : state.models.length === 0
          ? options.emptyCatalogText
          : settingsText('No models match your filter.'),
      });
      return;
    }

    for (const model of models) {
      const rowEl = listEl.createEl('label', { cls: 'claudian-provider-model-picker-row' });
      const isSelected = selectedIds.has(model.id);
      if (isSelected) {
        rowEl.classList.add('claudian-provider-model-picker-row--selected');
      }
      rowEl.title = model.id;

      const checkboxEl = rowEl.createEl('input', { type: 'checkbox' });
      checkboxEl.checked = isSelected;
      const persistSelection = async (): Promise<void> => {
        const selecting = checkboxEl.checked;
        const currentIds = options.getState().selectedIds;
        const nextIds = selecting
          ? [...currentIds, model.id]
          : currentIds.filter(id => id !== model.id);
        await persistSelectedIds(nextIds);
        if (selecting) {
          await options.onModelSelected?.(model);
        }
      };
      checkboxEl.addEventListener('change', () => {
        void persistSelection();
      });

      const textEl = rowEl.createDiv({ cls: 'claudian-provider-model-picker-row-text' });
      const headerEl = textEl.createDiv({ cls: 'claudian-provider-model-picker-row-header' });
      headerEl.createSpan({
        cls: 'claudian-provider-model-picker-row-name',
        text: model.name,
      });
      const badgeLabel = model.isAvailable === false
        ? settingsText('Unavailable')
        : model.catalogBadge ?? model.providerLabel;
      if (badgeLabel) {
        const badgeEl = headerEl.createSpan({
          cls: 'claudian-provider-model-picker-row-badge',
          text: badgeLabel,
        });
        if (model.isAvailable === false) {
          badgeEl.classList.add('claudian-provider-model-picker-row-badge--unavailable');
          badgeEl.title = model.unavailableTitle ?? settingsText("Configured model not currently reported by {0}", [options.providerName]);
        }
      }
      textEl.createDiv({
        cls: 'claudian-provider-model-picker-row-meta',
        text: model.id,
      });
      if (model.description) {
        textEl.createDiv({
          cls: 'claudian-provider-model-picker-row-desc',
          text: model.description,
        });
      }
    }
  };

  const renderAll = (): void => {
    renderSummary();
    renderSelected();
    renderProviderSelect();
    renderList();
  };

  const loadCatalog = async (force: boolean): Promise<void> => {
    if (
      loadingCatalog
      || (
        !force
        && !options.checkCatalogFreshnessWhenCached
        && options.getState().discoveredCount > 0
      )
    ) {
      return;
    }

    loadingCatalog = true;
    catalogLoadFailed = false;
    renderAll();
    try {
      catalogLoadFailed = await options.loadCatalog(force) === 'failed';
    } catch {
      catalogLoadFailed = true;
    } finally {
      loadingCatalog = false;
      renderAll();
    }
  };

  renderAll();
  catalogEl.addEventListener('toggle', () => {
    if (catalogEl.open) {
      void loadCatalog(false);
    }
  });
  if (options.loadCatalogOnRender) {
    void loadCatalog(false);
  }
  return { refresh: renderAll };
}
