/**
 * Hook useTheme : lit/écrit data-theme sur <html>, persiste en localStorage.
 */
import { useEffect, useState, useCallback } from 'react';

const STORAGE_KEY = 'wavelength.theme';
export const THEMES = [
  { id: 'default', label: '💜 Violet', hint: 'Thème par défaut' },
  { id: 'light', label: '☀️ Clair', hint: 'Contrastes doux sur fond pastel' },
  { id: 'dark', label: '🌙 Sombre', hint: 'Fond très foncé, clair sur foncé' },
  { id: 'neon', label: '⚡ Néon', hint: 'Vert / cyan vibrant' },
  { id: 'pastel', label: '🎨 Pastel', hint: 'Rose, jaune, bleu doux' },
  { id: 'retro', label: '🍂 Rétro', hint: 'Ambiance orange/brun' }
];

function readStored() {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v && THEMES.some(t => t.id === v)) return v;
  } catch { /* ignore */ }
  return 'default';
}

export default function useTheme() {
  const [theme, setThemeState] = useState(readStored);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem(STORAGE_KEY, theme); } catch { /* ignore */ }
  }, [theme]);

  const setTheme = useCallback((id) => {
    if (THEMES.some(t => t.id === id)) {
      setThemeState(id);
    }
  }, []);

  return { theme, setTheme, themes: THEMES };
}
