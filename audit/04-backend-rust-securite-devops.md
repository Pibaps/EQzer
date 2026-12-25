# 04 — Audit Backend Rust/Tauri, Système Windows, Sécurité, CI/CD & Gouvernance

Cet axe évalue la robustesse du backend Rust (`src-tauri/`), l'intégration système Windows 11, la posture de sécurité et de supply chain, le packaging/distribution, le pipeline CI/CD et la gouvernance du dépôt.

---

## 1. Architecture & Qualité Rust

### 1.1 [Critique] Appels PowerShell imbriqués avec `-ExecutionPolicy Bypass -WindowStyle Hidden` au lieu d'APIs Win32 natives
- **Fichier & lignes :** `src-tauri/src/apo.rs:946-1054`
- **Constat :** `fix_permissions` et `restart_audio_service` lancent `powershell.exe -NoProfile -ExecutionPolicy Bypass` qui lance lui-même `Start-Process ... -Verb RunAs -WindowStyle Hidden` (un **double spawn de PowerShell** pour le redémarrage audio). C'est lent (~1–2 s), cassé en environnement restreint (GPO / Constrained Language Mode), et constitue un **marqueur comportemental classique de malware** déclenchant Windows Defender et les EDR.
- **Standard professionnel :** Utiliser un helper élevé (ou l'exécutable lui-même avec flag `--elevated-helper`) invoqué via `ShellExecuteExW` (`runas`, crate `windows`) appelant les APIs Win32 natives : `SetNamedSecurityInfoW` / `SetEntriesInAclW` pour les ACLs, et `OpenSCManagerW` / `ControlService` / `StartServiceW` (avec polling d'état) pour les services audio.

### 1.2 [Majeur] Monolithe `apo.rs` de 1 224 lignes mélangeant toutes les couches
- **Fichier & lignes :** `src-tauri/src/apo.rs:1-1224`
- **Constat :** Un unique fichier concentre DTOs IPC, décodage multi-encodage, registre Windows, énumération MMDevices/FxProperties, écriture fichier, réécriture `config.txt`, lancement d'installeur, commandes PowerShell élevées et tests unitaires.
- **Standard professionnel :** Découper en modules dédiés (`error.rs`, `models.rs`, `config/parser.rs`, `config/writer.rs`, `windows/registry.rs`, `windows/audio_devices.rs`, `windows/elevation.rs`, `tray.rs`, `commands.rs`).

### 1.3 [Majeur] Erreurs non typées et double canal incohérent (`Result<ActionResult, String>`)
- **Fichiers & lignes :** `src-tauri/src/main.rs:12-86`, `src-tauri/src/apo.rs:49-53,638-691,721-1080`
- **Constat :** `Err(String)` ne couvre que les erreurs `JoinHandle` de `spawn_blocking`, tandis que toutes les erreurs métier retournent `Ok(ActionResult { ok: false, message })`. Impossible pour le frontend de distinguer proprement un refus UAC, un manque de droits ou un fichier verrouillé sans parser des chaînes anglaises.
- **Standard professionnel :** Enum d'erreur typé avec `thiserror` + `serde::Serialize` (`#[serde(tag = "code", content = "details")]`) retourné directement en `Result<T, AppError>`.

