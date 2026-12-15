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
  const beep = useCallback(({ freq = 440, duration = 0.1, type = 'sine', gain = 1, slide = 0, delay = 0, filter = null }) => {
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
    // Baisse générale : facteur 0.5 pour ne pas saturer les oreilles
    const peak = Math.max(0, Math.min(1, prefs.volume)) * gain * 0.5;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(peak, start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    // Optionnel : passer à travers un filtre lowpass pour adoucir
    let out = g;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filter;
      g.connect(f);
      out = f;
    }

    osc.connect(g);
    out.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }, [prefs, getCtx]);

  const playClick = useCallback(() => {
    beep({ freq: 500, duration: 0.05, type: 'triangle', gain: 0.25, filter: 2000 });
  }, [beep]);

  const playValidate = useCallback(() => {
    // Petite sonnerie douce (do5 → mi5) avec filtre pour un rendu plus "mallet" que "beep"
    beep({ freq: 523.25, duration: 0.18, type: 'sine', gain: 0.35, filter: 1800 });
    beep({ freq: 659.25, duration: 0.22, type: 'sine', gain: 0.30, filter: 1800, delay: 0.09 });
  }, [beep]);

  const playReveal = useCallback(() => {
    // Woosh léger descendant/montant, très atténué
    beep({ freq: 300, duration: 0.25, type: 'sine', gain: 0.18, slide: 300, filter: 1500 });
  }, [beep]);

  const playSuccess = useCallback(() => {
    // Arpège C-E-G doux, filtré
    beep({ freq: 523.25, duration: 0.18, type: 'sine', gain: 0.30, filter: 2000 });
    beep({ freq: 659.25, duration: 0.18, type: 'sine', gain: 0.30, filter: 2000, delay: 0.09 });
    beep({ freq: 783.99, duration: 0.30, type: 'sine', gain: 0.35, filter: 2000, delay: 0.18 });
  }, [beep]);

  const playError = useCallback(() => {
    // Court et discret
    beep({ freq: 180, duration: 0.12, type: 'sine', gain: 0.18, slide: -30, filter: 800 });
  }, [beep]);

  const playFinish = useCallback(() => {
    // Fanfare arpégée, douce grâce aux filtres
    beep({ freq: 523.25, duration: 0.15, type: 'sine', gain: 0.35, filter: 2000 });
    beep({ freq: 659.25, duration: 0.15, type: 'sine', gain: 0.35, filter: 2000, delay: 0.13 });
    beep({ freq: 783.99, duration: 0.15, type: 'sine', gain: 0.40, filter: 2000, delay: 0.26 });
    beep({ freq: 1046.5, duration: 0.45, type: 'sine', gain: 0.45, filter: 2200, delay: 0.40 });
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
