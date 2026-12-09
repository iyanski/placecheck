// Light and dark colour themes. The visitor's choice (light, dark, or follow the system) is kept in
// localStorage; with no choice the page follows the system setting, live. index.html applies the
// theme before first paint so the page never flashes the wrong one; this module keeps it in step
// after that. CSS reads it from <html data-theme="light|dark"> (see index.css).
import { useSyncExternalStore } from 'react';

export const THEME_KEY = 'placecheck:theme';
export const THEME_PREFS = ['system', 'light', 'dark'] as const;
export type ThemePref = (typeof THEME_PREFS)[number];
export type Theme = 'light' | 'dark';

/** The browser bar colour for each theme: the navy of the site's footer. */
const BAR: Record<Theme, string> = { light: '#08286e', dark: '#102d6b' };

const hasDom = typeof document !== 'undefined' && typeof matchMedia !== 'undefined';

export function storedThemePref(): ThemePref {
  try {
    const v = globalThis.localStorage?.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system'; // storage blocked: follow the system
  }
}

export const resolveTheme = (pref: ThemePref, systemDark: boolean): Theme => (pref === 'system' ? (systemDark ? 'dark' : 'light') : pref);

// Held here as well as in storage, so a choice still applies for this visit when storage is blocked.
let pref: ThemePref = hasDom ? storedThemePref() : 'system';
const systemDark = () => hasDom && matchMedia('(prefers-color-scheme: dark)').matches;
const theme = (): Theme => resolveTheme(pref, systemDark());

const listeners = new Set<() => void>();

function update() {
  const t = theme();
  const root = document.documentElement;
  root.dataset.theme = t;
  root.style.colorScheme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR[t]);
  listeners.forEach((l) => l());
}

// Another tab changed the setting.
const onStorage = (e: StorageEvent) => {
  if (e.key !== THEME_KEY) return;
  pref = storedThemePref();
  update();
};

function subscribe(l: () => void) {
  listeners.add(l);
  if (listeners.size === 1 && hasDom) {
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', update);
    addEventListener('storage', onStorage);
  }
  return () => {
    listeners.delete(l);
    if (listeners.size === 0 && hasDom) {
      matchMedia('(prefers-color-scheme: dark)').removeEventListener('change', update);
      removeEventListener('storage', onStorage);
    }
  };
}

export function setThemePref(next: ThemePref) {
  pref = next;
  try {
    if (next === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, next);
  } catch { /* private mode: applies to this visit only */ }
  if (hasDom) update();
}

/** The visitor's setting: system, light or dark. */
export const useThemePref = () => useSyncExternalStore(subscribe, () => pref, () => 'system' as ThemePref);

/** The theme in effect, for what CSS can't reach (map styles). */
export const useTheme = () => useSyncExternalStore(subscribe, theme, () => 'light' as Theme);
