import type { KeyboardNavigationSettings } from '@/core/types/settings';
import { settingsText } from '@/i18n/settingsText';

const NAV_ACTIONS = ['scrollUp', 'scrollDown', 'focusInput'] as const;
type NavAction = (typeof NAV_ACTIONS)[number];

export const buildNavMappingText = (settings: KeyboardNavigationSettings): string => {
  return [
    `map ${settings.scrollUpKey} scrollUp`,
    `map ${settings.scrollDownKey} scrollDown`,
    `map ${settings.focusInputKey} focusInput`,
  ].join('\n');
};

export const parseNavMappings = (
  value: string
): { settings?: Record<NavAction, string>; error?: string } => {
  const parsed: Partial<Record<NavAction, string>> = {};
  const usedKeys = new Map<string, string>();
  const lines = value.split('\n');

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const parts = line.split(/\s+/);
    if (parts.length !== 3 || parts[0] !== 'map') {
      return { error: settingsText('Each line must follow "map <key> <action>"') };
    }

    const key = parts[1];
    const action = parts[2] as NavAction;

    if (!NAV_ACTIONS.includes(action)) {
      return { error: settingsText("Unknown action: {0}", [parts[2]]) };
    }

    if (key.length !== 1) {
      return { error: settingsText("Key must be a single character for {0}", [action]) };
    }

    const normalizedKey = key.toLowerCase();
    if (usedKeys.has(normalizedKey)) {
      return { error: settingsText('Navigation keys must be unique') };
    }

    if (parsed[action]) {
      return { error: settingsText("Duplicate mapping for {0}", [action]) };
    }

    usedKeys.set(normalizedKey, action);
    parsed[action] = key;
  }

  const missing = NAV_ACTIONS.filter((action) => !parsed[action]);
  if (missing.length > 0) {
    return { error: settingsText("Missing mapping for {0}", [missing.join(', ')]) };
  }

  return { settings: parsed as Record<NavAction, string> };
};
