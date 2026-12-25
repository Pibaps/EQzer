# Audit Professionnel Complet — EQzer (`v1.4.0`)

Ce dossier recense de manière **exhaustive, factuelle et organisée** tout ce qui empêche aujourd'hui **EQzer** d'atteindre le niveau d'un logiciel audio Windows 11 professionnel (référentiel : *FabFilter Pro-Q, Sonarworks SoundID, SteelSeries Sonar, Peace GUI / Equalizer APO, Elgato Wave Link* et standards d'ingénierie desktop Tauri/Rust/React).

Chaque constat est appuyé par des **preuves directes tirées du code source** (fichiers et numéros de lignes exacts), classé par **sévérité**, et accompagné du **standard professionnel attendu**.

---

## Structure du dossier d'audit

| Fichier | Domaine couvert | Critères évalués |
| :--- | :--- | :--- |
| [01-design-ui-ux-accessibilite.md](./01-design-ui-ux-accessibilite.md) | **Design, UI/UX & Accessibilité** | Identité visuelle, Design System, intégration Windows 11, ergonomie audio, responsive/fenêtre, WCAG 2.1 AA, branding & copywriting |
| [02-fonctionnalites-audio-dsp.md](./02-fonctionnalites-audio-dsp.md) | **Fonctionnalités, Domaine Audio & DSP** | Exactitude mathématique DSP, fidélité Equalizer APO, moteur d'audition, crédibilité des 76 presets, écarts fonctionnels vs EQ pro |
| [03-architecture-frontend-qualite.md](./03-architecture-frontend-qualite.md) | **Fonctionnement Interne Frontend** | Modularité React/TS, gestion d'état & concurrence, persistance, résilience/erreurs, tooling/linting, performances & fuites mémoire, couverture de tests |
| [04-backend-rust-securite-devops.md](./04-backend-rust-securite-devops.md) | **Backend Rust, Système Windows, Sécurité & DevOps** | Architecture Rust, I/O atomique, cycle de vie Windows/Tray/UAC, sécurité & supply chain, build/packaging/signature, CI/CD & gouvernance |

---

## Grille de sévérité utilisée

- **Critique** : Défaut bloquant pour une diffusion professionnelle — faille de sécurité/supply chain, bug fonctionnel majeur, fausse promesse produit, corruption/clipping audio, crash potentiel ou non-conformité accessibilité majeure.
- **Majeur** : Manque ou défaut immédiatement perceptible par un utilisateur exigeant ou un ingénieur — architecture monolithique, perte de données/UX cassée, fonctionnalités cœur absentes, CI incomplète ou non-conformité Windows 11.
- **Modéré** : Dette technique, friction ergonomique, incohérence visuelle ou optimisation manquante qui dégrade le niveau de finition.
- **Mineur** : Détail de finition, nettoyage ou confort qui distingue un bon outil d'un produit irréprochable.

---

## Synthèse exécutive : pourquoi EQzer ne fait pas encore professionnel

EQzer repose sur une base prometteuse (concept « zero-hijack » sur Equalizer APO, esthétique hi-fi originale, 57 tests unitaires existants), mais **six faiblesses structurelles majeures** trahissent aujourd'hui un projet personnel plutôt qu'un logiciel commercial/pro :

