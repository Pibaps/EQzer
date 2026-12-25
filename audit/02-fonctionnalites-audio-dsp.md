# 02 — Audit Fonctionnalités, Domaine Audio & DSP

Cet axe évalue la rigueur mathématique DSP, la fidélité par rapport à Equalizer APO, la qualité du moteur d'audition, la crédibilité acoustique de la bibliothèque de presets, et les écarts fonctionnels majeurs face aux égaliseurs professionnels Windows (*FabFilter Pro-Q, Sonarworks SoundID, SteelSeries Sonar, Peace GUI, Elgato Wave Link*).

---

## 1. Exactitude DSP & Mathématiques Audio

### 1.1 [Critique] Divergence mathématique sur les filtres Shelving (`LS`/`HS`) entre Graphe, Equalizer APO et Web Audio
- **Fichiers & lignes :** `src/audio/dsp.ts:55,71-87`, `src/audio/apoConfig.ts:69,78`, `src/audio/auditionEngine.ts:120-124,293-301`
- **Preuve :**
  - `dsp.ts` calcule les filtres `LS`/`HS` selon la formule RBJ paramétrée par **Q** (`alpha = sinW0 / (2 * safeQ)`).
  - `apoConfig.ts` émet `LSC`/`HSC` avec `Q` (cohérent avec `dsp.ts` dans Equalizer APO).
  - `auditionEngine.ts` utilise un `BiquadFilterNode` (`lowshelf`/`highshelf`) et assigne `filter.Q.value = this.clampFilterQ(band.q)`.
- **Pourquoi cela fait amateur :** D'après la spécification W3C Web Audio API, **`BiquadFilterNode` ignore totalement `Q` pour `lowshelf` et `highshelf`** (pente figée à $S = 1$). Pour tout filtre shelf dont $Q \neq 0.7071$ (courant sur AutoEQ/REW/Squiglink), le son de l'audition est **mathématiquement différent** de la courbe affichée et de ce qu'applique Equalizer APO.
- **Standard professionnel :** Implémenter la chaîne d'audition via `IIRFilterNode` ou `AudioWorkletNode` (biquad TDF-II avec lissage des coefficients) en utilisant exactement les coefficients de `dsp.ts`.

### 1.2 [Critique] Corruption silencieuse des fréquences sur `LSQ`/`HSQ` et parser APO très incomplet
- **Fichiers & lignes :** `src/audio/apoConfig.ts:124-137`
- **Constat :**
  1. `parseApoConfig` convertit silencieusement `LSQ`/`HSQ` (fréquence de coin) en `LS`/`HS`, qui sont ensuite ré-exportés en `LSC`/`HSC` (fréquence centrale à demi-gain). Cela **décale la réponse en fréquence** du filtre importé.
  2. La regex échoue sur des syntaxes Equalizer APO / REW / AutoEQ pourtant standards : `LS 6 dB` (pente en dB/oct), `BWOct` (largeur en octaves), `LP`/`HP`/`LPQ`/`HPQ`/`BP`/`NO`/`AP`, `GraphicEQ:` (format natif de nombreux profils AutoEQ), `Channel: L/R`, séparateurs décimaux européens, ou filtres sans `Gain`.
- **Standard professionnel :** Parser complet conforme à la grammaire Equalizer APO + support natif AutoEQ (`GraphicEQ` & Parametric), REW, Squiglink et `.peace` (INI), avec conversion exacte `BWOct ↔ Q` / `S ↔ Q` et liste explicite d'avertissements pour toute directive ignorée.

