/** The only adapter to Obsidian's internal property widget registry. */
export interface PropertyContext {
  key: string;
  sourcePath: string;
  onChange: (value: unknown) => void;
  blur: () => void;
}

export interface PropertyControl {
  focus: (position?: string) => void;
  setValue?: (value: unknown) => void;
}

export interface PropertyWidget {
  type: string;
  render: (container: HTMLElement, value: unknown, context: PropertyContext) => PropertyControl;
}

export interface PropertyRegistry {
  registeredTypeWidgets: Record<string, PropertyWidget>;
  properties: Record<string, unknown>;
  trigger: (event: string, key: string) => void;
}

export function compatibleRegistry(value: unknown): value is PropertyRegistry {
  if (!value || typeof value !== 'object') return false;
  const registry = value as PropertyRegistry;
  return Boolean(registry.properties && typeof registry.trigger === 'function' &&
    ['text', 'checkbox', 'tags'].every(type => {
      const widget = registry.registeredTypeWidgets?.[type];
      return widget?.type === type && typeof widget.render === 'function' && widget.render.length >= 3;
    }));
}

export type EnhanceWidget = (widget: PropertyWidget, original: PropertyWidget['render'], container: HTMLElement,
  value: unknown, context: PropertyContext) => PropertyControl | undefined;

/** In-place wrapping preserves the core's cached widget identities and type metadata. */
export function patchPropertyWidgets(registry: PropertyRegistry, enhance: EnhanceWidget, report: (error: unknown) => void): () => void {
  let active = true;
  const restorers: (() => void)[] = [];
  for (const widget of Object.values(registry.registeredTypeWidgets)) {
    if (typeof widget?.render !== 'function') continue;
    const original = widget.render;
    const wrapped: PropertyWidget['render'] = function(this: PropertyWidget, container, value, context) {
      if (active && container?.ownerDocument && typeof context?.key === 'string' &&
          typeof context.onChange === 'function' && typeof context.blur === 'function') {
        try {
          const control = enhance(widget, original, container, value, context);
          if (control) return control;
        } catch (error) {
          container.replaceChildren();
          report(error);
        }
      }
      return original.call(this, container, value, context);
    };
    widget.render = wrapped;
    restorers.push(() => { if (widget.render === wrapped) widget.render = original; });
  }
  return () => {
    // A later plugin may have wrapped ours. Its chain must still reach the original.
    active = false;
    for (const restore of restorers) restore();
  };
}
