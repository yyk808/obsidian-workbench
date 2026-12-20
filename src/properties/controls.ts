import { protections, protectionTags, type Protection } from '../protections';
import type { ChoiceModel } from './model';
import type { PropertyContext, PropertyControl } from './native';

export function choiceControl(container: HTMLElement, context: PropertyContext, kind: string, model: ChoiceModel): PropertyControl {
  const select = container.ownerDocument.createElement('select');
  select.className = 'dropdown nw-property-select';
  select.dataset.nwProperty = context.key;
  select.dataset.nwKind = kind;
  select.setAttribute('aria-label', `${context.key} 属性`);
  for (const choice of model.choices) {
    const option = container.ownerDocument.createElement('option');
    option.value = choice.id;
    option.textContent = choice.label;
    option.disabled = Boolean(choice.disabled);
    select.append(option);
  }
  select.value = model.selected;
  if (model.selected === 'current') select.title = model.choices[0].label;
  select.addEventListener('change', () => {
    const choice = model.choices.find(item => item.id === select.value && !item.disabled);
    if (!choice) return;
    context.onChange(choice.value);
    select.removeAttribute('title');
  });
  // Let the native select own its arrows/Enter. Tab still moves through properties.
  select.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); context.blur(); }
    else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' '].includes(event.key)) event.stopPropagation();
  });
  container.append(select);
  return { focus: () => select.focus() };
}

// Leave unsupported values in the native editor for correction, never silently drop tags.
export function protectionControl(container: HTMLElement, context: PropertyContext, value: unknown): PropertyControl | undefined {
  let selected: Protection[];
  try { selected = protectionTags(value); } catch { return; }
  const doc = container.ownerDocument;
  const group = doc.createElement('div');
  group.className = 'nw-property-protect';
  const inputs = (Object.keys(protections) as Protection[]).map(tag => {
    const label = doc.createElement('label');
    label.title = protections[tag].label;
    const input = doc.createElement('input');
    input.type = 'checkbox';
    input.value = tag;
    input.checked = selected.includes(tag);
    input.addEventListener('change', () => context.onChange(inputs.filter(el => el.checked).map(el => el.value)));
    label.append(input, tag);
    group.append(label);
    return input;
  });
  container.append(group);
  return { focus: () => inputs[0].focus() };
}