### 1.3 [Critique] Absence des types de filtres essentiels (`HP`, `LP`, `Notch`, `Band-Pass`, `All-Pass`)
- **Fichiers & lignes :** `src/types/eq.ts:1`, `src/data/presets.ts:786`
- **Constat :** `FilterType` est limité à `'PK' | 'LS' | 'HS'`. Impossible de poser un passe-haut (`HPQ` 12/24 dB/oct) pour filtrer le rumble ou protéger de petits haut-parleurs (le preset `hw-laptop-rescue` se contente d'un Low-Shelf `-4 dB` à `31.5 Hz`, qui laisse passer toute l'excursion destructrice sous 60 Hz), ni un Notch chirurgical contre une résonance.
- **Standard professionnel :** Supporter `PK`, `LSC`, `HSC`, `HPQ`, `LPQ`, `NO`, `BP`, `AP` et pentes multiples (`6/12/18/24 dB/oct`).

### 1.4 [Majeur] Fréquence d'échantillonnage figée à 48 kHz (cramping Nyquist ignoré)
- **Fichiers & lignes :** `src/audio/dsp.ts:12,196,214,241`, `src/components/EqGraph.tsx:58`, `src/App.tsx:283`, `src/audio/apoConfig.ts:54`, `src/audio/auditionEngine.ts:39`
- **Constat :** `DEFAULT_SAMPLE_RATE = 48000` est utilisé partout sans jamais interroger le vrai sample rate du périphérique Windows (ni même `this.ctx.sampleRate` dans `AuditionEngine`). Or les filtres biquad bilinéaires subissent un cramping marqué près de Nyquist : les bandes à `8 kHz` et `16 kHz` (présentes dans les 76 presets) ont des courbes et des pics différents en 44.1 kHz, 48 kHz et 96/192 kHz.
- **Standard professionnel :** Lire la fréquence d'échantillonnage réelle du endpoint Windows (via Core Audio / WASAPI) ou permettre son choix explicite, et la propager partout.

### 1.5 [Majeur] Auto-Preamp / Anti-Clipping mathématiquement insuffisant sous Windows 11
- **Fichiers & lignes :** `src/types/eq.ts:73-74`, `src/audio/dsp.ts:214-246`
- **Constat :**
  1. **Marge `0.2 dB` trop faible** : les filtres IIR à phase minimale créent des *Inter-Sample Peaks* (True Peaks) de `+1` à `+3 dB` même quand la magnitude fréquentielle ne dépasse pas `0 dB`. Or le **WASAPI `CAudioLimiter`** de Windows 11 s'enclenche agressivement à `-0.14 dBFS` (pompage et distorsion).
  2. **Plancher `PREAMP_MIN_DB = -18 dB` insuffisant** : plusieurs bandes boostées se somment au-delà de `+25 dB`, provoquant un clipping silencieux sans avertissement UI.
  3. **Grille grossière (160 points)** : avec $Q$ jusqu'à `18`, un pic étroit peut passer entre deux points d'évaluation.
- **Standard professionnel :** Marge configurable (1.0–1.5 dB par défaut), plancher étendu (ex. `-30 dB`), échantillonnage haute résolution (≥ 512–1024 points) et alerte visuelle de clipping.

### 1.6 [Modéré] Bornes de paramètres incohérentes et poignées Shelf visuellement déconnectées
- **Fichiers & lignes :** `src/types/eq.ts:6-7`, `src/audio/dsp.ts:13-16,50`, `src/components/EqGraph.tsx:233-236`
- **Constat :** Commentaire `q: 0.2 .. 10` dans `eq.ts:7` vs clamp réel `0.1 .. 18` ; gain limité à `±15 dB` (contre `±24/30 dB` en studio/correction de pièce) ; et sur `EqGraph`, un point Shelf `+6 dB` est dessiné flottant à `+6 dB` alors que la courbe passe à `+3 dB` (mi-gain) à `Fc`.
- **Standard professionnel :** Constantes centralisées et affichage cohérent (avec courbe individuelle de la bande sélectionnée).

---

## 2. Moteur d'Audition (`src/audio/auditionEngine.ts`)

