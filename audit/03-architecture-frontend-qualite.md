# 03 — Audit Architecture Interne Frontend, Qualité de Code & Tests

Cet axe évalue la qualité d'ingénierie frontend (`React 19`, `TypeScript`, `Vite`, `Vitest`), la gestion d'état, la résilience aux erreurs, la performance temps réel et la fiabilité réelle de la suite de tests.

---

## 1. Architecture & Modularité

### 1.1 [Critique] « God Component » `App.tsx` de 1 196 lignes mélangeant toutes les couches
- **Fichier & lignes :** `src/App.tsx:1-1196`
- **Constat :** Un seul fichier cumule 7 responsabilités : couche de persistance/sanitization (`lignes 35–188`), orchestration IPC Tauri (`lignes 331–379, 444–466`), cycle de vie Web Audio (`lignes 237, 469–471, 579–641`), gestion des toasts, 20 `useState` + 8 `useRef` + 5 `useEffect` + 6 `useMemo`, tout le layout principal et la modale complète `Save Custom Preset` (`lignes 1095–1169`).
- **Preuve :** `src/__tests__/persistence.test.ts:2` est forcé d'importer la logique métier directement depuis le composant racine (`import { STORAGE_KEY, loadState, sanitizeBand, sanitizePreset } from '../App';`).
- **Standard professionnel :** Séparer strictement :
  - `src/services/persistence.ts` (schéma, validation, migrations)
  - `src/store/useEqStore.ts` (Zustand ou Context + `useReducer`)
  - `src/hooks/` (`useApoSync.ts`, `useAudition.ts`, `useToast.ts`)
  - Composants dédiés (`HeaderConsole`, `WarningBanner`, `ActivePresetBar`, `SignalGeneratorBar`, `SavePresetModal`), gardant `App.tsx` sous 120 lignes.

### 1.2 [Majeur] Modale monolithique `SetupModal.tsx` (678 lignes) couplée directement au bridge natif
- **Fichier & lignes :** `src/components/SetupModal.tsx:18-26,444-565`
- **Constat :** `SetupModal` importe directement 7 commandes Tauri, gère ses téléchargements `Blob`, son presse-papier, ses timers, et **duplique intégralement** le tableau des périphériques entre vue mobile (`sm:hidden`, lignes 444–500) et vue desktop (`hidden sm:block`, lignes 503–565). Impossible à tester ou réutiliser sans mocker le bridge global.
- **Standard professionnel :** Injecter un hook/contrôleur `useApoDiagnostics()` et découper en sous-composants (`DiagnosticsStatusCard`, `DeviceEndpointsList`, `ApoConfigPreview`, `ApoImportForm`).

### 1.3 [Modéré] Code mort, contrats de types divergents et constantes magiques dupliquées
- **Fichiers & lignes :** `src/types/eq.ts:7,35-43,76-87`, `src/bridge/tauriBridge.ts:158-168`, `src/App.tsx:77-79`, `src/audio/dsp.ts:50`, `src/audio/apoConfig.ts:73,137`, `src/audio/auditionEngine.ts:29`
- **Constat :**
  - `AudioDevice` et `EqState` (`src/types/eq.ts`) sont inutilisés et `EqState` diverge de `PersistedState` (`src/App.tsx:37-50`).
  - `openExternalUrl` (`tauriBridge.ts:158`) est exportée mais jamais appelée.
  - Les bornes `0.1` / `18` (Q) et `-15` / `15` (gain) sont répétées en dur dans 5 fichiers.
- **Standard professionnel :** Source de vérité unique pour les constantes DSP et détection automatique du code mort (Knip / ESLint).

---

## 2. Gestion d'état, Persistance & Concurrence

