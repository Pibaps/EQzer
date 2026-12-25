#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const tauriConf = JSON.parse(
  fs.readFileSync(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8')
);
const cargoToml = fs.readFileSync(path.join(root, 'src-tauri/Cargo.toml'), 'utf8');
const cargoMatch = cargoToml.match(/^version\s*=\s*"([^"]+)"/m);

const versions = {
  'package.json': pkg.version,
  'src-tauri/tauri.conf.json': tauriConf.version,
  'src-tauri/Cargo.toml': cargoMatch ? cargoMatch[1] : null,
};

const unique = new Set(Object.values(versions));
if (unique.size !== 1 || unique.has(null)) {
  console.error('Version mismatch detected across project manifests:', versions);
  process.exit(1);
}

const tag = process.env.GITHUB_REF_NAME;
if (tag && tag.startsWith('v')) {
  const tagVersion = tag.slice(1);
  if (tagVersion !== pkg.version) {
    console.error(`Git tag ${tag} does not match manifest version ${pkg.version}`);
    process.exit(1);
  }
}

console.log(`Version sync verified: ${pkg.version}`);