### 2.1 [Critique] Double-égalisation (Double-EQ) sur Windows lorsque Equalizer APO est actif
- **Fichiers & lignes :** `src/audio/auditionEngine.ts:86-94,118-131`, `src/App.tsx:452,469-471,595-621`
- **Constat :** `AuditionEngine` applique toute la chaîne `BiquadFilterNode` + `preampNode` dans Web Audio puis envoie le signal vers la sortie Windows, où **Equalizer APO applique déjà cette même courbe `eqzer.txt`**. L'utilisateur entend donc l'EQ **en double** (`+4 dB` devient `+8 dB`, `-4 dB` devient `-8 dB`), faussant toute écoute critique.
- **Standard professionnel :** Bypasser automatiquement les filtres Web Audio quand Equalizer APO est actif sur le périphérique de sortie (jouer le signal brut à travers APO), et n'activer la simulation Web Audio qu'en mode `web-preview` ou quand APO est inactif.

### 2.2 [Majeur] Glitches, clicks et pops audio sur les transitions
- **Fichiers & lignes :** `src/audio/auditionEngine.ts:104-132,148-164,182,206,276-286,296`
- **Constat :** Aucun fade-in/fade-out sur `startPinkNoise`, `startWarmChord` ou `stop()` ; `rebuildFilterChain()` déconnecte/reconnecte le graphe à chaud sans rampe ; changement de `f.type` en direct sans crossfade.
- **Standard professionnel :** Rampe `linearRampToValueAtTime` / `exponentialRampToValueAtTime` de 15–30 ms sur chaque start/stop/rebuild et crossfade lors des changements de topologie.

### 2.3 [Majeur] Sources de test amatrices, mono et acoustiquement inadaptées
- **Fichiers & lignes :** `src/audio/auditionEngine.ts:43-84,187-264`
- **Constat :**
  - **Pink Noise** : mono, boucle courte de 3 secondes (périodicité audible), coefficients Paul Kellet figés pour 44.1 kHz (pente faussée à 96/192 kHz).
  - **Warm Synth** : 7 oscillateurs statiques mono sans transitoires et quasi **sans énergie entre 8 et 16 kHz** (impossible de juger la sibilance, l'air ou l'imagerie).
  - **Audio File** : aucun transport (ni Pause, ni barre de progression/seek, ni boucle A–B, ni durée).
  - **Absences critiques** : pas de **sine sweep logarithmique 20 Hz–20 kHz**, pas de **générateur de sinus pur réglable** (pour chasser les résonances d'un casque à l'oreille), pas de bruit blanc, ni test L/R / polarité.
- **Standard professionnel :** Générateur complet (sinus réglable, sweep log, bruit rose stéréo corrigé au sample rate, bruit blanc, test L/R/Phase) et lecteur de fichier avec transport complet.