1. **Sécurité et Supply Chain non maîtrisées** :
   - Le workflow de release télécharge `EqualizerAPO-x64-1.4.2.exe` depuis SourceForge **sans aucune vérification de hash SHA-256 ni signature** (`.github/workflows/build-windows.yml:24-38`).
   - La **Content Security Policy est désactivée** (`"csp": null` dans `src-tauri/tauri.conf.json:26`), tandis que le backend Rust écrit aveuglément toute chaîne reçue dans `eqzer.txt` (vecteur d'injection `VSTPlugin:` dans `Audiosrv`) et exécute des commandes `powershell.exe -ExecutionPolicy Bypass -WindowStyle Hidden` élevées en Administrateur avec interpolation de chaîne (`src-tauri/src/apo.rs:960-1054`).
   - Les installateurs `.exe`/`.msi` ne sont **pas signés** (SmartScreen bloquant) et aucun **auto-updater** n'est intégré.

2. **Crédibilité audio & DSP compromise** :
   - L'application se vend comme un *« parametric equalizer »*, mais **il est impossible de modifier la fréquence (`Fc`), le facteur `Q`, le type de filtre (`PK`/`LS`/`HS`), ou d'ajouter/supprimer une bande** dans l'interface : c'est un EQ graphique fixe 10 bandes.
   - **Double-égalisation** sur Windows : le moteur d'audition applique les filtres Web Audio *en plus* d'Equalizer APO actif sur la sortie Windows (`src/audio/auditionEngine.ts`).
   - **Divergence mathématique sur les filtres Shelving** : Web Audio `BiquadFilterNode` ignore `Q` sur `lowshelf`/`highshelf`, rendant l'audition incohérente avec le graphe et Equalizer APO.
   - **17 presets sur 76** ont un `preamp` hardcodé insuffisant (clipping), les fichiers `presets/*.txt` contredisent `src/data/presets.ts`, et le catalogue est biaisé autour d'un seul casque personnel (`Sony INZONE H9 II`) codé en dur partout dans l'UI.

3. **Manques fonctionnels rédhibitoires face aux standards Windows 11** :
   - Pas de profils **multi-périphériques simultanés**, pas d'**auto-switch par jeu/application**, pas d'**Undo/Redo**, pas de **RTA/VU-mètre/clipping**, pas d'**EQ L/R indépendant**, pas de **Solo de bande**, pas de **raccourcis globaux**, pas de **démarrage avec Windows**, et cliquer sur `X` tue l'app au lieu de la réduire dans le System Tray.

4. **Expérience Desktop Windows 11 et Accessibilité inachevées** :
   - **3 icônes différentes** (icône Windows bleu nuit pixelisée, favicon SVG onde verte, logo Lucide), polices chargées via **Google Fonts CDN** dans une app desktop offline, aucun mode sombre, aucun style Fluent/Mica.
   - Layout cassé à la taille minimale autorisée (`960×640`), contrastes WCAG AA non conformes sur une grande partie des textes et axes SVG, **zéro focus trap** dans les modales, violations ARIA (`<button>` imbriqués dans `role="button"`).

5. **Architecture monolithique, bugs de concurrence et performances** :
   - `src/App.tsx` (1 196 lignes), `src/components/SetupModal.tsx` (678 lignes) et `src-tauri/src/apo.rs` (1 224 lignes) concentrent toute la logique.
   - Écriture synchrone `JSON.stringify` + `localStorage.setItem` à **60–120 Hz** pendant un drag, re-render complet des 76 cartes à chaque pixel, **race condition** et double écriture sur `eqzer.txt`, absence d'`ErrorBoundary` React, et bug concret où `onClose` inline efface les messages d'action/erreur de `SetupModal`.

6. **Qualité logicielle, CI/CD et Gouvernance lacunaires** :
   - Zéro linter (`ESLint`/`Clippy`), zéro formatter (`Prettier`/`rustfmt`), zéro test UI React, zéro test du bridge Tauri, et **zéro compilation/test Rust sur `windows-latest` en CI** (tout le code Windows de `apo.rs` n'est jamais vérifié sur PR).
   - Absence de fichier `LICENSE` (malgré la mention MIT dans le README), `CHANGELOG.md`, `SECURITY.md`, et `README.md` obsolète (annonce 32 presets au lieu de 76 et se contredit sur l'installation).

---

## Récapitulatif quantitatif des constats

| Domaine | Critiques | Majeurs | Modérés | Mineurs | Total |
| :--- | :---: | :---: | :---: | :---: | :---: |
| 01. Design, UI/UX & Accessibilité | 7 | 11 | 7 | 2 | **27** |
| 02. Fonctionnalités, Audio & DSP | 9 | 12 | 5 | 1 | **27** |
| 03. Architecture Frontend & Qualité | 8 | 10 | 7 | 1 | **26** |
| 04. Backend Rust, Sécurité & DevOps | 4 | 16 | 9 | 4 | **33** |
| **Total brut (avant déduplication transversale)** | **28** | **49** | **28** | **8** | **113** |

*(Note : certains constats transversaux — comme le chargement Google Fonts CDN, la promesse « Parametric EQ » ou le biais `Sony INZONE H9 II` — sont analysés sous l'angle spécifique de chaque discipline concernée.)*

---

## Feuille de route de professionnalisation recommandée

### Phase P0 — Sécurité, Stabilité & Crédibilité immédiate
1. **Durcir la Supply Chain & la Sécurité** : vérifier le SHA-256 de `EqualizerAPO-Setup.exe` en CI, activer une CSP stricte, embarquer les polices localement (`@fontsource`), valider/générer `eqzer.txt` côté Rust par allowlist, supprimer l'interpolation PowerShell élevée au profit d'APIs Win32 natives (`SetNamedSecurityInfoW`, SCM) et restreindre les ACLs au SID utilisateur courant.
2. **Corriger les bugs critiques audio & runtime** : supprimer la double-égalisation de `AuditionEngine` quand APO est actif, aligner les filtres shelving Web Audio (`IIRFilterNode`/`AudioWorklet`), corriger les 17 preamps hardcodés qui clippent, supprimer/aligner les fichiers `presets/*.txt` orphelins, ajouter un `ErrorBoundary` React, corriger le bug `onClose` de `SetupModal`, sérialiser les écritures APO (« latest-wins ») et debouncer `localStorage`.
3. **Corriger les bloquants UX/Accessibilité** : contrastes WCAG AA, focus trap des modales, layout fonctionnel à `960×640`, retirer le centrage codé en dur sur le `Sony INZONE H9 II`, unifier le logo/icône `.ico` multi-tailles.

### Phase P1 — Mise à niveau Produit « Pro EQ » & Intégration Windows 11
1. **Tenir la promesse paramétrique** : édition de `Fc` (drag X), `Q` (molette), type de filtre (`PK`/`LSC`/`HSC`/`HPQ`/`LPQ`/`NO`/`BP`), ajout/suppression/solo de bandes, sample rate dynamique, marge Auto-Preamp adaptée au `CAudioLimiter` Windows 11.
2. **Compléter l'expérience Windows 11 native** : `tauri-plugin-single-instance`, réduction dans le tray à la fermeture + menu tray riche, `tauri-plugin-autostart`, Dark/Light mode natif, barre de titre intégrée, signature de code Authenticode et `tauri-plugin-updater`.
3. **Ajouter les fonctionnalités cœur attendues** : Undo/Redo (`Ctrl+Z`/`Ctrl+Y`), slots A/B complets (preamp isolé + loudness match), profils multi-périphériques simultanés, auto-switch par jeu/application, import AutoEQ/REW/Peace complet.

### Phase P2 — Refactoring Architecture, CI/CD & Gouvernance
1. **Découper les monolithes** : éclater `App.tsx`, `SetupModal.tsx` et `src-tauri/src/apo.rs` en modules/stores/hooks clairs, typer les erreurs Rust (`thiserror`), ajouter `tauri-plugin-log` avec export de logs de diagnostic.
2. **Industrialiser la qualité** : ESLint 9 + Prettier/Biome, `cargo clippy` + `cargo fmt`, job `windows-latest` en CI, tests composants React (Testing Library), tests `tauriBridge.ts`, seuils de couverture et smoke tests E2E.
3. **Assainir la gouvernance** : ajouter `LICENSE` (MIT), `CHANGELOG.md`, `SECURITY.md`, `CONTRIBUTING.md`, `dependabot.yml`, synchroniser `README.md` avec captures d'écran et corriger le workflow de release (`releaseDraft: true`, tests préalables, `SHA256SUMS.txt`).