### 1.4 [Majeur] Absence totale de logging structuré et de journaux persistés
- **Fichiers & lignes :** `src-tauri/Cargo.toml:11-18`, `src-tauri/src/main.rs:1-145`, `src-tauri/src/apo.rs:293,359,376,379,431,648,656,809`
- **Constat :** En release Windows (`windows_subsystem = "windows"`), aucune console n'existe et aucune dépendance de logging n'est installée. Toutes les erreurs ignorées (`let _ = ...`, `.flatten()`, `Err(_) => continue`) disparaissent silencieusement, rendant tout diagnostic support impossible.
- **Standard professionnel :** Intégrer `tauri-plugin-log` ou `tracing` + `tracing-appender` (rotation journalière dans `%LOCALAPPDATA%\EQzer\logs` + bouton d'export des logs).

### 1.5 [Majeur] Écriture « atomique » défaillante (fallback destructif, nom fixe, pas de `sync_all`)
- **Fichier & lignes :** `src-tauri/src/apo.rs:15,638-665`
- **Constat :**
  1. Nom temporaire fixe `eqzer.txt.tmp` (collision inter-processus possible).
  2. Si `fs::rename` échoue (fréquent sous Windows quand `Audiosrv` lit `eqzer.txt`), le code fait un **fallback vers `fs::write(target, content)`** (ligne 649), qui tronque le fichier en place — contredisant la promesse d'atomicité.
  3. Aucun `File::sync_all()` avant renommage.
  4. `WRITE_LOCK` ne protège qu'un seul processus.
- **Standard professionnel :** `tempfile::NamedTempFile::new_in(dir)` + `sync_all()` + `persist()` avec retry exponentiel sur `ERROR_SHARING_VIOLATION` / `ERROR_ACCESS_DENIED`, sans fallback par troncature.

### 1.6 [Majeur] Code Windows (`#[cfg(target_os = "windows")]`) jamais compilé ni testé en CI
- **Fichiers & lignes :** `src-tauri/src/apo.rs:1082-1224`, `.github/workflows/ci.yml:24-35`
- **Constat :** `ci.yml` n'exécute `cargo test` que sur `ubuntu-latest`. Les ~350 lignes critiques conditionnées à Windows (registre, MMDevices, ACLs, services, installeur) ne sont jamais vérifiées sur les PRs, et `main.rs` (`open_url`) n'est pas testé.
- **Standard professionnel :** Ajouter un job `windows-latest` dans `ci.yml` (`cargo test` + `cargo clippy`) et tester les fonctions de parsing/validation isolées.

### 1.7 [Modéré] Paramètres IPC morts et contournements cross-platform artisanaux
- **Fichiers & lignes :** `src-tauri/src/main.rs:20-25`, `src-tauri/src/apo.rs:532,572`
- **Constat :** `apply_apo_config` reçoit `_enabled` et `_preset_name` envoyés par le frontend mais les ignore totalement. `_wiped_devices` est préfixé `_` pour faire taire un warning Linux tout en étant lu sous Windows.
- **Standard professionnel :** Supprimer les paramètres inutilisés ou les exploiter (ex. mise à jour du tooltip/menu System Tray).

### 1.8 [Modéré] Décodage « Windows-1252 » faux (ISO-8859-1) et backup altérant l'encodage
- **Fichier & lignes :** `src-tauri/src/apo.rs:121-148,764-773`
- **Constat :** `b as char` transforme les octets `0x80..=0x9F` (`€`, `œ`, `’`, `—`) en caractères de contrôle C1 invalides. De plus, `install_include_in_dir` crée le backup depuis le texte décodé UTF-8 au lieu de copier les octets bruts (`fs::copy`), corrompant l'encodage UTF-16/CP1252 original.
- **Standard professionnel :** Utiliser `encoding_rs::WINDOWS_1252` et `fs::copy(&cfg_path, &backup_path)` pour une sauvegarde fidèle bit-à-bit.

### 1.9 [Modéré] `open_url` synchrone sur le thread IPC et écritures sonde inutiles (`check_dir_writable`)
- **Fichiers & lignes :** `src-tauri/src/main.rs:80-86`, `src-tauri/src/apo.rs:281-298`
- **Constat :** `open_url` bloque le thread IPC via `open::that(url)`. `check_dir_writable` crée/supprime `.eqzer_write_probe.tmp` dans le dossier surveillé par Equalizer APO, déclenchant un rechargement inutile d'`Audiosrv` à chaque diagnostic.
- **Standard professionnel :** Exécuter via `spawn_blocking` / `tauri-plugin-opener` et vérifier les droits NTFS sans créer de fichier sonde dans le dossier surveillé.

### 1.10 [Mineur] `Cargo.toml` sans profil release optimisé ni métadonnées standards
- **Fichier & lignes :** `src-tauri/Cargo.toml:1-19`
- **Constat :** Absence de `[profile.release]` (`lto`, `codegen-units = 1`, `strip = true`, `panic = "abort"`), de `license`, `repository` et `rust-version`.

---

## 2. Intégration Windows & Cycle de vie applicatif

### 2.1 [Majeur] Fermer la fenêtre tue l'application au lieu de la réduire dans le System Tray
- **Fichier & lignes :** `src-tauri/src/main.rs:96-145`
- **Constat :** Un `TrayIconBuilder` est créé, mais `WindowEvent::CloseRequested` n'est jamais intercepté : cliquer sur `X` quitte l'app immédiatement. Le menu tray n'offre que `Open EQzer` et `Quit`.
- **Standard professionnel :** Intercepter `CloseRequested` (`api.prevent_close(); window.hide();` avec préférence utilisateur) et enrichir le menu tray (Bypass ON/OFF, switch A/B, favoris, statut APO).

### 2.2 [Majeur] Absence de verrou single-instance (`tauri-plugin-single-instance`)
- **Fichiers & lignes :** `src-tauri/Cargo.toml:11-18`, `src-tauri/src/main.rs:96-145`
- **Constat :** Lancer EQzer une seconde fois ouvre un doublon complet (double icône tray, contournement du `WRITE_LOCK`, race conditions sur `eqzer.txt` et conflits WebView2).
- **Standard professionnel :** Intégrer `tauri-plugin-single-instance` pour focaliser la fenêtre existante et fermer l'instance dupliquée.

### 2.3 [Majeur] Gestion UAC brutale sans vérification d'élévation ni rollback ACL
- **Fichier & lignes :** `src-tauri/src/apo.rs:946-1054`
- **Constat :** Demande UAC même si déjà admin ; coupe brutalement tous les flux audio actifs via `Restart-Service -Force` sans vérifier que `Audiosrv` est bien revenu à l'état `Running` ; modifie les ACLs sans sauvegarder le SDDL d'origine.
- **Standard professionnel :** Vérifier `TokenElevation`, sauvegarder le SDDL avant modification, piloter le SCM avec attente d'état `SERVICE_RUNNING` et avertir l'utilisateur avant coupure audio.

### 2.4 [Modéré] Absence de démarrage automatique Windows (`tauri-plugin-autostart`)
- **Fichiers & lignes :** `src-tauri/Cargo.toml`, `src-tauri/src/main.rs`
- **Constat :** Aucune option pour lancer EQzer au démarrage de Windows (en mode `--minimized`).

### 2.5 [Modéré] Lecture directe du registre `MMDevices` au lieu de Core Audio COM (`IMMDeviceEnumerator`)
- **Fichier & lignes :** `src-tauri/src/apo.rs:155-181,346-510`
- **Constat :** Absence de `KEY_WOW64_64KEY` explicite, impossible de connaître le périphérique par défaut actif ou de réagir à chaud au branchement d'un casque (`IMMNotificationClient`), et décodage heuristique des valeurs registre sans inspecter `REG_SZ` vs `REG_MULTI_SZ`.
- **Standard professionnel :** Utiliser `IMMDeviceEnumerator` (crate `windows`) pour la détection temps réel + lecture typée de `FxProperties` uniquement pour le diagnostic APO.

### 2.6 [Mineur] Plateforme rapportée comme `"web-preview"` sur Tauri non-Windows
- **Fichier & lignes :** `src-tauri/src/apo.rs:202-206,627-631`
- **Constat :** Confond exécution navigateur et binaire desktop Linux/macOS (`"unsupported-os"`).

---

## 3. Sécurité & Hardening

### 3.1 [Critique] Supply Chain compromise possible : téléchargement d'un `.exe` tiers sans vérification SHA-256 ni signature
- **Fichier & lignes :** `.github/workflows/build-windows.yml:24-38`
- **Constat :** Le workflow de release télécharge `EqualizerAPO-x64-1.4.2.exe` depuis SourceForge via `curl.exe -L` et vérifie **uniquement** `size >= 1 Mo` et les 2 octets `MZ` ! Aucun contrôle de hash **SHA-256** ni de signature Authenticode. Un miroir compromis injecte directement un malware exécuté en Administrateur chez tous les utilisateurs d'EQzer. Les GitHub Actions (`tauri-apps/tauri-action@v0`, etc.) ne sont pas non plus épinglées par commit SHA.
- **Standard professionnel :** Vérifier strictement `(Get-FileHash $out -Algorithm SHA256).Hash` contre un hash figé dans le dépôt, imposer `--proto =https --tlsv1.2`, et épingler toutes les Actions par SHA complet.

### 3.2 [Critique] Risque d'injection d'arguments élevés (Admin) dans `fix_permissions`
- **Fichier & lignes :** `src-tauri/src/apo.rs:960-975`
- **Constat :** `dir_str` (issu du registre ou d'une variable d'environnement) n'échappe que l'apostrophe `'` puis est interpolé entre guillemets doubles dans `-ArgumentList` pour `icacls.exe` lancé en **Administrateur** (`-Verb RunAs`). Un chemin contenant `"` ou des séquences `CommandLineToArgvW` permet d'injecter des arguments arbitraires à `icacls.exe`.
- **Standard professionnel :** Ne jamais interpoler de chemin dans une commande élevée ; canoniser/valider le chemin et appliquer les ACLs via l'API Win32 `SetNamedSecurityInfoW`.

### 3.3 [Critique] Content Security Policy totalement désactivée (`"csp": null`)
- **Fichiers & lignes :** `src-tauri/tauri.conf.json:25-27`, `index.html:13-18`
- **Constat :** `"csp": null` laisse WebView2 sans protection XSS, alors que l'app parse des fichiers externes et expose des commandes Tauri privilégiées (`apply_apo_config`, `fix_apo_permissions`, `restart_audio_service`, `install_apo_engine`, `open_url`).
- **Standard professionnel :** Embarquer les polices localement et configurer une CSP stricte (`default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'`).

### 3.4 [Majeur] Écriture aveugle dans `eqzer.txt` sans validation (risque d'injection `VSTPlugin:` dans `Audiosrv`)
- **Fichiers & lignes :** `src-tauri/src/main.rs:19-28`, `src-tauri/src/apo.rs:669-691`
- **Constat :** Le backend écrit toute `String` envoyée par le frontend sans limite de taille ni allowlist. Equalizer APO supporte `VSTPlugin: Library C:\...\evil.dll`, permettant de charger une DLL arbitraire dans `Audiosrv` (`LOCAL SERVICE`) en cas de compromission WebView.
- **Standard professionnel :** Générer `eqzer.txt` côté Rust depuis un DTO typé (ou valider chaque ligne par allowlist stricte `Device:`/`Channel:`/`Preamp:`/`Filter:`/`GraphicEQ:` + taille max 64 Ko).

### 3.5 [Majeur] Permissions NTFS trop permissives (`Authenticated Users` = tous les comptes locaux)
- **Fichier & lignes :** `src-tauri/src/apo.rs:944-968`
- **Constat :** `/grant *S-1-5-11:(OI)(CI)M /T` donne un accès en écriture récursif à **tous les utilisateurs authentifiés** de la machine sur `C:\Program Files\EqualizerAPO\config` (vecteur d'élévation vers `Audiosrv` sur PC partagé).
- **Standard professionnel :** Limiter l'écriture au SID de l'utilisateur courant et aux seuls fichiers nécessaires (`eqzer.txt`, `config.txt`).

### 3.6 [Majeur] Absence de signature de code Windows (Authenticode)
- **Fichiers & lignes :** `.github/workflows/build-windows.yml:39-55`, `src-tauri/tauri.conf.json:29-39`
- **Constat :** Les installeurs non signés déclenchent systématiquement l'écran bloquant **Windows Defender SmartScreen (« Éditeur inconnu »)** et des faux positifs antivirus.
- **Standard professionnel :** Signer `eqzer.exe` et les installeurs en CI via **Microsoft Azure Trusted Signing** ou certificat Authenticode + timestamp RFC 3161.

### 3.7 [Modéré] Validation naïve d'`open_url` sans parseur URL ni allowlist de domaines
- **Fichier & lignes :** `src-tauri/src/main.rs:80-86`
- **Constat :** `url.starts_with("https://")` autorise n'importe quel domaine ou URL malformée.
- **Standard professionnel :** Parser via la crate `url` et restreindre à une allowlist de domaines légitimes.

### 3.8 [Mineur] Capabilities Tauri minimalistes mais non granulaires
- **Fichier & lignes :** `src-tauri/capabilities/default.json:1-9`
- **Constat :** Aucun scope dédié par commande custom ; migration recommandée vers les plugins officiels Tauri v2 (`opener`, `single-instance`, `log`, `updater`).

---

## 4. Build, Packaging, Distribution & DevOps

### 4.1 [Majeur] Absence totale d'auto-updater (`tauri-plugin-updater`)
- **Fichiers & lignes :** `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `.github/workflows/build-windows.yml`
- **Constat :** Aucun mécanisme de mise à jour automatique ou de notification : les utilisateurs restent figés sur d'anciennes versions.
- **Standard professionnel :** `tauri-plugin-updater` avec signature cryptographique (`TAURI_SIGNING_PRIVATE_KEY`) et publication de `latest.json`.

### 4.2 [Majeur] Pipeline CI incomplet (zéro Clippy, zéro rustfmt, zéro audit sécurité, zéro cache Rust, pas de `rust-toolchain.toml`)
- **Fichiers & lignes :** `.github/workflows/ci.yml:1-35`, `package.json:7-14`
- **Constat :** Pas de `cargo clippy -- -D warnings`, pas de `cargo fmt --check`, pas de `cargo audit`/`npm audit`, pas de `Swatinem/rust-cache`, pas de version Rust figée (`rust-toolchain.toml`), et pas de runner `windows-latest`.
- **Standard professionnel :** Matrice `ubuntu-latest` + `windows-latest`, `rust-toolchain.toml`, cache Cargo, checks `fmt`/`clippy`/`eslint`/`audit` bloquants.

### 4.3 [Majeur] Workflow de release `build-windows.yml` risqué et sans filets de sécurité
- **Fichier & lignes :** `.github/workflows/build-windows.yml:1-55`
- **Constat :**
  1. `releaseDraft: false` publie immédiatement en production sans vérification.
  2. **Aucun test** (`typecheck`, `npm test`, `cargo test`) n'est lancé avant la publication de la release !
  3. `workflow_dispatch` partage le même `tagName: v__VERSION__` avec publication directe.
  4. `releaseBody` est codé en dur dans le YAML (destiné à devenir obsolète).
  5. Aucun fichier `SHA256SUMS.txt` publié avec les binaires.
- **Standard professionnel :** Exécuter toute la suite de tests avant build, publier en `releaseDraft: true` (notes issues de `CHANGELOG.md`), séparer build manuel et publication sur tag `v*`, et joindre `SHA256SUMS.txt`.

### 4.4 [Modéré] Icône `.ico` incomplète, métadonnées Windows absentes et `.gitkeep` embarqué dans l'installeur
- **Fichiers & lignes :** `src-tauri/tauri.conf.json:16,29-39`, `src-tauri/icons/icon.ico`, `src-tauri/resources/.gitkeep`
- **Constat :**
  - `icon.ico` ne contient que **2 tailles** (`32×32` et `256×256`), insuffisant pour le tray `16×16` et l'Explorateur Windows (`24/48/64/128`).
  - `"resources": ["resources/*"]` embarque inutilement `.gitkeep` dans l'installeur utilisateur.
  - Métadonnées `bundle` (`publisher`, `copyright`, `shortDescription`, `category`) absentes.
- **Standard professionnel :** Générer un `.ico` complet (`npx tauri icon`), cibler explicitement `resources/EqualizerAPO-Setup.exe`, et compléter les métadonnées Windows.

### 4.5 [Modéré] Dépendance réseau Google Fonts dans l'installeur desktop
- **Fichier & lignes :** `index.html:13-18`
- **Constat :** Empêche une CSP stricte et dégrade le rendu hors-ligne (voir aussi [01-design-ui-ux-accessibilite.md](./01-design-ui-ux-accessibilite.md#12-critique-dépendance-à-google-fonts-cdn-dans-une-application-desktop-offline)).

---

## 5. Gouvernance & Documentation

### 5.1 [Majeur] `README.md` obsolète et contradictoire
- **Fichiers & lignes :** `README.md:5-6,25-30,36-40,64-85`
- **Constat :**
  1. Annonce **32 presets dont 8 Sony INZONE H9 II** alors que le projet en contient **76 dont 16 H9 II**.
  2. Se contredit sur l'installation : ligne 6 promet « Tout est inclus dans un seul `.exe` », mais lignes 38–40 demandent d'installer manuellement Equalizer APO depuis SourceForge puis de redémarrer.
  3. Arborescence incomplète (4 fichiers de tests, `capabilities/` et `resources/` omis).
  4. **Aucune capture d'écran** ni GIF de démonstration pour une application GUI audio.
  5. Mélange linguistique (README/releases en français vs UI/erreurs/code en anglais).
- **Standard professionnel :** README synchronisé à chaque release, captures d'écran haute résolution, langue cohérente (ou version EN + FR).

### 5.2 [Majeur] Fichiers de gouvernance essentiels absents
- **Fichiers :** Racine du dépôt (`/home/antigravity/Pibaps/EQzer/`), `.github/`
- **Constat :**
  - **Pas de fichier `LICENSE`** alors que `README.md:91` déclare « MIT » (juridiquement « All Rights Reserved » tant que le fichier manque).
  - Pas de `CHANGELOG.md` (alors que le projet est en v1.4.0).
  - Pas de `SECURITY.md` (critique pour un logiciel utilisant l'UAC et modifiant des ACLs système).
  - Pas de `CONTRIBUTING.md`, ni templates d'issues/PR, ni `.github/dependabot.yml`.
- **Standard professionnel :** Ajouter `LICENSE`, `CHANGELOG.md`, `SECURITY.md`, `CONTRIBUTING.md`, `.github/ISSUE_TEMPLATE/`, `.github/PULL_REQUEST_TEMPLATE.md` et `.github/dependabot.yml`.

### 5.3 [Modéré] `.gitignore` incomplet
- **Fichier & lignes :** `.gitignore:1-23`
- **Constat :** N'ignore pas `src-tauri/resources/*.exe`, `*.msi`, `.env*` ni `coverage/`, exposant le dépôt à des commits accidentels de binaires lourds.

### 5.4 [Mineur] Synchronisation de version non vérifiée automatiquement
- **Fichiers & lignes :** `package.json:4`, `src-tauri/Cargo.toml:3`, `src-tauri/tauri.conf.json:4`
- **Constat :** Aucun script ni check CI ne garantit l'alignement des 3 fichiers de version entre eux et avec le tag Git `v*`.