### 2.4 [Modéré] Ordre DSP inversé et `ctx.resume()` non attendu
- **Fichiers & lignes :** `src/audio/auditionEngine.ts:95-97,128-140`
- **Constat :** La chaîne met `preampNode` **après** les filtres (à l'inverse de `apoConfig.ts`), et `void this.ctx.resume()` n'est pas `await`.

---

## 3. Bibliothèque de Presets (`src/data/presets.ts` & `presets/*`)

### 3.1 [Critique] Contradiction directe entre les fichiers statiques `presets/*.txt` et `src/data/presets.ts`
- **Fichiers & lignes :** `presets/sony-inzone-h9-ii/studio-balanced.txt`, `presets/sony-inzone-h9-ii/fps-footsteps.txt`, `src/data/presets.ts:56-66,95-168`
- **Constat :**
  - `presets/sony-inzone-h9-ii/studio-balanced.txt` **booste** 250 et 500 Hz (`+0.5 dB`) avec un preamp `-4.2 dB` insuffisant, alors que `h9ii-studio-balanced` dans `presets.ts` **coupe** ces fréquences (`-2.0 dB` / `-1.0 dB`).
  - `presets/sony-inzone-h9-ii/fps-footsteps.txt` **booste** les basses (`+1.0` / `+1.5 dB`), à l'opposé de tous les profils `h9ii-fps-*` de `presets.ts` qui les coupent de `-3` à `-7 dB`.
  - Ces fichiers `.txt` sont des reliquats orphelins jamais chargés par l'app.
- **Standard professionnel :** Source de vérité unique (génération des `.txt` depuis les données ou chargement direct), aucune duplication divergente dans le dépôt.

### 3.2 [Critique] 17 presets sur 76 ont un `preamp` hardcodé faux qui provoque du clipping
- **Fichiers & lignes :** `src/data/presets.ts:48,102,117,132,147,162,177,225,264,275...`, `src/App.tsx:481`
- **Preuve** (somme exacte des biquads RBJ à 48 kHz) :
  - `h9ii-fnatic-esports` : `preamp: -4.0`, pic composite réel = **`+4.89 dB`** (clipping `+0.89 dB`)
  - `h9ii-fps-r6s` : `preamp: -4.5`, pic réel = **`+5.38 dB`** (`+0.88 dB`)
  - `h9ii-fps-valorant` : `preamp: -4.5`, pic réel = **`+5.33 dB`** (`+0.83 dB`)
  - `h9ii-fps-cs2` : `preamp: -4.6`, pic réel = **`+5.38 dB`** (`+0.78 dB`)
  - `h9ii-harman-xm6-fix` : `preamp: -4.2`, pic réel = **`+4.76 dB`** (`+0.56 dB`)
  - Au total, **17 presets** dépassent `0 dB` de plus de `+0.5 dB` dès que `autoPreamp` est désactivé.
- **Standard professionnel :** Calculer automatiquement le `preamp` de chaque preset via `computeAutoPreampDb` (ou le vérifier par un test unitaire bloquant en CI).

### 3.3 [Majeur] Manque de crédibilité acoustique, biais personnel et quasi-doublons
- **Fichiers & lignes :** `src/data/presets.ts:8-24,38-252,452-472,686-776,937`
- **Constat :**
  1. **Non-sens acoustique sur Harman / IEF** : `music-harman-2018` et `music-ief-neutral` sont proposés comme EQ universels, alors que ce sont des **courbes cibles mesurées** (qui n'ont de sens qu'en tant que différentiel *Cible − Mesure du casque*).
  2. **Regroupements matériels incohérents** : `Sennheiser HD 560S / HD 600` (signatures acoustiques opposées !), `DT 770 / DT 990`, `WH-1000XM5 / XM6`, `AirPods / Bluetooth Earbuds`, `IEMs`.
  3. **Grille fixe à l'octave** : 66 presets sur 76 gardent $Q = 1.41$ sur des fréquences fixes, incapable de corriger un pic étroit (ex. 8.5 kHz d'un DT 990 à $Q \approx 4$).
  4. **Gonflage artificiel du catalogue** : **21 paires de presets** ont une distance L1 totale $\le 3.5\text{ dB}$ sur l'ensemble des 10 bandes (`gaming-valorant` vs `gaming-cs2` ne diffèrent que de `1.5 dB` cumulés — `0.5 dB` sur 3 bandes !).
- **Standard professionnel :** Intégrer la base **AutoEQ / Oratory1990** (modèles individuels mesurés avec fréquences et `Q` paramétriques) et séparer **Calibration Casque** vs **Profil de Goût / Jeu**.

### 3.4 [Majeur] Import/Export caché et incomplet
- **Fichiers & lignes :** `src/components/SetupModal.tsx:119-129,625-674`
- **Constat :** Import relégué dans un `<textarea>` de 3 lignes au fond de `SetupModal` (ni sélection de fichier `.txt`/`.peace`/`.json`, ni glisser-déposer). Aucun export de preset individuel ni sauvegarde/restauration de la bibliothèque utilisateur.

---

## 4. Manques Fonctionnels Majeurs vs EQ Windows Professionnel

