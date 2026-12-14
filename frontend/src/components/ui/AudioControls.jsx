import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

/**
 * Panneau de contrôle audio (son + musique) placé en haut à droite.
 * Reçoit les hooks useSound() et useMusic() en props.
 */
function AudioControls({ sound, music }) {
  const [open, setOpen] = useState(false);

  const soundMuted = sound.muted;
  const musicMuted = music.muted;
  const bothMuted = soundMuted && musicMuted;

  const toggleAll = () => {
    const next = !bothMuted;
    sound.setMuted(next);
    music.setMuted(next);
  };

  return (
    <div className="fixed top-4 right-4 z-40 flex items-center gap-2">
      {/* Bouton principal mute global */}
      <motion.button
        onClick={toggleAll}
        onDoubleClick={() => setOpen(o => !o)}
        className="w-11 h-11 flex items-center justify-center bg-white/20 backdrop-blur-md hover:bg-white/30 text-white rounded-full shadow-2xl border border-white/30 transition-all"
        whileHover={{ scale: 1.1 }}
        whileTap={{ scale: 0.95 }}
        title={bothMuted ? 'Activer le son' : 'Couper le son (double-clic : réglages)'}
      >
        <span className="text-xl">{bothMuted ? '🔇' : '🔊'}</span>
      </motion.button>

      {/* Bouton panneau */}
      <motion.button
        onClick={() => setOpen(o => !o)}
        className="w-9 h-9 flex items-center justify-center bg-white/20 backdrop-blur-md hover:bg-white/30 text-white rounded-full shadow-xl border border-white/30 transition-all"
        whileHover={{ scale: 1.1 }}
        whileTap={{ scale: 0.95 }}
        title="Réglages audio"
      >
        <span className="text-sm">⚙</span>
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.95 }}
            className="absolute top-14 right-0 w-64 bg-white/10 backdrop-blur-xl rounded-2xl shadow-2xl border border-white/20 p-4 text-white"
          >
            <h3 className="font-bold mb-3 text-sm">🎚 Audio</h3>

            {/* Bruitages */}
            <div className="mb-4">
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-semibold">Bruitages</label>
                <button
                  onClick={() => sound.setMuted(!soundMuted)}
                  className="text-xs px-2 py-0.5 bg-white/20 hover:bg-white/30 rounded transition"
                >
                  {soundMuted ? '🔇 off' : '🔊 on'}
                </button>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={sound.volume}
                disabled={soundMuted}
                onChange={(e) => sound.setVolume(parseFloat(e.target.value))}
                className="w-full accent-purple-400"
              />
            </div>

            {/* Musique */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-semibold">Musique</label>
                <button
                  onClick={() => music.setMuted(!musicMuted)}
                  className="text-xs px-2 py-0.5 bg-white/20 hover:bg-white/30 rounded transition"
                >
                  {musicMuted ? '🔇 off' : '🎵 on'}
                </button>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={music.volume}
                disabled={musicMuted}
                onChange={(e) => music.setVolume(parseFloat(e.target.value))}
                className="w-full accent-purple-400"
              />
            </div>

            <p className="text-[10px] text-white/50 mt-3 italic">
              La musique démarre à la 1re interaction.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default AudioControls;
