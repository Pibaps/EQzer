import {
  DEFAULT_SAFETY_MARGIN_DB,
  EqBand,
  EqPreset,
  FilterType,
  PresetCategory,
  STANDARD_10_FREQS,
} from '../types/eq';
import { computeAutoPreampDb } from '../audio/dsp';

/**
 * Helper to create 10-band EQ arrays with optional per-band Q overrides.
 * Frequencies: 31.5, 63, 125, 250, 500, 1k, 2k, 4k, 8k, 16k Hz.
 */
function tune(
  gains: readonly [number, number, number, number, number, number, number, number, number, number],
  qs?: readonly [number, number, number, number, number, number, number, number, number, number]
): EqBand[] {
  return STANDARD_10_FREQS.map((freq, idx) => {
    const type: FilterType = idx === 0 ? 'LS' : idx === 9 ? 'HS' : 'PK';
    const defaultQ = type === 'PK' ? 1.41 : 0.71;
    return {
      id: `band-${idx}`,
      freq,
      gain: gains[idx],
      q: qs ? qs[idx] : defaultQ,
      type,
      enabled: true,
      channel: 'all',
    };
  });
}

/**
 * Helper to create true custom parametric bands (arbitrary Fc, Q, and FilterType).
 */
function parametric(
  specs: readonly { freq: number; gain: number; q: number; type: FilterType }[]
): EqBand[] {
  return specs.map((spec, idx) => ({
    id: `band-${idx}`,
    freq: spec.freq,
    gain: spec.gain,
    q: spec.q,
    type: spec.type,
    enabled: true,
    channel: 'all',
  }));
}

interface PresetInput {
  id: string;
  name: string;
  subtitle: string;
  category: PresetCategory;
  description: string;
  tags: string[];
  recommendedDevice?: string;
  bands: EqBand[];
}

function definePreset(input: PresetInput): EqPreset {
  return {
    ...input,
    // Always computed via 512-point RBJ sum + Windows 11 CAudioLimiter safety margin so zero presets clip.
    preamp: computeAutoPreampDb(input.bands, DEFAULT_SAFETY_MARGIN_DB),
    autoPreamp: true,
  };
}

/**
 * EQzer Curated Acoustic Library.
 * Every preset has an exact, non-clipping anti-headroom preamp computed from its biquad response.
 * Headphone profiles use true parametric frequencies and Q values tailored to individual models.
 */