| # | Sévérité | Fonctionnalité manquante / incomplète | Preuve dans le code | Standard professionnel |
| :--- | :--- | :--- | :--- | :--- |
| 4.1 | **Critique** | **EQ faussement paramétrique** (`Fc`, `Q`, `Type`, ajout/suppression impossibles) | `App.tsx:486-506`, `EqGraph.tsx:71-81`, `BandSliders.tsx:5-12` | Édition complète `Fc`/`Q`/`Type`, création/suppression dynamique jusqu'à 24–31 bandes. |
| 4.2 | **Critique** | **Pas de profils multi-périphériques simultanés** | `AudioDevice` inutilisé (`eq.ts:35-43`), un seul `selectedDeviceSelector` (`App.tsx:205`) | Profil EQ dédié par sortie Windows (Casque, Enceintes, HDMI) actif simultanément via plusieurs blocs `Device:` dans `eqzer.txt`. |
| 4.3 | **Critique** | **Pas d'Auto-Switch par jeu / application** | Absent de `src-tauri` et `App.tsx` malgré 16 presets de jeux | Bascule automatique de profil au lancement/focus d'un jeu ou logiciel (Valorant, CS2, DAW, Spotify). |
| 4.4 | **Majeur** | **Zéro Undo / Redo** | Absent de `App.tsx` (`Flat` et changement de preset destructifs) | Historique complet `Ctrl+Z` / `Ctrl+Y`. |
| 4.5 | **Majeur** | **Pas d'EQ L/R indépendant ni Balance / Mid-Side** | `Channel: all` hardcodé (`apoConfig.ts:51`) | Routage `Channel: L` / `Channel: R` / Mid-Side pour compenser un déséquilibre de transducteurs ou auditif. |
| 4.6 | **Majeur** | **Pas de RTA / FFT temps réel, VU-mètre ni LED de clipping** | `EqGraph.tsx` purement statique ; aucune capture loopback | Spectre FFT pré/post-EQ en arrière-plan + VU-mètre True Peak avec indicateur de clipping. |
| 4.7 | **Majeur** | **Pas de Solo de bande** | `BandSliders.tsx` n'a que le bypass par bande | Mode Solo (passe-bande centré sur `Fc`/`Q`) pour isoler à l'oreille résonances, sibilances ou bruits de pas. |
| 4.8 | **Majeur** | **System Tray incomplet, pas de Close-to-Tray ni d'Autostart** | `src-tauri/src/main.rs:99-127` (menu 2 items, pas de `CloseRequested`, pas d'autostart) | Réduction tray à la fermeture, démarrage auto Windows minimisé, menu tray riche (ON/OFF, A/B, favoris). |
| 4.9 | **Majeur** | **Aucun raccourci clavier global** | Seulement `Escape` dans les modales (`App.tsx:399`) | Hotkeys globaux Windows (`Ctrl+Alt+B` Bypass, `Ctrl+Alt+1..9` favoris en jeu sans Alt-Tab). |
| 4.10 | **Modéré** | **Comparaison A/B biaisée** | `manualPreamp`/`autoPreamp` partagés entre A et B (`App.tsx:203-204`) | Preamp indépendant par slot + option *Loudness Match* pour comparer à volume perçu égal. |
| 4.11 | **Modéré** | **Gestion fragile des presets custom** | Stockage `localStorage` uniquement ; impossible de renommer/mettre à jour/dupliquer ; `recommendedDevice` enregistré (`App.tsx:537`) mais jamais appliqué | Stockage JSON dans `%APPDATA%/EQzer/`, CRUD complet, export/import de sauvegarde complète. |
| 4.12 | **Modéré** | **Graphe sans courbes individuelles ni aperçu Preamp** | `EqGraph.tsx:58-69` | Courbe de bande sélectionnée + aperçu courbe post-preamp / zone de clipping. |
| 4.13 | **Mineur** | **Sous-exploitation d'Equalizer APO** | Uniquement `Device`/`Channel`/`Preamp`/`Filter` | Support optionnel Convolution (FIR / AutoEQ IR / HeSuVi), Crossfeed (BS2B), Delay par canal, VST. |
