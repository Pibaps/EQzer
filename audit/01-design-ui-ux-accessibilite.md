# 01 — Audit Design, UI/UX, Intégration Windows 11 & Accessibilité (WCAG)

Cet axe évalue EQzer selon les standards des logiciels audio professionnels (*FabFilter Pro-Q, Sonarworks SoundID, SteelSeries Sonar, Peace GUI, Elgato Wave Link*), les directives desktop Windows 11 (*Fluent Design*) et la norme **WCAG 2.1 niveau AA**.

---

## 1. Design visuel & Design System

### 1.1 [Critique] Identité visuelle fracturée : 3 icônes différentes et icône desktop pixelisée
- **Fichiers & lignes :** `src-tauri/icons/128x128@2x.png`, `index.html:6-10`, `src/App.tsx:701-709`, `src-tauri/tauri.conf.json:33-38`
- **Constat :** L'application affiche trois identités visuelles incompatibles selon l'endroit où l'utilisateur regarde :
  1. Dans la barre des tâches et le System Tray Windows 11 : un squircle bleu nuit dégradé avec 3 barres cyan/violet aux **bords crénelés (aliasing visible)** — reliquat évident d'une ancienne maquette dark-mode générique.
  2. Dans le favicon (`index.html:9`) : un carré vert sapin `#1f5c47` avec une onde sinusoïdale `#6be5a6`.
  3. Dans le header de l'application (`src/App.tsx:708`) : l'icône générique `<SlidersHorizontal />` de Lucide.
- **Standard professionnel :** Un seul logotype vectoriel cohérent décliné en SVG propre (header), `.ico` multi-résolution antialiasé (`16/24/32/48/64/128/256px`) et icône monochrome adaptative pour le System Tray (clair/sombre).

### 1.2 [Critique] Dépendance à Google Fonts CDN dans une application desktop offline
- **Fichiers & lignes :** `index.html:12-17`, `src/index.css:25,33,62`
- **Constat :** `IBM Plex Sans` et `IBM Plex Mono` sont chargées via `<link href="https://fonts.googleapis.com/css2?...">`. Dans une app desktop Tauri censée démarrer instantanément et fonctionner hors ligne, cela provoque un FOUT (*Flash of Unstyled Text*) au lancement, un appel réseau non sollicité (tracking IP) et une dégradation typographique vers Segoe UI / Consolas sans connexion Internet.
- **Standard professionnel :** Embarquer les polices localement (`@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono` ou fichiers `.woff2` bundlés), ou utiliser nativement `Segoe UI Variable` sous Windows 11.

### 1.3 [Majeur] Zéro intégration Windows 11 native : « page web dans une fenêtre Win32 »
- **Fichiers & lignes :** `src-tauri/tauri.conf.json:13-24`, `src/index.css:4-26`, `index.html:19`, `src/App.tsx:695-698`
- **Constat :**
  1. Aucune barre de titre intégrée (`decorations`/`titleBarStyle`), aucun effet Mica/Acrylic, aucune adaptation au thème Windows : une barre de titre Win32 blanche ou noire brutale surmonte un fond beige `#eae6dc`, suivi d'un second « faux header » arrondi (`rounded-xl`).
  2. `color-scheme: light;` est forcé (`src/index.css:5`) : **aucun mode sombre**, alors que l'immense majorité des utilisateurs audio/gaming Windows 11 travaillent en Dark Mode.
  3. Le texte de l'interface reste sélectionnable partout (`body` a `selection:bg-[#1f5c47]/20`, seul le `<svg>` porte `select-none`) : un clic-glissé maladroit surligne les labels comme sur un article web.
  4. Le menu contextuel par défaut de WebView2 (*Inspect, Reload, Print, View Source*) n'est pas désactivé en production.
- **Standard professionnel :** Barre de titre intégrée Fluent/Mica (`data-tauri-drag-region`), support Light + Dark Mode aligné sur `prefers-color-scheme`, `user-select: none` sur tout le chrome UI (hors champs texte et `<pre>`), et désactivation du menu contextuel navigateur en release.

