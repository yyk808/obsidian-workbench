export interface Choice { id: string; label: string; value: unknown; disabled?: boolean }
export interface ChoiceModel { selected: string; choices: Choice[] }

const currentValue = (value: unknown): string => {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > 70 ? text.slice(0, 67) + '…' : text;
};

/** Rendering must never coerce old strings into publication consent. */
function withCurrent(value: unknown, choices: Choice[]): ChoiceModel {
  const match = choices.find(choice => Object.is(choice.value, value) || (choice.value === null && value === undefined));
  if (match) return { selected: match.id, choices };
  return {
    selected: 'current',
    choices: [{ id: 'current', label: `当前值：${currentValue(value)}（请选择）`, value, disabled: true }, ...choices]
  };
}

export function booleanChoices(value: unknown): ChoiceModel {
  return withCurrent(value, [
    { id: 'unset', label: '未设置', value: null },
    { id: 'true', label: 'true', value: true },
    { id: 'false', label: 'false', value: false }
  ]);
}

export function channelChoices(value: unknown): ChoiceModel {
  return withCurrent(value === '' ? null : value, [
    { id: 'unset', label: '不指定 · 仅全部文稿', value: null },
    { id: 'essay', label: 'essay · 随笔', value: 'essay' },
    { id: 'tech', label: 'tech · 技术', value: 'tech' },
    { id: 'hidden', label: 'hidden · 页边彩蛋', value: 'hidden' }
  ]);
}

export function tagList(value: unknown): string[] | null {
  if (value == null) return [];
  if (typeof value === 'string') return value.split(/[\s,]+/).filter(Boolean);
  return Array.isArray(value) && value.every(tag => typeof tag === 'string') ? [...value] : null;
}

export const tagIdentity = (tag: string): string => tag.replace(/^#/, '').toLocaleLowerCase();
export interface TagChoice { tag: string; count: number }

/** Count notes, not occurrences; inline and frontmatter tags share one history. */
export function tagHistory(notes: Iterable<readonly string[]>): TagChoice[] {
  const tags = new Map<string, TagChoice>();
  for (const note of notes) {
    const seen = new Set<string>();
    for (const raw of note) {
      const tag = raw.replace(/^#/, '').trim();
      const id = tagIdentity(tag);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const entry = tags.get(id);
      if (entry) entry.count++;
      else tags.set(id, { tag, count: 1 });
    }
  }
  return [...tags.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'));
}

export function availableTags(history: TagChoice[], selected: readonly string[], query: string): TagChoice[] {
  const used = new Set(selected.map(tagIdentity));
  const needle = tagIdentity(query.trim());
  return history.filter(item => !used.has(tagIdentity(item.tag)) && tagIdentity(item.tag).includes(needle));
}
