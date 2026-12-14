/**
 * Hook useSound — effets sonores générés via Web Audio API (0 fichier, 0 droit).
 * Expose des helpers playClick, playValidate, playReveal, playSuccess, playError, playFinish.
 * Volume et mute sont persistés en localStorage sous "wavelength.sound".
 */
import { useEffect, useRef, useState, useCallback } from 'react';

const STORAGE_KEY = 'wavelength.sound';

function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { muted: false, volume: 0.6 };
    const parsed = JSON.parse(raw);
    return {
      muted: !!parsed.muted,
      volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(1, parsed.volume)) : 0.6
    };
  } catch {
    return { muted: false, volume: 0.6 };
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

export default function useSound() {
  const ctxRef = useRef(null);
  const [prefs, setPrefs] = useState(loadPrefs);

  // Créer/réveiller l'AudioContext (un geste utilisateur est nécessaire la 1re fois)
  const getCtx = useCallback(() => {
    if (!ctxRef.current) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctxRef.current = new AudioCtx();
    }
    if (ctxRef.current.state === 'suspended') {
      ctxRef.current.resume().catch(() => {});
    }
    return ctxRef.current;
  }, []);

  useEffect(() => {
    savePrefs(prefs);
  }, [prefs]);

  // Helper : joue une enveloppe simple avec une onde donnée
  const beep = useCallback(({ freq = 440, duration = 0.1, type = 'sine', gain = 1, slide = 0, delay = 0 }) => {
    if (prefs.muted) return;
    const ctx = getCtx();
    if (!ctx) return;

    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slide) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(0.01, freq + slide), start + duration);
    }

    const g = ctx.createGain();
    const peak = Math.max(0, Math.min(1, prefs.volume)) * gain;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(peak, start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }, [prefs, getCtx]);

  const playClick = useCallback(() => {
    beep({ freq: 500, duration: 0.05, type: 'triangle', gain: 0.3 });
  }, [beep]);

  const playValidate = useCallback(() => {
    beep({ freq: 523.25, duration: 0.08, type: 'sine', gain: 0.5 }); // do5
    beep({ freq: 784, duration: 0.12, type: 'sine', gain: 0.5, delay: 0.08 }); // sol5
  }, [beep]);

  const playReveal = useCallback(() => {
    // "Woosh" montant
    beep({ freq: 200, duration: 0.3, type: 'sawtooth', gain: 0.25, slide: 500 });
  }, [beep]);

  const playSuccess = useCallback(() => {
    // Arpège C-E-G
    beep({ freq: 523.25, duration: 0.1, type: 'sine', gain: 0.5 });
    beep({ freq: 659.25, duration: 0.1, type: 'sine', gain: 0.5, delay: 0.08 });
    beep({ freq: 783.99, duration: 0.2, type: 'sine', gain: 0.6, delay: 0.16 });
  }, [beep]);

  const playError = useCallback(() => {
    beep({ freq: 220, duration: 0.15, type: 'square', gain: 0.3, slide: -40 });
  }, [beep]);

  const playFinish = useCallback(() => {
    // Fanfare courte
    beep({ freq: 523.25, duration: 0.15, type: 'triangle', gain: 0.5 });
    beep({ freq: 659.25, duration: 0.15, type: 'triangle', gain: 0.5, delay: 0.15 });
    beep({ freq: 783.99, duration: 0.15, type: 'triangle', gain: 0.5, delay: 0.3 });
    beep({ freq: 1046.5, duration: 0.4, type: 'triangle', gain: 0.6, delay: 0.45 });
  }, [beep]);

  const setMuted = useCallback((muted) => {
    setPrefs(p => ({ ...p, muted: !!muted }));
  }, []);

  const setVolume = useCallback((volume) => {
    setPrefs(p => ({ ...p, volume: Math.max(0, Math.min(1, volume)) }));
  }, []);

  return {
    playClick,
    playValidate,
    playReveal,
    playSuccess,
    playError,
    playFinish,
    muted: prefs.muted,
    volume: prefs.volume,
    setMuted,
    setVolume
  };
}