### 1.4 [Majeur] Design System non systématisé : tokens CSS ignorés au profit de hexadécimaux magiques
- **Fichiers & lignes :** `src/index.css:6-18` vs `src/App.tsx`, `src/components/EqGraph.tsx`, `src/components/BandSliders.tsx`, `src/components/PresetLibrary.tsx`, `src/components/SetupModal.tsx`
- **Constat :** 12 variables CSS sont définies dans `:root` (`--bg-chassis`, `--accent-spruce`, `--accent-vermilion`, `--accent-ochre`…), mais les composants React les ignorent et codent en dur plus de 35 hexadécimaux divergents :
  - 6 nuances d'ocre/ambre pour les mêmes états : `#d49a3a`, `#e2a93b`, `#b86e28`, `#b87e1e`, `#7c4916`, `#693e14`.
  - 6 nuances de rouge erreur : `#c94624`, `#9c3216`, `#ad3a1c`, `#8f2d14`, `#7a2611`, `#a8381b`.
  - Rayons de bordure incohérents entre panneaux frères (`rounded-xl`, `rounded-lg`, `rounded-md`, `rounded-sm`, `rounded-[2px]`).
- **Standard professionnel :** Déclarer un `@theme` Tailwind v4 unique avec des tokens sémantiques (`--surface-*`, `--status-*`, `--radius-*`) et proscrire les couleurs arbitraires dans les composants.

### 1.5 [Modéré] Typographie microscopique et hiérarchie écrasée
- **Fichiers & lignes :** `src/index.css:61-68`, `src/components/BandSliders.tsx:192`, `src/components/PresetLibrary.tsx:232`, `src/components/EqGraph.tsx:169,195`, `src/components/SetupModal.tsx:461,470,505`
- **Constat :** Abus de tailles `text-[9px]` et `text-[10px]` en `uppercase` avec fort crénage (`letter-spacing: 0.11em`), rendant les badges (`PK/LS/HS`, `H9 II`) et labels pénibles à lire sur écrans Windows 11 HiDPI.
- **Standard professionnel :** Échelle typographique Fluent stricte (11px minimum pour micro-labels, 12px pour contrôles/tables, 13–14px pour le corps, 16–20px pour titres).

---

## 2. Ergonomie & UX Audio

### 2.1 [Critique] Promesse mensongère : « Parametric Equalizer » sans contrôle de `Fc`, de `Q` ni du type de filtre
- **Fichiers & lignes :** `src/App.tsx:720`, `src/components/EqGraph.tsx:71-81,255`, `src/components/BandSliders.tsx:16-197`
- **Constat :** Le sous-titre promet `Zero-hijack parametric equalizer` et le graphe affiche `Q 1.41`, mais l'utilisateur ne peut **ajuster que le gain verticalement** (`handlePointerMove` ignore `e.clientX`, curseur `ns-resize`, molette sur les nœuds inactive, badge `PK/LS/HS` statique, aucune édition numérique, aucun ajout/suppression de bande).
- **Standard professionnel :** Glisser un nœud en X (fréquence) et Y (gain), ajuster `Q` à la molette, double-cliquer sur le graphe pour créer une bande, et proposer un inspecteur de bande sélectionnée pour éditer précisément `Freq`, `Gain`, `Q` et `Type` — ou renommer honnêtement l'outil en « 10-Band Graphic Equalizer ».

### 2.2 [Majeur] Courbe EQ (`EqGraph.tsx`) rudimentaire et bug de double-clic
- **Fichiers & lignes :** `src/components/EqGraph.tsx:18,25,50-81,139-329`
- **Constat :**
  1. Aucune courbe individuelle de bande affichée au survol/drag (impossible de visualiser l'effet du `Q` ou d'un shelf).
  2. `preampDb` n'est pas matérialisé sur le graphe : si l'Auto-Preamp applique `-6 dB`, la courbe continue de dépasser visuellement `0 dB`, induisant l'utilisateur en erreur.
  3. Plage verticale figée à `±15 dB` alors que les graduations s'arrêtent à `±12 dB` (`GRID_DBS`), créant une zone morte sans repère.
  4. Pas de résolution cohérente entre contrôles (`0.5 dB` sur `EqGraph` et Preamp, `0.1 dB` sur `BandSliders`).
  5. **Bug UX** (`EqGraph.tsx:262-283`) : la détection manuelle de double-tap (`lastTapRef`) coexiste avec `onDoubleClick`, déclenchant deux fois `onChangeBandGain(band.id, 0)` et un `setDraggingId` parasite sur un double-clic souris.
