import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import useTheme from '../../hooks/useTheme';

/**
 * Palette flottante pour changer de thème.
 * Placée en haut à droite (sous les AudioControls).
 */
function ThemePicker() {
  const { theme, setTheme, themes } = useTheme();
  const [open, setOpen] = useState(false);

  return (
    <div className="fixed top-4 right-28 z-40">
      <motion.button
        onClick={() => setOpen(o => !o)}
        className="w-11 h-11 flex items-center justify-center bg-white/20 backdrop-blur-md hover:bg-white/30 text-white rounded-full shadow-2xl border border-white/30 transition-all"
        whileHover={{ scale: 1.1, rotate: 15 }}
        whileTap={{ scale: 0.95 }}
        title="Changer de thème"
      >
        <span className="text-xl">🎨</span>
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.95 }}
            className="absolute top-14 right-0 w-56 bg-white/10 backdrop-blur-xl rounded-2xl shadow-2xl border border-white/20 p-3 text-white"
          >
            <h3 className="font-bold mb-2 text-sm">🎨 Thème</h3>
            <div className="space-y-1">
              {themes.map(t => (
                <button
                  key={t.id}
                  onClick={() => { setTheme(t.id); }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition ${
                    theme === t.id
                      ? 'bg-white/30 font-bold'
                      : 'bg-white/5 hover:bg-white/15'
                  }`}
                  title={t.hint}
                >
                  <span>{t.label}</span>
                  {theme === t.id && <span>✓</span>}
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default ThemePicker;
