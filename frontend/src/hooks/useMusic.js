/**
 * Hook useMusic — musique d'ambiance procédurale via Web Audio API.
 * Boucle d'accords doux (Em9 → Cmaj7 → G → Dsus) sans fichier audio.
 * Volume et mute persistés en localStorage sous "wavelength.music".
 */
import { useEffect, useRef, useState, useCallback } from 'react';

const STORAGE_KEY = 'wavelength.music';

function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { muted: false, volume: 0.2 };
    const parsed = JSON.parse(raw);
    return {
      muted: parsed.muted !== undefined ? !!parsed.muted : false,
      volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(1, parsed.volume)) : 0.2
    };
  } catch {
    return { muted: false, volume: 0.2 };
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch { /* ignore */ }
}

// Progression d'accords (notes en Hz) - une "mesure" dure 4 secondes
const CHORDS = [
  [164.81, 246.94, 329.63, 493.88], // Em9 (E G B F#)
  [130.81, 196.00, 261.63, 392.00], // C (C G C G)
  [196.00, 246.94, 293.66, 392.00], // G (G B D G)
  [146.83, 220.00, 293.66, 440.00]  // Dsus (D A D A)
];
const MEASURE_SEC = 4;

export default function useMusic() {
  const ctxRef = useRef(null);
  const masterGainRef = useRef(null);
  const scheduledRef = useRef(false);
  const stopFlagRef = useRef(false);
  const [prefs, setPrefs] = useState(loadPrefs);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => { savePrefs(prefs); }, [prefs]);

  const getCtx = useCallback(() => {
    if (!ctxRef.current) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctxRef.current = new AudioCtx();
      masterGainRef.current = ctxRef.current.createGain();
      masterGainRef.current.gain.value = prefs.muted ? 0 : prefs.volume;
      masterGainRef.current.connect(ctxRef.current.destination);
    }
    if (ctxRef.current.state === 'suspended') {
      ctxRef.current.resume().catch(() => {});
    }
    return ctxRef.current;
  }, [prefs]);

  // Appliquer volume/mute en temps réel sur le master gain
  useEffect(() => {
    if (!masterGainRef.current || !ctxRef.current) return;
    const target = prefs.muted ? 0 : prefs.volume;
    masterGainRef.current.gain.linearRampToValueAtTime(
      target,
      ctxRef.current.currentTime + 0.1
    );
  }, [prefs]);

  // Planifie un accord doux à partir d'un temps donné
  const scheduleChord = useCallback((chord, startTime) => {
    const ctx = ctxRef.current;
    if (!ctx || !masterGainRef.current) return;

    chord.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;

      const g = ctx.createGain();
      // Enveloppe douce
      g.gain.setValueAtTime(0, startTime);
      g.gain.linearRampToValueAtTime(0.2 / chord.length, startTime + 0.5);
      g.gain.linearRampToValueAtTime(0, startTime + MEASURE_SEC - 0.2);

      // Filtre pour un son plus chaud
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 800 + i * 150;

      osc.connect(filter);
      filter.connect(g);
      g.connect(masterGainRef.current);

      osc.start(startTime);
      osc.stop(startTime + MEASURE_SEC);
    });
  }, []);

  // Boucle de planification à l'avance (schedule-ahead)
  const scheduleLoop = useCallback(() => {
    const ctx = getCtx();
    if (!ctx) return;

    let measureIndex = 0;
    let nextStart = ctx.currentTime + 0.1;

    const tick = () => {
      if (stopFlagRef.current) {
        scheduledRef.current = false;
        return;
      }
      // Planifier les 2 prochaines mesures
      while (nextStart < ctx.currentTime + 2 * MEASURE_SEC) {
        scheduleChord(CHORDS[measureIndex % CHORDS.length], nextStart);
        nextStart += MEASURE_SEC;
        measureIndex++;
      }
      setTimeout(tick, 500);
    };

    scheduledRef.current = true;
    stopFlagRef.current = false;
    tick();
  }, [getCtx, scheduleChord]);

  const start = useCallback(() => {
    if (scheduledRef.current || prefs.muted) return;
    scheduleLoop();
    setIsPlaying(true);
  }, [scheduleLoop, prefs.muted]);

  const stop = useCallback(() => {
    stopFlagRef.current = true;
    setIsPlaying(false);
  }, []);

  const setMuted = useCallback((muted) => {
    setPrefs(p => ({ ...p, muted: !!muted }));
    if (muted) {
      stop();
    } else {
      // Redémarrer si le user vient de démute et que la musique n'était pas en cours
      if (!scheduledRef.current) start();
    }
  }, [start, stop]);

  const setVolume = useCallback((volume) => {
    setPrefs(p => ({ ...p, volume: Math.max(0, Math.min(1, volume)) }));
  }, []);

  return {
    start,
    stop,
    isPlaying,
    muted: prefs.muted,
    volume: prefs.volume,
    setMuted,
    setVolume
  };
}