- **Standard professionnel :** Courbe individuelle translucide pour la bande active, visualisation du headroom/preamp, zoom d'échelle (`±6 / ±12 / ±18 dB`), précision unifiée et gestionnaire d'événements unique.

### 2.3 [Majeur] Absence d'Undo/Redo, de raccourcis clavier, de confirmation de suppression et de « Dirty State »
- **Fichiers & lignes :** `src/App.tsx:214-235,486-514,909-913`, `src/components/PresetLibrary.tsx:260-265`
- **Constat :**
  1. Cliquer par erreur sur `Flat` ou sur un autre preset détruit irréversiblement la courbe en cours (aucun `Ctrl+Z`).
  2. La moindre modification (`+0.1 dB`) remplace brutalement `activePresetId` par `'custom-live'` (`Custom Tuning`), faisant disparaître le nom du preset de base et sa sélection dans la liste.
  3. Cliquer sur l'icône poubelle supprime immédiatement un preset custom sans confirmation ni toast « Undo ».
  4. Aucun raccourci clavier métier (`Space`, `A`/`B`, `Ctrl+Z`, `Ctrl+S`).
- **Standard professionnel :** Pile Undo/Redo, état `Preset Name (Modified)` avec bouton *Revert* / *Update*, confirmation ou Undo à la suppression, et raccourcis clavier standards.

### 2.4 [Majeur] Faders verticaux (`BandSliders.tsx`) imprécis et sans saisie numérique
- **Fichiers & lignes :** `src/components/BandSliders.tsx:65-197`, `src/index.css:140-163`
- **Constat :**
  1. Le `<input type="range">` invisible superposé (`opacity-0`, thumb de `2px`) provoque des sauts directs au clic et **ne supporte pas `Shift+drag`** (contrairement à `EqGraph`), créant une incohérence d'ergonomie.
  2. Impossible de cliquer sur la valeur numérique (`+2.5`) pour saisir une valeur exacte au clavier.
  3. Une bande désactivée (`!band.enabled`) reste manipulable sans réactivation automatique ni verrouillage clair.
- **Standard professionnel :** Faders à capture de pointeur avec mode fin `Shift+drag`, édition numérique inline au clic/double-clic, et comportement cohérent sur les bandes bypassées.

### 2.5 [Majeur] `SetupModal.tsx` : un « cockpit d'ingénieur système » écrasant et faux état initial
- **Fichiers & lignes :** `src/components/SetupModal.tsx:148-676`
- **Constat :** Une seule modale de 530 lignes de JSX empile 7 fonctions hétérogènes (erreurs, installation, 5 outils de dépannage Windows, table d'endpoints, checklist statique, preview brute `eqzer.txt`, et importateur AutoEQ qui n'a rien à faire dans les diagnostics). Le bouton `Fix Permissions` apparaît en double si `syncError` est actif (lignes 223 et 382). Pire : quand `apoStatus === null` pendant le scan initial, la ternaire ligne 274–282 affiche mensongèrement **`Equalizer APO Not Installed Yet`** avec le bouton d'installation !
- **Standard professionnel :** Déplacer l'Import/Export dans `PresetLibrary`, structurer `SetupModal` en onglets ou assistant pas-à-pas, et gérer explicitement l'état de chargement (`apoStatus === null`).

### 2.6 [Modéré] Mode « Audible EQ Test » caché derrière la modale et bloquant l'édition
- **Fichiers & lignes :** `src/App.tsx:486-506,851-896`, `src/components/SetupModal.tsx:401-413`
- **Constat :** Le test est déclenché depuis `SetupModal` dont le backdrop opaque masque entièrement la courbe et la bannière rouge derrière. Une fois la modale fermée, le premier geste de l'utilisateur sur un fader est **avalé** par `handleChangeGain` (`return;` ligne 490) au lieu d'être appliqué.
- **Standard professionnel :** Un bouton momentané (« Hold to test ») ou toggle visible directement dans la vue principale, sans avaler l'interaction suivante.

