import { useCallback, useEffect, useRef, useState } from 'react';
import { AuditionEngine, AuditionMode, FilePlaybackState } from '../audio/auditionEngine';
import { estimatePerceivedGainDb } from '../audio/dsp';
import { MAX_AUDIO_FILE_BYTES } from '../types/eq';
import { useEqStore } from '../store/useEqStore';
import { useToastStore } from './useToast';

export function useAudition(bypassWebAudioEq: boolean) {
  const engineRef = useRef<AuditionEngine | null>(null);
  const [mode, setMode] = useState<AuditionMode>('off');
  const [volume, setVolumeState] = useState(0.25);
  const [sineFreq, setSineFreqState] = useState(1000);
  const [fileState, setFileState] = useState<FilePlaybackState>({
    fileName: null,
    currentTime: 0,
    duration: 0,
    paused: true,
  });

  const masterEnabled = useEqStore((s) => s.masterEnabled);
  const activeSlot = useEqStore((s) => s.activeSlot);
  const slotA = useEqStore((s) => s.slotA);
  const slotB = useEqStore((s) => s.slotB);
  const soloBandId = useEqStore((s) => s.soloBandId);
  const safetyMarginDb = useEqStore((s) => s.safetyMarginDb);
  const sampleRate = useEqStore((s) => s.sampleRate);
  const loudnessMatch = useEqStore((s) => s.loudnessMatch);

  const currentSlot = activeSlot === 'A' ? slotA : slotB;

  const getEngine = useCallback(() => {
    if (!engineRef.current) {
      const engine = new AuditionEngine();
      engine.setOnModeChange((nextMode) => setMode(nextMode));
      engineRef.current = engine;
    }
    return engineRef.current;
  }, []);

  // Compute loudness match offset between Slot A and Slot B when enabled
  const loudnessOffsetDb = (() => {
    if (!loudnessMatch) return 0;
    const store = useEqStore.getState();
    const preA = store.getEffectivePreampDb(slotA);
    const preB = store.getEffectivePreampDb(slotB);
    const loudA = estimatePerceivedGainDb(slotA.bands, preA, sampleRate);
    const loudB = estimatePerceivedGainDb(slotB.bands, preB, sampleRate);
    const target = Math.min(loudA, loudB);
    const currentLoud = activeSlot === 'A' ? loudA : loudB;
    return Math.round((target - currentLoud) * 10) / 10;
  })();

  const buildOptions = useCallback(
    () => ({
      bands: currentSlot.bands,
      enabled: masterEnabled,
      preampDb: currentSlot.manualPreamp,
      autoPreamp: currentSlot.autoPreamp,
      safetyMarginDb,
      bypassWebAudioEq,
      soloBandId,
      loudnessOffsetDb,
      channelBalanceDb: currentSlot.channelBalanceDb,
    }),
    [
      currentSlot.bands,
      currentSlot.manualPreamp,
      currentSlot.autoPreamp,
      currentSlot.channelBalanceDb,
      masterEnabled,
      safetyMarginDb,
      bypassWebAudioEq,
      soloBandId,
      loudnessOffsetDb,
    ]
  );

  // Sync live EQ changes into AuditionEngine
  useEffect(() => {
    if (engineRef.current && mode !== 'off') {
      engineRef.current.update(buildOptions());
    }
  }, [buildOptions, mode]);

  // Poll file playback progress while in file mode
  useEffect(() => {
    if (mode !== 'file') return;
    const timer = setInterval(() => {
      if (engineRef.current) {
        setFileState(engineRef.current.getFileState());
      }
    }, 250);
    return () => clearInterval(timer);
  }, [mode]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  const stop = useCallback(() => {
    engineRef.current?.stop();
    setMode('off');
  }, []);

  const toggleSource = useCallback(
    async (target: Exclude<AuditionMode, 'off' | 'file'>) => {
      const engine = getEngine();
      if (mode === target) {
        engine.stop();
        setMode('off');
        return;
      }
      const opts = buildOptions();
      if (target === 'pink') await engine.startPinkNoise(opts);
      else if (target === 'white') await engine.startWhiteNoise(opts);
      else if (target === 'sine') await engine.startSineTone(sineFreq, opts);
      else if (target === 'sweep') await engine.startLogSweep(opts);
      else if (target === 'chord') await engine.startWarmChord(opts);
      setMode(engine.getMode());
    },
    [getEngine, mode, buildOptions, sineFreq]
  );

  const playFile = useCallback(
    async (file: File) => {
      if (file.size > MAX_AUDIO_FILE_BYTES) {
        useToastStore.getState().pushToast('Audio file exceeds 250 MB limit.', { tone: 'error' });
        return;
      }
      if (file.type && !file.type.startsWith('audio/') && !file.type.startsWith('video/')) {
        useToastStore
          .getState()
          .pushToast('Please select a valid audio file (WAV, FLAC, MP3, OGG).', { tone: 'error' });
        return;
      }
      const engine = getEngine();
      const ok = await engine.startFile(file, buildOptions());
      if (ok) {
        setMode('file');
        setFileState(engine.getFileState());
      } else {
        setMode('off');
        useToastStore
          .getState()
          .pushToast('Could not decode or play this audio file.', { tone: 'error' });
      }
    },
    [getEngine, buildOptions]
  );

  const toggleFilePause = useCallback(() => {
    if (!engineRef.current) return;
    engineRef.current.toggleFilePause();
    setFileState(engineRef.current.getFileState());
  }, []);

  const seekFile = useCallback((timeSec: number) => {
    if (!engineRef.current) return;
    engineRef.current.seekFile(timeSec);
    setFileState(engineRef.current.getFileState());
  }, []);

  const setVolume = useCallback(
    (vol: number) => {
      setVolumeState(vol);
      getEngine().setVolume(vol);
    },
    [getEngine]
  );

  const setSineFreq = useCallback((freq: number) => {
    setSineFreqState(freq);
    engineRef.current?.setSineFreq(freq);
  }, []);

  return {
    engineRef,
    mode,
    volume,
    sineFreq,
    fileState,
    loudnessOffsetDb,
    stop,
    toggleSource,
    playFile,
    toggleFilePause,
    seekFile,
    setVolume,
    setSineFreq,
  };
}