export const BUILT_IN_PRESETS: EqPreset[] = [
  // ═══════════════════════════════════════════════════════════════════════════
  // MUSIC & REFERENCE — NEUTRAL, AUDIOPHILE & GENRE TONAL CURVES
  // ═══════════════════════════════════════════════════════════════════════════
  definePreset({
    id: 'music-studio-reference',
    name: 'Studio Reference (Flat)',
    subtitle: '0 dB Bit-Transparent Baseline',
    category: 'music',
    description:
      'Completely flat 0 dB reference starting point for critical listening or building your own custom parametric curve.',
    tags: ['Flat', 'Reference', 'Studio', 'Neutral'],
    bands: tune([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  }),
  definePreset({
    id: 'music-harman-tilt',
    name: 'Harman-Inspired Tonal Tilt',
    subtitle: 'Warm Sub-Bass Shelf + Clear Pinna Presence',
    category: 'music',
    description:
      'Tonal preference tilt inspired by Harman listener research (adds gentle sub-bass weight and 3 kHz clarity to neutral headphones; for full calibration, pair with a model-specific profile).',
    tags: ['Harman', 'Tonal', 'Warm', 'Balanced'],
    bands: tune([3.5, 2.0, 0.0, -1.0, -0.5, 0.0, 1.5, 2.5, 1.0, 0.5]),
  }),
  definePreset({
    id: 'music-warm-analog',
    name: 'Warm Analog Vinyl',
    subtitle: 'Rich Mid-Bass • Silky Rolled-Off Highs',
    category: 'music',
    description:
      'Smooth, musical tilt reminiscent of vintage hi-fi amplifiers and vinyl playback, taming harsh digital glare.',
    tags: ['Warm', 'Analog', 'Vinyl', 'Smooth'],
    bands: tune([2.0, 3.0, 2.5, 1.0, 0.0, -0.5, -1.0, -2.0, -2.5, -3.0]),
  }),
  definePreset({
    id: 'music-v-shape-fun',
    name: 'Modern V-Shape (Dynamic)',
    subtitle: 'Deep Sub-Bass Punch + Crisp Treble Sparkle',
    category: 'music',
    description:
      'Energetic consumer hi-fi contour with deep low-end extension and sparkling cymbals for pop, EDM, and modern hip-hop.',
    tags: ['V-Shape', 'Pop', 'EDM', 'Dynamic'],
    bands: tune([5.0, 3.5, 1.0, -1.5, -2.5, -1.5, 0.5, 2.5, 4.0, 3.5]),
  }),
  definePreset({
    id: 'music-vocal-acoustic',
    name: 'Acoustic, Jazz & Vocals',
    subtitle: 'Intimate Midrange • Natural Instrument Timbre',
    category: 'music',
    description:
      'Brings acoustic guitars, pianos, strings, and lead vocals forward with airy upper-harmonic detail.',
    tags: ['Acoustic', 'Jazz', 'Vocals', 'Strings'],
    bands: tune([-1.0, -0.5, 0.0, 1.0, 2.0, 2.5, 3.0, 2.0, 1.5, 2.0]),
  }),
  definePreset({
    id: 'music-electronic-sub',
    name: 'Electronic & Deep Bass',
    subtitle: 'Sub-60 Hz Authority • Clean Transient Snap',
    category: 'music',
    description:
      'Emphasizes clean 31.5–63 Hz sub-bass impact while keeping 250 Hz tight so kicks never bleed into synths.',
    tags: ['EDM', 'Techno', 'Hip-Hop', 'Bass'],
    bands: tune([6.0, 4.0, 0.5, -2.5, -1.0, 0.0, 1.0, 2.0, 2.5, 1.5]),
  }),
  definePreset({
    id: 'music-rock-metal',
    name: 'Rock & Metal',
    subtitle: 'Tight Kick • Crunchy Guitar Mids • Controlled Cymbals',
    category: 'music',
    description:
      'Adds punch to drums and electric guitar bite around 2–4 kHz while preventing fatiguing 8 kHz cymbal wash.',
    tags: ['Rock', 'Metal', 'Guitar', 'Drums'],
    bands: tune([2.5, 3.0, 1.5, -2.0, -1.0, 1.5, 3.0, 2.5, -1.0, 0.5]),
  }),
  definePreset({
    id: 'music-classical-orchestral',
    name: 'Classical & Orchestral',
    subtitle: 'Wide Soundstage • Delicate String Air',
    category: 'music',
    description:
      'Preserves orchestral dynamic range with natural cello warmth and refined 8–16 kHz hall ambience.',
    tags: ['Classical', 'Orchestral', 'Soundstage', 'Hi-Fi'],
    bands: tune([1.0, 0.5, -0.5, 0.0, 0.5, 0.0, 1.0, 1.5, 2.5, 3.5]),
  }),

  // ═══════════════════════════════════════════════════════════════════════════
  // HEADPHONE MODELS — INDIVIDUAL PARAMETRIC CORRECTIONS
  // ═══════════════════════════════════════════════════════════════════════════
  definePreset({
    id: 'hp-hd600',
    name: 'Sennheiser HD 600',
    subtitle: 'Sub-Bass Extension + 3.5 kHz Shout Tame',
    category: 'headphones',
    description:
      'Compensates for the HD 600’s open-back sub-bass roll-off below 80 Hz and smooths its slight 3.5 kHz upper-mid forwardness.',
    tags: ['Sennheiser', 'HD 600', 'Open-Back', 'Parametric'],
    recommendedDevice: 'HD 600',
    bands: parametric([
      { freq: 45, gain: 4.5, q: 0.71, type: 'LS' },
      { freq: 105, gain: 1.5, q: 0.9, type: 'PK' },
      { freq: 220, gain: -1.2, q: 1.2, type: 'PK' },
      { freq: 3400, gain: -2.2, q: 2.2, type: 'PK' },
      { freq: 5800, gain: 1.5, q: 2.5, type: 'PK' },
      { freq: 11000, gain: 2.0, q: 0.71, type: 'HS' },
    ]),
  }),
  definePreset({
    id: 'hp-hd560s',
    name: 'Sennheiser HD 560S',
    subtitle: '4.5 kHz Glare Control + Sub-Bass Lift',
    category: 'headphones',
    description:
      'Tames the HD 560S’s analytical 4.5 kHz peak and adds linear sub-bass extension while keeping its neutral studio staging.',
    tags: ['Sennheiser', 'HD 560S', 'Open-Back', 'Parametric'],
    recommendedDevice: 'HD 560S',
    bands: parametric([
      { freq: 50, gain: 3.5, q: 0.71, type: 'LS' },
      { freq: 160, gain: -0.8, q: 1.0, type: 'PK' },
      { freq: 1500, gain: -1.0, q: 1.8, type: 'PK' },
      { freq: 4500, gain: -3.2, q: 3.2, type: 'PK' },
      { freq: 6200, gain: -1.5, q: 3.5, type: 'PK' },
      { freq: 12000, gain: 1.2, q: 0.71, type: 'HS' },
    ]),
  }),
  definePreset({
    id: 'hp-dt990-pro',
    name: 'Beyerdynamic DT 990 Pro',
    subtitle: 'Surgical 8.5 kHz Treble Spike Fix (Q 4.0)',
    category: 'headphones',
    description:
      'Targets the DT 990 Pro’s famous narrow 8.5 kHz treble peak with a high-Q parametric cut and cleans up 140 Hz mid-bass bloom.',
    tags: ['Beyerdynamic', 'DT 990', 'Open-Back', 'Sibilance Fix'],
    recommendedDevice: 'DT 990',
    bands: parametric([
      { freq: 45, gain: 3.0, q: 0.71, type: 'LS' },
      { freq: 140, gain: -3.0, q: 1.1, type: 'PK' },
      { freq: 450, gain: 1.2, q: 1.2, type: 'PK' },
      { freq: 2800, gain: 1.5, q: 1.8, type: 'PK' },
      { freq: 5800, gain: -3.5, q: 3.0, type: 'PK' },
      { freq: 8500, gain: -6.5, q: 4.0, type: 'PK' },
      { freq: 12500, gain: -2.0, q: 0.71, type: 'HS' },
    ]),
  }),
  definePreset({
    id: 'hp-dt770-pro',
    name: 'Beyerdynamic DT 770 Pro',
    subtitle: '4 kHz Dip Restore + 8.3 kHz Peak Tame',
    category: 'headphones',
    description:
      'Fills the DT 770 Pro’s recessed 4 kHz presence dip, tightens 210 Hz dip/boom transition, and smooths its 8.3 kHz treble spike.',
    tags: ['Beyerdynamic', 'DT 770', 'Closed-Back', 'Studio'],
    recommendedDevice: 'DT 770',
    bands: parametric([
      { freq: 65, gain: -1.5, q: 1.4, type: 'PK' },
      { freq: 210, gain: 2.5, q: 2.2, type: 'PK' },
      { freq: 3900, gain: 3.5, q: 2.6, type: 'PK' },
      { freq: 6100, gain: -2.5, q: 3.5, type: 'PK' },
      { freq: 8300, gain: -5.5, q: 3.8, type: 'PK' },
      { freq: 12000, gain: -1.5, q: 0.71, type: 'HS' },
    ]),
  }),
  definePreset({
    id: 'hp-wh1000xm5',
    name: 'Sony WH-1000XM5',
    subtitle: 'De-Mud 160 Hz Bass + Restore 3 kHz Clarity',
    category: 'headphones',
    description:
      'Reduces the WH-1000XM5’s warm upper-bass shelf and opens up vocal presence and treble extension.',
    tags: ['Sony', 'WH-1000XM5', 'ANC', 'Bluetooth'],
    recommendedDevice: 'WH-1000XM5',
    bands: parametric([
      { freq: 150, gain: -4.2, q: 0.85, type: 'PK' },
      { freq: 420, gain: -1.5, q: 1.4, type: 'PK' },
      { freq: 2800, gain: 2.8, q: 1.5, type: 'PK' },
      { freq: 5200, gain: 2.2, q: 2.4, type: 'PK' },
      { freq: 10000, gain: 2.5, q: 0.71, type: 'HS' },
    ]),
  }),
  definePreset({
    id: 'hp-ath-m50x',
    name: 'Audio-Technica ATH-M50x',
    subtitle: 'Tighten 125 Hz Punch • Smooth 4–10 kHz',
    category: 'headphones',
    description:
      'Balances the M50x’s V-shaped studio monitor tuning for flatter midrange accuracy and less upper-mid fatigue.',
    tags: ['Audio-Technica', 'ATH-M50x', 'Studio', 'Closed-Back'],
    recommendedDevice: 'M50x',
    bands: parametric([
      { freq: 125, gain: -3.0, q: 1.1, type: 'PK' },
      { freq: 380, gain: 1.8, q: 1.3, type: 'PK' },
      { freq: 1800, gain: -1.2, q: 2.0, type: 'PK' },
      { freq: 4200, gain: -2.2, q: 2.8, type: 'PK' },
      { freq: 9800, gain: -2.5, q: 3.5, type: 'PK' },
    ]),
  }),
  definePreset({
    id: 'hp-airpods-pro-2',
    name: 'Apple AirPods Pro 2',
    subtitle: 'Sub-Bass Precision + Upper Treble Air',
    category: 'headphones',
    description:
      'Refines AirPods Pro 2 on Windows PC by trimming slight 200 Hz warmth and adding clean 10 kHz air.',
    tags: ['Apple', 'AirPods Pro', 'TWS', 'IEM'],
    recommendedDevice: 'AirPods',
    bands: parametric([
      { freq: 60, gain: 1.5, q: 0.71, type: 'LS' },
      { freq: 200, gain: -1.8, q: 1.2, type: 'PK' },
      { freq: 3000, gain: 1.5, q: 1.8, type: 'PK' },
      { freq: 6500, gain: -1.5, q: 3.0, type: 'PK' },
      { freq: 11000, gain: 2.5, q: 0.71, type: 'HS' },
    ]),
  }),
  definePreset({
    id: 'hp-hyperx-cloud',
    name: 'HyperX Cloud II / III',
    subtitle: 'Clean Mid-Bass • Open Vocal Presence',
    category: 'headphones',
    description:
      'Reduces 140 Hz closed-cup boom and lifts the 3.5 kHz pinna dip common to HyperX Cloud gaming headsets.',
    tags: ['HyperX', 'Cloud', 'Gaming Headset'],
    recommendedDevice: 'HyperX',
    bands: parametric([
      { freq: 45, gain: 2.0, q: 0.71, type: 'LS' },
      { freq: 150, gain: -2.8, q: 1.2, type: 'PK' },
      { freq: 3500, gain: 3.2, q: 1.8, type: 'PK' },
      { freq: 7200, gain: -2.0, q: 3.2, type: 'PK' },
      { freq: 12000, gain: 1.5, q: 0.71, type: 'HS' },
    ]),
  }),
  definePreset({
    id: 'hp-inzone-h9-ii-ref',
    name: 'Sony INZONE H9 II — Reference Fix',
    subtitle: 'Restores 3–4 kHz Ear Gain • Tightens 250 Hz',
    category: 'headphones',
    description:
      'Parametric correction for the Sony INZONE H9 II 30mm driver: restores the 3–4 kHz dip, cleans 125–250 Hz warmth, and extends sub-bass.',
    tags: ['Sony', 'INZONE H9 II', 'Reference', 'Parametric'],
    recommendedDevice: 'INZONE H9 II',
    bands: parametric([
      { freq: 35, gain: 3.5, q: 0.71, type: 'LS' },
      { freq: 180, gain: -2.5, q: 1.1, type: 'PK' },
      { freq: 500, gain: -1.0, q: 1.4, type: 'PK' },
      { freq: 2400, gain: 2.0, q: 1.4, type: 'PK' },
      { freq: 3800, gain: 4.0, q: 1.6, type: 'PK' },
      { freq: 8500, gain: 2.2, q: 1.5, type: 'PK' },
      { freq: 14000, gain: 1.8, q: 0.71, type: 'HS' },
    ]),
  }),
  definePreset({
    id: 'hp-inzone-h9-ii-glasses',
    name: 'Sony INZONE H9 II — Glasses Seal Fix',
    subtitle: 'Sub-Bass Seal Compensation + Clear Mids',
    category: 'headphones',
    description:
      'Compensates for the low-bass seal loss measured on the H9 II when wearing glasses while keeping mids crisp.',
    tags: ['Sony', 'INZONE H9 II', 'Glasses', 'Sub-Bass'],
    recommendedDevice: 'INZONE H9 II',
    bands: tune([5.0, 3.5, -0.5, -2.0, -1.0, 0.0, 2.0, 3.5, 2.5, 2.0]),
  }),
  definePreset({
    id: 'hp-inzone-h9-ii-fps',
    name: 'Sony INZONE H9 II — Competitive FPS',
    subtitle: 'Footsteps (2–6 kHz) • Zero Explosion Mud',
    category: 'headphones',
    description:
      'Tailored for H9 II in tactical shooters: trims explosion rumble and highlights 2–6 kHz footstep and reload transients.',
    tags: ['Sony', 'INZONE H9 II', 'FPS', 'Footsteps', 'Competitive'],
    recommendedDevice: 'INZONE H9 II',
    bands: tune(
      [-3.5, -2.0, -1.5, -3.0, -2.5, -0.5, 2.5, 4.5, 3.5, 1.5],
      [0.71, 1.41, 1.41, 1.41, 1.41, 1.41, 1.5, 1.7, 1.5, 0.71]
    ),
  }),

  // ═══════════════════════════════════════════════════════════════════════════
  // GAMING — COMPETITIVE, IMMERSIVE & SIM RACING
  // ═══════════════════════════════════════════════════════════════════════════
  definePreset({
    id: 'gaming-fps-footsteps',
    name: 'FPS Competitive (Footsteps)',
    subtitle: 'Tactical Shooters • Valorant / CS2 / R6S',
    category: 'gaming',
    description:
      'High-passes sub-bass rumble and spotlights 2–8 kHz directional transients for rapid footstep, reload, and utility localization.',
    tags: ['FPS', 'Valorant', 'CS2', 'R6S', 'Footsteps', 'Competitive'],
    bands: parametric([
      { freq: 45, gain: 0, q: 0.71, type: 'HP' },
      { freq: 125, gain: -3.0, q: 1.2, type: 'PK' },
      { freq: 250, gain: -3.5, q: 1.3, type: 'PK' },
      { freq: 500, gain: -2.0, q: 1.4, type: 'PK' },
      { freq: 2200, gain: 3.0, q: 1.5, type: 'PK' },
      { freq: 4200, gain: 4.5, q: 1.7, type: 'PK' },
      { freq: 7500, gain: 3.0, q: 1.6, type: 'PK' },
    ]),
  }),
  definePreset({
    id: 'gaming-battle-royale',
    name: 'Battle Royale (Long-Range Cues)',
    subtitle: 'Apex / Warzone / PUBG • Distant Shots & Steps',
    category: 'gaming',
    description:
      'Controls vehicle and airstrike low-end drone while keeping distant gunfire and footsteps intelligible across open maps.',
    tags: ['Apex', 'Warzone', 'PUBG', 'Battle Royale'],
    bands: tune([-2.5, -3.0, -2.0, -1.5, 0.5, 1.5, 3.5, 3.5, 2.0, 0.5]),
  }),
  definePreset({
    id: 'gaming-open-world-rpg',
    name: 'Open-World RPG & Story',
    subtitle: 'Cinematic Immersion • Rich Orchestral Score',
    category: 'gaming',
    description:
      'Deep cinematic sub-bass and expansive upper-treble air for narrative adventures, fantasy scores, and atmospheric worlds.',
    tags: ['RPG', 'Story', 'Immersive', 'Single-Player'],
    bands: tune([4.0, 3.0, 1.0, -1.0, 0.0, 0.5, 1.5, 2.5, 2.5, 3.0]),
  }),
  definePreset({
    id: 'gaming-sim-racing',
    name: 'Sim Racing (Engine & Tire Scrub)',
    subtitle: 'Tire Slip Feedback + Exhaust Growl',
    category: 'gaming',
    description:
      'Highlights tire scrub frequencies (1–4 kHz) for traction limit feedback alongside visceral low-end engine rumble.',
    tags: ['Sim Racing', 'F1', 'Assetto Corsa', 'iRacing'],
    bands: tune([3.5, 3.0, 1.5, 0.0, 1.0, 2.5, 3.0, 2.5, 0.5, -0.5]),
  }),
  definePreset({
    id: 'gaming-moba-strategy',
    name: 'MOBA & Strategy (Clear Pings)',
    subtitle: 'Zero Fatigue • Crisp Voice Comms & Ability Cues',
    category: 'gaming',
    description:
      'Clean midrange focus for team voice chat, map pings, and ability audio cues over long ranked sessions.',
    tags: ['MOBA', 'League', 'Dota', 'RTS', 'Comms'],
    bands: tune([-2.0, -1.5, -1.0, 0.0, 1.5, 2.5, 2.0, 1.0, -0.5, -1.5]),
  }),

  // ═══════════════════════════════════════════════════════════════════════════
  // SPEAKERS & HARDWARE
  // ═══════════════════════════════════════════════════════════════════════════
  definePreset({
    id: 'hw-laptop-rescue',
    name: 'Laptop Speakers Rescue (HPF 75 Hz)',
    subtitle: 'Protects Micro-Drivers • Clear Speech & Body',
    category: 'hardware',
    description:
      'Applies a genuine 75 Hz High-Pass filter (12 dB/oct) to stop destructive sub-bass excursion on tiny laptop speakers while lifting 250 Hz warmth and 2–4 kHz clarity.',
    tags: ['Laptop', 'Speakers', 'High-Pass', 'Protection'],
    bands: parametric([
      { freq: 75, gain: 0, q: 0.71, type: 'HP' },
      { freq: 180, gain: 2.5, q: 1.2, type: 'PK' },
      { freq: 500, gain: -1.5, q: 1.4, type: 'PK' },
      { freq: 2400, gain: 3.0, q: 1.3, type: 'PK' },
      { freq: 6000, gain: 2.0, q: 1.4, type: 'PK' },
      { freq: 12000, gain: 1.5, q: 0.71, type: 'HS' },
    ]),
  }),
  definePreset({
    id: 'hw-desk-monitors',
    name: 'Desktop Monitors (Desk Bounce Fix)',
    subtitle: 'Cuts 140 Hz Desk Reflection Resonance',
    category: 'hardware',
    description:
      'Compensates for the classic 120–180 Hz acoustic boundary boost caused by nearfield monitors sitting directly on a wooden desk.',
    tags: ['Monitors', 'Nearfield', 'Speakers', 'Room Fix'],
    bands: parametric([
      { freq: 45, gain: 1.5, q: 0.71, type: 'LS' },
      { freq: 145, gain: -4.0, q: 2.0, type: 'PK' },
      { freq: 320, gain: -1.5, q: 1.5, type: 'PK' },
      { freq: 2500, gain: 1.0, q: 1.2, type: 'PK' },
      { freq: 10000, gain: 1.0, q: 0.71, type: 'HS' },
    ]),
  }),
  definePreset({
    id: 'hw-21-sub-tame',
    name: '2.1 PC Speakers (Subwoofer Tame)',
    subtitle: 'Tightens Boomy Under-Desk Subwoofer',
    category: 'hardware',
    description:
      'Controls muddy 63–125 Hz under-desk subwoofer boom so music and dialogue stay articulate.',
    tags: ['2.1', 'Subwoofer', 'Speakers'],
    bands: tune([-2.0, -4.0, -3.5, -1.0, 0.5, 1.0, 2.0, 2.5, 1.5, 1.0]),
  }),
  definePreset({
    id: 'hw-tv-soundbar',
    name: 'TV / Soundbar Living Room',
    subtitle: 'Clear Dialogue • Controlled Wall Boom',
    category: 'hardware',
    description:
      'Lifts vocal intelligibility across the room and trims boomy wall-corner bass buildup.',
    tags: ['TV', 'Soundbar', 'Living Room', 'Speakers'],
    bands: tune([0.5, -2.0, -2.5, -0.5, 1.0, 2.5, 3.5, 2.0, 1.0, 0.5]),
  }),

  // ═══════════════════════════════════════════════════════════════════════════
  // UTILITY, CINEMA & COMFORT
  // ═══════════════════════════════════════════════════════════════════════════
  definePreset({
    id: 'util-cinema-imax',
    name: 'Cinema / Blockbuster',
    subtitle: 'Deep Theater LFE + Clear Center Dialogue',
    category: 'utility',
    description:
      'Big-screen low-end impact paired with articulate 1–4 kHz dialogue clarity for films and series.',
    tags: ['Cinema', 'Movies', 'IMAX'],
    bands: tune([4.5, 3.5, 1.0, -1.5, 0.5, 1.5, 2.5, 2.0, 1.5, 1.0]),
  }),
  definePreset({
    id: 'util-dialogue-priority',
    name: 'Dialogue & Podcast Priority',
    subtitle: 'High-Pass 80 Hz • Broadcast Speech Clarity',
    category: 'utility',
    description:
      'Cuts mic rumble, explosions, and fan hum with an 80 Hz High-Pass filter while spotlighting human speech (1–3 kHz).',
    tags: ['Dialogue', 'Podcast', 'YouTube', 'Discord', 'Voice'],
    bands: parametric([
      { freq: 80, gain: 0, q: 0.71, type: 'HP' },
      { freq: 200, gain: -3.0, q: 1.2, type: 'PK' },
      { freq: 1200, gain: 2.5, q: 1.1, type: 'PK' },
      { freq: 2800, gain: 3.5, q: 1.4, type: 'PK' },
      { freq: 8000, gain: -2.0, q: 0.71, type: 'HS' },
    ]),
  }),
  definePreset({
    id: 'util-late-night',
    name: 'Late Night Loudness',
    subtitle: 'Fletcher-Munson • Full Sound at Low Volume',
    category: 'utility',
    description:
      'Compensates for human equal-loudness sensitivity loss at quiet evening listening levels.',
    tags: ['Night', 'Quiet', 'Loudness', 'Fletcher-Munson'],
    bands: tune([4.5, 3.5, 1.0, -1.0, -1.5, -1.0, 0.5, 2.0, 3.0, 3.5]),
  }),
  definePreset({
    id: 'util-fatigue-free',
    name: 'Fatigue-Free (8h+ Work)',
    subtitle: 'Gentle Treble Roll-Off • Relaxed Comfort',
    category: 'utility',
    description:
      'Softens upper-mid and treble energy to prevent ear fatigue during long work, coding, or editing sessions.',
    tags: ['Comfort', 'Work', 'Soft', 'Long Session'],
    bands: tune([1.0, 1.5, 1.0, 0.5, 0.0, -0.5, -1.5, -3.0, -4.0, -4.5]),
  }),
  definePreset({
    id: 'util-sibilance-tame',
    name: 'De-Esser / Sibilance Relief',
    subtitle: 'Surgical 5–8 kHz Softening for Sensitive Ears',
    category: 'utility',
    description:
      'Attenuates harsh 5–8 kHz sibilance peaks without dulling the rest of the mix.',
    tags: ['Sensitive', 'De-Esser', 'Comfort', 'Treble'],
    bands: parametric([
      { freq: 3800, gain: -1.5, q: 1.8, type: 'PK' },
      { freq: 6200, gain: -5.0, q: 2.8, type: 'PK' },
      { freq: 8500, gain: -4.0, q: 2.5, type: 'PK' },
    ]),
  }),
  definePreset({
    id: 'util-basshead-safe',
    name: 'Basshead Safe (Zero Clip)',
    subtitle: 'Subwoofer Feel • Auto-Headroom Protected',
    category: 'utility',
    description:
      'Deep, clean sub-bass authority (+7 dB at 31.5 Hz) with automatic anti-clipping headroom.',
    tags: ['Bass', 'Basshead', 'Subwoofer', 'Punch'],
    bands: tune([7.0, 5.5, 2.5, -0.5, -1.0, 0.0, 1.0, 2.0, 2.0, 1.5]),
  }),
];

export const DEFAULT_PRESET_ID = 'music-studio-reference';
export const DEFAULT_FAVORITE_IDS = [
  'music-studio-reference',
  'music-harman-tilt',
  'gaming-fps-footsteps',
  'util-late-night',
];