### 2.7 [Modéré] Toast inline provoquant des sauts de mise en page (Layout Shift)
- **Fichiers & lignes :** `src/App.tsx:903-937`
- **Constat :** `syncToast` est inséré dans le flux flex du bandeau « Active Preset Strip ». Son apparition/disparition au bout de 2,4s comprime le titre ou le fait passer à la ligne, faisant **sauter verticalement tout le graphe et les sliders** ; de plus il est masqué sous `SetupModal`.
- **Standard professionnel :** Toast flottant en position fixe (`fixed bottom-4 right-4 z-50`), totalement hors flux.

### 2.8 [Modéré] `PresetLibrary.tsx` : contradiction visuelle de la recherche, sparklines peu lisibles et état vide générique
- **Fichiers & lignes :** `src/components/PresetLibrary.tsx:69-105,160-197,276-296`
- **Constat :**
  1. Lors d'une recherche texte, la recherche devient globale mais l'onglet de catégorie actif reste visuellement surligné en vert plein (contradiction visuelle).
  2. Les mini-sparklines partent du bas (`items-end`) : une courbe plate `0 dB` apparaît comme un bloc plein à 50% de hauteur au lieu d'une ligne neutre centrée, rendant les profils difficiles à distinguer.
  3. L'onglet `Custom` ou `Favorites` vide affiche `No presets match your filter.` même sans filtre actif, sans bouton d'action.
- **Standard professionnel :** Sparklines SVG bipolaires centrées sur `0 dB`, désactivation visuelle des onglets pendant une recherche globale, et états vides contextuels avec CTA.