### 2.1 [Critique] Sérialisation `JSON.stringify` + `localStorage.setItem` synchrone à 60–120 Hz sur chaque drag
- **Fichier & lignes :** `src/App.tsx:406-437`
- **Constat :** Chaque mouvement de souris dans `EqGraph` ou `BandSliders` déclenche sans aucun debounce un `useEffect` qui sérialise tout l'état (y compris tous les `customPresets`) et bloque le main thread via `localStorage.setItem`.
- **Standard professionnel :** Debounce de 300–500 ms avec flush sur `beforeunload`/`visibilitychange`, séparation des clés de stockage (`eq.session` vs `eq.customPresets`), ou persistance asynchrone via `tauri-plugin-store`.

### 2.2 [Critique] Race condition sur l'ordre d'écriture APO et double écriture au démarrage
- **Fichier & lignes :** `src/App.tsx:331-379,383-384,440-466`
- **Constat :**
  1. **Double écriture systématique au boot** : `refreshApoStatus(true)` écrit `eqzer.txt` (ligne 356), mais le passage de `canSyncApo` à `true` redéclenche le `useEffect` 45 ms plus tard pour réécrire exactement le même fichier.
  2. **Race condition d'écriture disque** : `syncSeqRef` ne protège que `setSyncError`, pas l'ordre d'exécution dans le backend Rust. Deux appels concurrents peuvent se croiser et laisser une ancienne courbe dans `eqzer.txt`.
  3. **Zéro throttle sur `window.focus`** (lignes 383–384) : chaque Alt+Tab scanne le registre Windows et réécrit `eqzer.txt`.
  4. **Absence de garde `isMounted`** dans `refreshApoStatus` après les `await`.
- **Standard professionnel :** File d'écriture sérialisée « single-flight / latest-wins » (ou `sequenceId` vérifié côté Rust), cleanup propre et cooldown de 2–5 s sur `window.focus`.

### 2.3 [Majeur] Bug d'état : fuite de `manualPreamp`/`autoPreamp` entre les slots A et B
- **Fichier & lignes :** `src/App.tsx:203-204,214-226,473-484,643-654`
- **Constat :** Les réglages de préampli sont globaux au lieu d'appartenir à chaque slot A/B. `handleCopySlot` ne les copie pas, et `selectedBandId` n'est jamais réinitialisé lors d'un changement de slot/preset ou d'import.
- **Standard professionnel :** Modéliser `EqSlotState { presetId, bands, autoPreamp, manualPreamp }` par slot dans un reducer atomique.

### 2.4 [Modéré] Absence de versioning structuré du schéma de persistance
- **Fichier & lignes :** `src/App.tsx:35-50,143-188`
- **Constat :** Aucun champ `schemaVersion` dans le JSON persisté, migration ad hoc unique (`parsed.activePresetId`), et aucune sauvegarde de secours en cas de JSON corrompu.
- **Standard professionnel :** Enveloppe `{ version: 1, data: ... }` avec pipeline de migrations pures et backup `corrupt.<timestamp>` avant reset.

### 2.5 [Modéré] Mutation de `ref.current` pendant le render (anti-pattern React 19)
- **Fichiers & lignes :** `src/App.tsx:324`, `src/components/BandSliders.tsx:37`
- **Constat :** Écrire dans `latestSyncRef.current` / `latestRef.current` directement pendant le corps du render viole la pureté du rendu concurrent React 19.
- **Standard professionnel :** Mettre à jour les refs dans `useLayoutEffect`/`useEffect` (ou `useEffectEvent`).

### 2.6 [Modéré] Règles métier et calculs dérivés dupliqués
- **Fichiers & lignes :** `src/App.tsx:283,685-692`, `src/components/SetupModal.tsx:133-139`, `src/audio/apoConfig.ts:54`, `src/audio/auditionEngine.ts:39`
- **Constat :** La définition de « APO sain » est réécrite différemment dans `App.tsx` et `SetupModal.tsx`, et `computeAutoPreampDb` est recalculé **3 fois** par mouvement de bande.
- **Standard professionnel :** Calculer `effectivePreampDb` et `apoHealth` une seule fois dans le store/sélecteur.

---

## 3. Gestion d'erreurs & Résilience

