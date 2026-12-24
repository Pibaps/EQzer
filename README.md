# EQzer

[![Télécharger EQzer (.exe Windows 11)](https://img.shields.io/badge/T%C3%A9l%C3%A9charger_EQzer-.exe_Windows_11-6366f1?style=for-the-badge&logo=windows11&logoColor=white)](https://github.com/Pibaps/EQzer/releases/latest)

**Égaliseur premium, ultra-simple et « zéro-hijack » pour Windows 11**, livré avec une bibliothèque de **32 presets soignés** dont **8 profils dédiés au Sony INZONE H9 II**.
Tout est inclus dans un seul **`.exe`** (installation du moteur audio en 1 clic directement dans l'app, zéro logiciel externe à aller chercher).

> **Pourquoi zéro-hijack ?**
> Contrairement aux logiciels qui créent des périphériques audio virtuels et prennent l'aggro du son Windows (coupures quand on branche/débranche le casque, routing cassé avec les haut-parleurs), **EQzer** s'appuie sur **Equalizer APO** (natif Windows Audio Processing Object) :
> - **Aucun câble virtuel** — votre sortie Windows par défaut reste intacte.
> - **Branchement / débranchement à chaud sans bug** — passez librement du **Sony INZONE H9 II** aux haut-parleurs.
> - **ON / OFF instantané et fiable** — un seul clic écrit un commentaire de bypass dans `eqzer.txt`. Zéro latence, zéro pop, zéro CPU.
> - **Auto-Headroom (anti-clipping)** — le préampli s'ajuste automatiquement pour éviter toute saturation.
> - **Sauvegarde automatique** — EQzer ne touche qu'à **une seule ligne** (`Include: eqzer.txt`) dans `config.txt` après backup, désinstallable proprement en 1 clic.

---

## Fonctionnalités

- **Courbe interactive en temps réel** (mathématiques biquad RBJ exactes : Low-Shelf, Peaking, High-Shelf, 20 Hz – 20 kHz)
- **Égaliseur 10 bandes** (`31.5 Hz` → `16 kHz`) avec drag vertical, double-clic pour remettre à `0 dB`, molette pour réglage fin et toggle individuel par bande
- **Switch A / B** instantané pour comparer deux courbes en un clic
- **Ciblage par périphérique** (`INZONE H9 II`, `Speakers`, ou `All Output Devices`)
- **Pré-écoute intégrée (Web Audio API)** : testez vos presets immédiatement avec un accord synthétique, du bruit rose ou votre propre fichier audio
- **Bibliothèque de 32 presets** :
  - **Sony INZONE H9 II (8 profils dédiés)** : Studio Balanced (Harman Fix), FPS Pro (Footsteps), Esports Clarity, Immersion RPG / Solo, Music Warm Hi-Fi, EDM & Deep Bass, Night Mode, Discord & Voice
  - **Gaming** : FPS Competitive, Battle Royale Spatial, RPG & Open World, Racing & Sim, Retro & Indie
  - **Musique** : Flat / Reference, Electronic / EDM, Hip-Hop / Trap, Rock / Metal, Pop / Modern, Jazz / Acoustic, Classical / Orchestral, Lo-Fi / Chill, Synthwave / Retrowave, R&B / Soul
  - **Matériel & Haut-parleurs** : Laptop Speakers Rescue, Desktop Monitors Nearfield, Open-Back Sub-Bass Lift, Closed-Back Air & Stage, Earbuds / IEM Balanced
  - **Utilitaire & Films** : Cinema / Movies, Podcasts & YouTube Voice, Late Night Loudness, Fatigue Free
- **Presets personnalisés** : sauvegarder, mettre en favori, importer/exporter au format **Equalizer APO / Peace / AutoEQ** (`.txt`)
- **App Windows 11 légère (Tauri v2 + Rust)** avec icône dans la barre des tâches (system tray)

---

## Installation sur Windows 11

1. Installez **[Equalizer APO](https://sourceforge.net/projects/equalizerapo/)** (gratuit & open-source) et cochez votre casque (ex. `INZONE H9 II - Game`) et/ou vos haut-parleurs dans son Configurator, puis redémarrez une fois.
2. Lancez **EQzer** (compilez via `npm run tauri build` ou téléchargez l'artefact produit par le workflow GitHub Actions *Build Windows 11 App*).
3. Dans EQzer, cliquez sur **Setup / Export → Connect EQzer Safely** : c'est tout !

---

## Développement local

```bash
npm install
npm run dev         # Lancer l'interface en mode preview (Web Audio + export .txt)
npm run typecheck   # Vérification TypeScript stricte
npm test            # Tests unitaires DSP & configs Equalizer APO (Vitest)
npm run build       # Build de production Vite
```

Pour générer l'installateur Windows 11 (`.msi` / `.exe`) en local sous Windows :

```bash
npm run tauri build
```

Ou lancez le workflow GitHub Actions **Build Windows 11 App** (`workflow_dispatch` ou tag `v*`).

---

## Structure du projet

```text
EQzer/
├── src/
│   ├── audio/
│   │   ├── dsp.ts              # Biquad RBJ, courbe composite, auto-preamp
│   │   ├── apoConfig.ts        # Générateur & parseur Equalizer APO (.txt)
│   │   ├── auditionEngine.ts   # Moteur de pré-écoute Web Audio API
│   │   └── __tests__/dsp.test.ts
│   ├── bridge/tauriBridge.ts   # Pont IPC Tauri v2 (avec fallback web)
│   ├── components/             # EqGraph, BandSliders, PresetLibrary, SetupModal
│   ├── data/presets.ts         # 32 presets dont 8 Sony INZONE H9 II
│   └── types/eq.ts
├── src-tauri/
│   ├── src/apo.rs              # Bridge Rust sûr vers Equalizer APO
│   ├── src/main.rs             # Entrée Tauri v2 + system tray Windows
│   ├── Cargo.toml
│   └── tauri.conf.json
├── presets/sony-inzone-h9-ii/  # Fichiers .txt prêts à l'emploi pour Equalizer APO
└── .github/workflows/          # CI Linux + build Windows 11 automatique
```

---

## Licence

MIT