### 2.9 [Mineur] Contrôles `SIGNAL GEN` confus
- **Fichiers & lignes :** `src/App.tsx:993-1075`
- **Constat :** Le bouton `Audio File` garde l'icône `Upload` en lecture, n'affiche pas le nom du fichier chargé, et recliquer dessus rouvre le sélecteur au lieu de stopper la lecture. `Pink Noise` utilise une icône de note de musique `<Music />` inadaptée.
- **Standard professionnel :** Transport unifié (Play/Stop, nom du fichier, icône d'onde/bruit appropriée).

---

## 3. Responsive, mise en page & comportements fenêtre

### 3.1 [Critique] Layout cassé et débordement vertical à la taille minimale de fenêtre (`960×640`)
- **Fichiers & lignes :** `src-tauri/tauri.conf.json:17-20`, `src/App.tsx:696,899-901,1080`
- **Constat :** `tauri.conf.json` autorise `minWidth: 960, minHeight: 640`, mais le breakpoint desktop `lg:` est à `1024px` :
  - Entre **960px et 1023px**, la grille passe en 1 colonne et renvoie toute la `PresetLibrary` en bas (`h-[520px]`), transformant l'app desktop en page mobile scrollable.
  - À **1024×640**, `lg:h-screen lg:overflow-hidden` s'active, mais l'empilement Header (qui wrappe sur 2 lignes) + Active Strip + `EqGraph` + `BandSliders` + Bottom Bar dépasse ~730px et **coupe la barre Preamp/Signal Gen hors écran** avec un scroll interne disgracieux.
- **Standard professionnel :** Aligner la mise en page desktop sur `minWidth: 960` avec flex/grid élastique (`min-h-0 flex-1`) pour que toute la vue principale tienne sans scroll à `960×640`.

### 3.2 [Majeur] `EqGraph.tsx` à `viewBox` rigide : textes flous/minuscules et mauvaise gestion de l'espace
- **Fichiers & lignes :** `src/components/EqGraph.tsx:40-41,141-142`
- **Constat :** `viewBox="0 0 920 230"` avec `h-auto w-full` réduit proportionnellement les polices SVG (jusqu'à ~6–7px réels) quand la fenêtre rétrécit et gaspille la hauteur sur écrans larges.
- **Standard professionnel :** Mesurer dynamiquement le conteneur via `ResizeObserver` (et `devicePixelRatio` si Canvas) afin de conserver des polices nettes à taille constante et des traits d'exactement 1px physique.

### 3.3 [Modéré] Contrainte web `max-w-[1440px] mx-auto` sur une app desktop Windows
- **Fichiers & lignes :** `src/App.tsx:696`
- **Constat :** En plein écran sur un moniteur 1440p, 4K ou Ultrawide, l'application laisse deux grandes marges vides comme un site vitrine au lieu d'offrir un graphe EQ plus précis.
- **Standard professionnel :** Exploiter 100% de la largeur de fenêtre (avec largeur max raisonnable uniquement pour la sidebar).

### 3.4 [Modéré] Surcharge cognitive du Header et dégradation au-delà de 10 bandes
- **Fichiers & lignes :** `src/App.tsx:698-848`, `src/components/BandSliders.tsx:207-215`
- **Constat :** Le Header entasse 7 groupes d'actions hétérogènes qui wrappent asymétriquement sous 1180px. Dans `BandSliders`, dès qu'un profil importé n'a pas exactement 10 bandes, la grille bascule en scroll horizontal sans indicateur, rompant l'alignement visuel avec le graphe.
- **Standard professionnel :** Séparer la barre d'application globale de la barre d'outils du graphe, et remplacer la rangée de faders fixe par un inspecteur de bande pour les profils N-bandes.

---

## 4. Accessibilité (WCAG 2.1 AA)

### 4.1 [Critique] Multiples échecs de contraste WCAG AA (< 4.5:1) sur le texte critique
- **Fichiers & lignes :** `src/index.css:12,67`, `src/components/EqGraph.tsx:168,194`, `src/components/BandSliders.tsx:83`, `src/components/PresetLibrary.tsx:137,195`
- **Constat :**
  - `#727a74` sur `#e1dcd0` (`.panel-well`) : **3.26:1** ❌
  - `#727a74` sur `#eae6dc` (`.bg-chassis`) : **3.57:1** ❌
  - `#727a74` sur `#f4f1ea` (`.panel-plate`, `.engraved-label`) : **3.93:1** ❌
  - `#596b60` sur `#141916` (graduations Hz/dB en 10px dans `EqGraph`) : **3.14:1** ❌
  - `#c94624` sur `#141916` (`0 dB` dans `EqGraph`) : **3.73:1** ❌
  - `#b86e28` sur `#f4f1ea` / `#e8e3d7` (valeurs dB négatives dans `BandSliders`) : **3.53:1** / **3.09:1** ❌
- **Standard professionnel :** Garantir ≥ 4.5:1 sur tous les textes normaux (ex. `--ink-muted: #555d57`, graduations écran `#8ea396`, ligne `0 dB` `#ff6b4a`, valeurs cut `#9a5210`).

### 4.2 [Critique] Modales sans Focus Trap ni restauration du focus
- **Fichiers & lignes :** `src/components/SetupModal.tsx:65-80,148-153`, `src/App.tsx:396-403,1102-1108`
- **Constat :** Malgré `role="dialog"` et `aria-modal="true"`, `Tab` sort librement de la modale vers l'arrière-plan, le focus n'est pas placé dans `SetupModal` à l'ouverture, et n'est jamais restauré sur le bouton déclencheur à la fermeture.
- **Standard professionnel :** Utiliser `<dialog>.showModal()` ou un primitive éprouvé (Radix UI Dialog / Ark UI) gérant focus trap, `inert` et restauration du focus.

### 4.3 [Majeur] Indicateurs de focus supprimés (`outline-none`) sans `focus-visible`
- **Fichiers & lignes :** `src/App.tsx:751,764-846,1132,1148`, `src/components/SetupModal.tsx:178-413,643`, `src/index.css:90-137`
- **Constat :** Le `<select>` de périphérique (`App.tsx:751`), la majorité des boutons du header et de `SetupModal`, ainsi que les sliders `.eq-range` n'ont aucun indicateur de focus clavier visible.
- **Standard professionnel :** Règle globale `:focus-visible { outline: 2px solid var(--accent-spruce); outline-offset: 2px; }` dans `src/index.css`.

### 4.4 [Majeur] Nœuds de `EqGraph.tsx` inaccessibles au clavier et aux lecteurs d'écran
- **Fichiers & lignes :** `src/components/EqGraph.tsx:139-147,253-326`
- **Constat :** Le `<svg>` n'a ni `role` ni `aria-label`, et les poignées `<g>` n'ont ni `tabIndex`, ni `role="slider"`, ni navigation clavier (`ArrowUp`/`ArrowDown`).
- **Standard professionnel :** Rendre les nœuds pilotables au clavier avec attributs ARIA complets, ou marquer le graphe `aria-hidden="true"` si le contrôle clavier est officiellement délégué à `BandSliders`.

### 4.5 [Majeur] Violation HTML/ARIA : `<button>` imbriqués dans `<div role="button">`
- **Fichiers & lignes :** `src/components/PresetLibrary.tsx:206-272`
- **Constat :** Chaque carte de preset est un `<div role="button" tabIndex={0}>` contenant des `<button>` enfants (Favori, Supprimer). Les lecteurs d'écran (NVDA, Narrator) masquent ou fusionnent ces boutons, et leurs `aria-label` ne mentionnent même pas le nom du preset.
- **Standard professionnel :** Utiliser un conteneur neutre avec des `<button>` frères et des labels contextualisés (`aria-label={`Favorite ${preset.name}`}`).

### 4.6 [Modéré] Attributs ARIA manquants et absence de `prefers-reduced-motion`
- **Fichiers & lignes :** `src/components/BandSliders.tsx:159-169`, `src/App.tsx:852,975-985,1052-1065`, `src/index.css`
- **Constat :** Sliders sans `aria-valuetext` (valeurs lues sans unités `dB`/`%`), bannières d'erreurs critiques sans `role="alert"`, saut de hiérarchie `<h1>` → `<h3>` dans les modales, et aucune media query `@media (prefers-reduced-motion: reduce)`.
- **Standard professionnel :** Renseigner `aria-valuetext`, `role="alert"`, respecter la hiérarchie `h1/h2/h3` et couper les animations sous `prefers-reduced-motion`.

---

## 5. Rédaction, Copywriting, Langue & Branding

### 5.1 [Critique] Produit « générique » parasité par le casque personnel du créateur (`Sony INZONE H9 II`)
- **Fichiers & lignes :** `src/App.tsx:210,914-918,1131`, `src/components/PresetLibrary.tsx:28,70,114,136,178,202,231-235`, `src/types/eq.ts:13,113-117`
- **Constat :** L'onglet par défaut est `inzone-h9-ii` (avec couleur accent dédiée), le compteur affiche `X profiles · Y H9 II`, les placeholders mentionnent `H9 II`, les favoris par défaut sont 3 profils `h9ii-*`. Pour les 99,9% d'utilisateurs qui n'ont pas ce casque, l'app ressemble immédiatement à un bricolage personnel.
- **Standard professionnel :** Ouvrir sur `All` ou `Featured`, traiter les casques de manière agnostique (catalogue AutoEQ), et ne mettre en avant un modèle que s'il correspond au périphérique Windows détecté.

### 5.2 [Majeur] Jargon système Windows / Equalizer APO exposé brutalement à l'utilisateur
- **Fichiers & lignes :** `src/App.tsx:716,720,825`, `src/components/SetupModal.tsx:171-574`
- **Constat :** Termes opaques exposés en premier plan : `TYPE 10-B · WIN11`, `Direct APO bus`, `Unhook Safely`, `fix Equalizer APO folder ACLs`, `AudioEndpointBuilder + Audiosrv`, `LFX/GFX`, `SFX/EFX`.
- **Standard professionnel :** Langage clair et orienté résultat en surface (*Audio Engine: Connected*, *Repair permissions*, *Restart Windows Audio*), et détails techniques relégués dans un accordéon *Technical Details*.

### 5.3 [Mineur] Incohérences de nommage et absence d'i18n
- **Fichiers & lignes :** `index.html:11`, `src-tauri/tauri.conf.json:16`, `src-tauri/src/main.rs:105`, `src/App.tsx:720,970,974,994`, `src/components/SetupModal.tsx:223,382`
- **Constat :** 3 titres différents pour l'application (`Windows 11 Acoustic Equalizer` vs `Windows 11 Equalizer` vs `Zero-hijack parametric equalizer`), `Auto-Headroom` vs `Auto Preamp`, `Fix Permissions (Admin)` vs `Fix Permissions`, et 100% d'anglais codé en dur sans architecture i18n (alors que le README et les notes de release sont en français).
- **Standard professionnel :** Glossaire produit unifié, titre sobre (`EQzer`), et externalisation des chaînes si le bilinguisme FR/EN est visé.