### 3.1 [Critique] Absence totale d'`ErrorBoundary` React (White Screen of Death)
- **Fichiers & lignes :** `src/main.tsx:1-11`, `src/App.tsx`
- **Constat :** Toute exception runtime détruit intégralement l'arbre React et fige l'application sur un écran blanc sans possibilité de récupération ni de réinitialisation du `localStorage`.
- **Standard professionnel :** `ErrorBoundary` racine avec UI de secours (copie du rapport, rechargement, reset des réglages) + boundaries granulaires.

### 3.2 [Critique] Deadlock permanent possible dans `refreshApoStatus` et absence de timeout IPC
- **Fichiers & lignes :** `src/bridge/tauriBridge.ts:14-37,80-100`, `src/App.tsx:331-379`
- **Constat :** Aucun appel `invokeTauri` n'a de timeout. Si une commande Rust reste suspendue, `refreshInFlightRef.current = true` (`App.tsx:339`) verrouille définitivement tous les futurs diagnostics et reconnexions jusqu'au redémarrage de l'application.
- **Standard professionnel :** Wrapper IPC avec timeout explicite (10–15 s sur les commandes non-interactives) et état `loading`/`timeout` exposé à l'UI.

### 3.3 [Majeur] Zéro validation runtime des payloads IPC Tauri
- **Fichier & lignes :** `src/bridge/tauriBridge.ts:14-17,30,43-45,81,86-88,108-117`
- **Constat :** `invokeTauri<ApoStatus>` fait un cast TypeScript aveugle sans validation runtime. Les chemins Windows par défaut sont dupliqués en dur, et `applyApoConfig` renvoie un faux `{ ok: true }` en mode preview.
- **Standard professionnel :** Valider les réponses à la frontière IPC (Zod/Valibot ou type guards stricts) et isoler un `MockBridge` dédié pour le mode preview.

### 3.4 [Majeur] Avalanche de `catch` silencieux et promesses non gérées
- **Fichiers & lignes :** `src/App.tsx:185,422,602,630`, `src/bridge/tauriBridge.ts:163`, `src/audio/auditionEngine.ts:96,151,160,252,321,329,338,346,354,366`
- **Constat :** `QuotaExceededError` sur `localStorage.setItem` est silencieusement ignorée (l'utilisateur perd ses presets sans le savoir) ; `void this.ctx.resume()` et `void this.ctx.close()` n'ont pas de `.catch()` (risque d'*Unhandled Promise Rejection*) ; 8 blocs `catch` vides dans `auditionEngine.ts`.
- **Standard professionnel :** Logger structuré, alerte utilisateur en cas d'échec de sauvegarde locale, et gestion systématique des rejets de promesses.

### 3.5 [Majeur] Validation insuffisante des imports APO et entrées utilisateur (risque de gel UI)
- **Fichiers & lignes :** `src/audio/apoConfig.ts:95-151`, `src/App.tsx:522-548,558-577,608-635`
- **Constat :** Aucune limite de taille ou de nombre de bandes dans `parseApoConfig` (coller 200+ bandes fige le DOM et le calcul biquad), lignes non supportées ignorées sans avertissement, ID généré par `Date.now()` au lieu de `crypto.randomUUID()`, aucune vérification de taille/MIME sur les fichiers audio chargés.
- **Standard professionnel :** Bornes strictes (ex. max 32 bandes, max 256 Ko), retour `warnings[]` dans `parseApoConfig`, `crypto.randomUUID()`.

---

## 4. Qualité TypeScript & Tooling

### 4.1 [Critique] Zéro linter, zéro formatter, zéro pre-commit hook
- **Fichiers & lignes :** `package.json:1-33`, `.github/workflows/ci.yml:1-35`
- **Constat :** Ni ESLint (`react-hooks`, `@typescript-eslint`, `jsx-a11y`), ni Prettier, ni Biome, ni Husky/`lint-staged`. La CI ne vérifie ni le lint, ni le formatage, ni la couverture, ni `npm audit`.
- **Standard professionnel :** ESLint 9 flat config + Prettier (ou Biome), `lint-staged` en pre-commit et étape `lint` bloquante en CI.

### 4.2 [Majeur] `@tauri-apps/api` mal classé en `devDependencies`
- **Fichiers & lignes :** `package.json:22`, `src/bridge/tauriBridge.ts:15`
- **Constat :** `@tauri-apps/api` est importé au runtime mais déclaré dans `devDependencies` au lieu de `dependencies`.
- **Standard professionnel :** Déplacer dans `dependencies` et déclarer `"engines": { "node": ">=22" }`.

### 4.3 [Modéré] Configuration TypeScript incomplète et scripts `typecheck` vs `build` désalignés
- **Fichiers & lignes :** `tsconfig.json:1-22`, `tsconfig.node.json:1-11`, `package.json:9,11`
- **Constat :** `tsconfig.node.json` n'active pas `"strict": true` ; `typecheck` lance `tsc --noEmit` tandis que `build` lance `tsc -b` ; flags stricts modernes absents (`noUncheckedIndexedAccess`, `noImplicitReturns`, `verbatimModuleSyntax`).
- **Standard professionnel :** Unifier `typecheck` sur `tsc -b --noEmit` et activer les flags stricts partout.

### 4.4 [Modéré] Configuration Vite minimale (`sourcemap: false`, pas d'alias, pas de config Vitest)
- **Fichier & lignes :** `vite.config.ts:16-19`
- **Constat :** `sourcemap: false` rend tout crash en production illisible ; pas d'alias `@/` ni de configuration de couverture Vitest.
- **Standard professionnel :** `sourcemap: 'hidden'`, alias `@/`, `vitest.config.ts` avec provider de couverture.

### 4.5 [Mineur] Assertions non-null et casts `as unknown as` évitables
- **Fichiers & lignes :** `src/main.tsx:6`, `src/audio/auditionEngine.ts:147-148`, `src/audio/__tests__/auditionEngine.test.ts:242,278,298,348`, `src/__tests__/persistence.test.ts:15,86-92`
- **Constat :** Utilisation de `!` et de doubles casts évitables par narrowing TypeScript propre.

---

## 5. Performance & Fuites mémoire

### 5.1 [Critique] Bug de re-render concret : `onClose` inline dans `App.tsx` efface l'état de `SetupModal`
- **Fichiers & lignes :** `src/App.tsx:1174`, `src/components/SetupModal.tsx:65-80`
- **Constat :** `App.tsx` passe `onClose={() => setSetupOpen(false)}` en arrow function inline. Dans `SetupModal`, un `useEffect(..., [isOpen, onClose])` réinitialise `actionMsg` et `importError` à `null` et annule `copiedTimerRef` à **chaque re-render du parent**. Résultat : dès qu'un toast, un refresh APO ou un clic « Test If EQ Works » re-render `App`, les messages d'erreur/succès dans `SetupModal` disparaissent instantanément !
- **Standard professionnel :** Stabiliser `onClose` via `useCallback` et ne réinitialiser l'état local qu'à l'ouverture (`!prevOpen && isOpen`).

### 5.2 [Majeur] Re-renders en cascade de toute l'application à 60+ FPS pendant le drag
- **Fichiers & lignes :** `src/App.tsx:196-1196`, `src/components/PresetLibrary.tsx:60-304`, `src/components/BandSliders.tsx:26-231`
- **Constat :** Zéro `React.memo`, zéro `useCallback` sur les handlers de `App.tsx`. Glisser une bande re-render le Header, les 10 faders, `SetupModal` et les **76 cartes × 10 barres** de `PresetLibrary` à chaque événement `pointermove` (avec `favorites.includes()` en $O(N \times M)$ au lieu d'un `Set`).
- **Standard professionnel :** Sélecteurs atomiques Zustand, `React.memo`, callbacks stables et `Set<string>` mémoïsé pour `favorites`.

### 5.3 [Majeur] Reflows forcés (`getBoundingClientRect`) et calculs DSP non throttlés dans `EqGraph`
- **Fichiers & lignes :** `src/components/EqGraph.tsx:58-81,149-201`, `src/audio/dsp.ts:177-219`
- **Constat :** `getBoundingClientRect()` est appelé sur chaque `pointermove` (reflow synchrone), aucun throttling `requestAnimationFrame` sur souris 1000 Hz, grille statique recalculée à chaque survol, et `logspaceFreqs` réalloué à chaque frame.
- **Standard professionnel :** Capturer le `DOMRect` au `pointerdown`, throttler le drag par `requestAnimationFrame`, mémoïser la grille statique et précalculer la table de fréquences.

### 5.4 [Majeur] Fuites de nœuds Web Audio et allocations répétées dans `AuditionEngine`
- **Fichier & lignes :** `src/audio/auditionEngine.ts:43-84,145-167,193-213`
- **Constat :**
  1. `startWarmChord` crée 7 `GainNode` intermédiaires jamais stockés ni déconnectés dans `stop()`.
  2. `startPinkNoise` recalcule 144 000 échantillons sur le main thread à chaque clic au lieu de mettre le buffer en cache.
  3. `stop()` en mode fichier ne libère pas `fileUrl` (un WAV/FLAC de 100 Mo reste en RAM jusqu'à `dispose()`).
- **Standard professionnel :** Suivre et déconnecter tous les nœuds auxiliaires, cacher le buffer de bruit rose par `sampleRate`, et libérer les ressources média sur `stop()`.

### 5.5 [Modéré] Double effet de bord en `StrictMode` et détournement du scroll dans `BandSliders`
- **Fichiers & lignes :** `src/main.tsx:7`, `src/App.tsx:381-393`, `src/components/BandSliders.tsx:39-55`
- **Constat :** En dev `StrictMode`, deux scans `getApoStatus()` + `installApoInclude()` partent en parallèle. Dans `BandSliders`, `handleWheel` appelle `e.preventDefault()` même quand la bande ou le Master EQ est désactivé, bloquant le scroll de la page.

---

## 6. Qualité et Couverture des Tests (`src/**/__tests__/*`)

### 6.1 [Critique] 47 tests unitaires purs frontend, mais 0 test UI, 0 test Bridge et 0 test E2E
- **Fichiers :** `src/__tests__/persistence.test.ts` (7), `dsp.test.ts` (17), `apoConfig.test.ts` (13), `auditionEngine.test.ts` (6), `presets.test.ts` (4) *(+ 10 tests Rust = 57 au total)*.
- **Constat :** `@testing-library/react`, `jsdom`/`happy-dom` et Playwright ne sont même pas installés. Aucun des 5 composants React, ni `tauriBridge.ts`, ni aucun parcours utilisateur complet n'est testé — laissant passer tous les bugs d'UI et de concurrence listés ci-dessus.
- **Standard professionnel :** Ajouter Testing Library + `happy-dom` pour les flux critiques (`App`, `SetupModal`, `EqGraph`, `PresetLibrary`), tester `tauriBridge.ts`, et ajouter des smoke tests E2E Playwright.

### 6.2 [Majeur] Tests trompeurs, dupliqués et couplés à l'implémentation
- **Fichiers & lignes :** `src/__tests__/persistence.test.ts:2,191-228`, `src/audio/__tests__/dsp.test.ts:158-228`, `src/audio/__tests__/auditionEngine.test.ts:5-138,189,323`
- **Constat :**
  - Le test `'persists full Slot A, Slot B...'` dans `persistence.test.ts` ne teste jamais l'écriture (il écrit manuellement dans le mock puis appelle `loadState()`).
  - `dsp.test.ts` duplique des tests déjà couverts dans `apoConfig.test.ts` et `presets.test.ts`.
  - `auditionEngine.test.ts` repose sur 135 lignes de mocks maison couplés à l'ordre interne d'allocation des `GainNode`, mais ne teste ni `startWarmChord()` ni la mise à jour en place des filtres.
  - Aucun rapport ni seuil de couverture (`@vitest/coverage-v8` absent).
- **Standard professionnel :** Dédupliquer, tester la vraie couche de persistance extraite, activer les seuils de couverture Vitest en CI.
