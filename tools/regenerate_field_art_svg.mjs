#!/usr/bin/env node
/**
 * Skyvale HUD Field Art Atlas Regenerator (MIT License, Copyright (c) 2026 The Skyvale Contributors).
 *
 * Updates `godot/ui/field_art.svg` in-place while preserving all 94 `FieldArt.KEYS` tile slots
 * (8 columns x 12 rows, 96x96 px per tile, 768x1152 total):
 *   - Tiles 0..53: preserves Skyvale's 18 original companion illustrations, upgrading `_face` / `_lead`
 *     frames from circular rings + 45-degree diamonds to chamfered slate-teal/amber instrument cards.
 *   - Tiles 54..93: replaces all 40 HUD icons & chrome marks with Skyvale's original Cartographic &
 *     Botanical Instrument vector set (matching `web/src/world/ui/VoyageIcon.tsx`, with zero paw-prints,
 *     zero 4-point star sparkles, and zero concentric circular action rings).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SVG_PATH = path.resolve(__dirname, '../godot/ui/field_art.svg');

const KEYS = [
  'timing', 'ruins', 'workshop', 'hoof', 'camera', 'cottage',
  'letter', 'clear', 'moon', 'sunset', 'rain', 'snow',
  'storm', 'sail', 'map', 'panels', 'bag', 'close',
  'retry', 'exit', 'sprint', 'touch', 'jump', 'evade',
  'call', 'flight', 'land', 'guard', 'assist', 'guide',
  'swap', 'fold', 'unfold', 'ring', 'shield', 'star',
  'stick', 'pointer', 'action_shadow',
];

const INK = '#0e2232';
const FROST = '#e9fcf8';
const GOLD = '#f4c878';
const SAGE = '#7de0ce';

const ICONS = {
  timing: `<rect x="6" y="8" width="28" height="24" rx="5"/><path fill="none" stroke="${INK}" stroke-width="2.3" d="M11 26l5-8 5 4 8-10"/><circle fill="${GOLD}" cx="29" cy="12" r="3"/>`,
  ruins: `<path d="M4 14 20 5l16 9v3H4ZM8 19h5v12H8Zm9.5 0h5v12h-5ZM27 19h5v12h-5ZM4 31h32v4H4Z"/><rect fill="${GOLD}" x="17" y="9" width="6" height="4" rx="1"/>`,
  workshop: `<rect x="5" y="7" width="30" height="26" rx="5"/><path fill="none" stroke="${INK}" stroke-width="2.3" d="M11 26l7-12 7 12M14 22h8"/><circle fill="${GOLD}" cx="29" cy="14" r="3.5"/>`,
  hoof: `<path d="M9 32V15q0-8 11-10 11 2 11 10v17l-7-4-4 5-4-5Z"/><path fill="${GOLD}" d="M14 14h12l-6 9Z"/>`,
  camera: `<rect x="4" y="11" width="32" height="22" rx="5"/><path d="M13 11l3-4h8l3 4Z"/><circle cx="20" cy="22" r="7" fill="#3b9e96"/><circle cx="20" cy="22" r="3" fill="${FROST}" stroke="none"/><rect fill="${GOLD}" x="28" y="14" width="4" height="3" rx="1"/>`,
  cottage: `<path d="M7 18 20 7l13 11v16H7Z"/><path fill="${GOLD}" d="M3 19 20 4l17 15-3 3-14-12L6 22Z"/><rect x="16" y="23" width="8" height="11" rx="2" fill="#2c5368"/>`,
  letter: `<rect x="4" y="9" width="32" height="22" rx="4"/><path fill="none" stroke="${INK}" stroke-width="2.3" d="M6 12l14 10 14-10"/><circle fill="${GOLD}" cx="20" cy="21" r="3.5"/>`,
  clear: `<circle fill="${GOLD}" cx="20" cy="20" r="8"/><path fill="none" stroke="${FROST}" stroke-width="2.4" d="M20 4v5m0 22v5M4 20h5m22 0h5M8.7 8.7l3.5 3.5m15.6 15.6 3.5 3.5M31.3 8.7l-3.5 3.5M12.2 27.8l-3.5 3.5"/>`,
  moon: `<path d="M29 28A14 14 0 0 1 15 6a15 15 0 1 0 14 22Z"/><circle fill="${GOLD}" cx="28" cy="12" r="3.2"/><circle cx="33" cy="19" r="1.8" fill="${SAGE}" stroke="none"/>`,
  sunset: `<path fill="${GOLD}" d="M6 24a14 14 0 0 1 28 0Z"/><path fill="none" stroke="${FROST}" stroke-width="2.4" d="M4 27h32M9 31h22M14 35h12"/>`,
  rain: `<path d="M11 22a7 7 0 0 1 0-14 10 10 0 0 1 19 4 5 5 0 0 1 0 10Z"/><path fill="none" stroke="${SAGE}" stroke-width="2.4" d="M12 26l-3 7m11-7-3 8m11-8-3 7"/>`,
  snow: `<path fill="none" stroke="${FROST}" stroke-width="2.4" d="M20 5v30M7 12.5l26 15M7 27.5l26-15"/><polygon points="20,14 25,17 25,23 20,26 15,23 15,17" fill="${SAGE}"/>`,
  storm: `<path d="M11 22a7 7 0 0 1 0-14 10 10 0 0 1 19 4 5 5 0 0 1 0 10Z"/><path fill="${GOLD}" d="M21 15h7l-5 8h5l-12 13 4-10h-5Z"/>`,
  sail: `<path d="M18 6 7 24h11ZM22 8v16h11Z"/><path fill="${GOLD}" d="M5 27h30l-5 6H10Z"/>`,
  map: `<path d="M4 10 14 6l12 4 10-4v24l-10 4-12-4-10 4Z"/><path fill="none" stroke="${INK}" stroke-width="2.2" d="M14 6v24m12-20v24"/><circle fill="${GOLD}" cx="20" cy="18" r="4"/>`,
  panels: `<rect x="6" y="7" width="22" height="26" rx="4"/><path fill="${GOLD}" d="M31 11h3q2 0 2 2v18q0 2-2 2H14v-3h17Z"/><path fill="none" stroke="${INK}" stroke-width="2.2" d="M11 14h12M11 20h12M11 26h8"/>`,
  bag: `<rect x="6" y="12" width="28" height="22" rx="5"/><path fill="none" stroke="${FROST}" stroke-width="2.3" d="M14 12V9q0-4 6-4t6 4v3"/><path fill="${GOLD}" d="M6 19h28v4H6Z"/><rect x="17" y="17" width="6" height="8" rx="2" fill="${FROST}"/>`,
  close: `<path d="M10 8l10 10L30 8l2 2-10 10 10 10-2 2-10-10-10 10-2-2 10-10L8 10Z"/>`,
  retry: `<path fill="none" stroke="${FROST}" stroke-width="2.8" d="M31 20a11 11 0 1 1-3.2-7.8"/><path fill="${GOLD}" d="M27 6l7 7-9 1Z"/>`,
  exit: `<rect x="5" y="6" width="16" height="28" rx="3"/><path fill="${GOLD}" d="M18 17h10v-5l9 8-9 8v-5H18Z"/>`,
  sprint: `<path d="M10 29l9-12 5 4 9-12-3 14-6-4-7 10Z"/><path fill="${GOLD}" d="M5 16h11l-3 4H5Zm-1 7h9l-3 4H4Z"/>`,
  touch: `<circle cx="20" cy="20" r="13" fill="none" stroke="${FROST}" stroke-width="2.2" stroke-dasharray="5 4"/><circle fill="${GOLD}" cx="20" cy="20" r="6"/><circle cx="20" cy="20" r="2.4" fill="${INK}" stroke="none"/>`,
  jump: `<path d="M20 6l12 12h-7v10H15V18H8Z"/><rect fill="${GOLD}" x="9" y="31" width="22" height="4" rx="2"/>`,
  evade: `<path d="M6 27 18 10h8L14 27Z"/><path fill="${GOLD}" d="M18 29 30 12h6L24 29Z"/>`,
  call: `<polygon points="20,4 34,12 34,28 20,36 6,28 6,12" fill="#133244" stroke="${INK}" stroke-width="1.8"/><polygon fill="${GOLD}" points="20,10 28,20 20,30 12,20"/><circle cx="20" cy="20" r="3" fill="${INK}" stroke="none"/>`,
  flight: `<path d="M4 22 20 8l16 14-6 3-10-9-10 9Z"/><path fill="${GOLD}" d="M11 29 20 20l9 9-4 3-5-5-5 5Z"/>`,
  land: `<path d="M10 9l10 11L30 9l4 3-14 15L6 12Z"/><rect fill="${GOLD}" x="7" y="30" width="26" height="4" rx="2"/>`,
  guard: `<polygon points="20,4 34,11 32,26 20,36 8,26 6,11"/><polygon fill="${GOLD}" points="20,11 28,15 27,24 20,29 13,24 12,15"/>`,
  assist: `<circle cx="14" cy="20" r="8"/><circle fill="${GOLD}" cx="26" cy="20" r="8"/><path fill="none" stroke="${INK}" stroke-width="2.2" d="M20 14v12"/>`,
  guide: `<path d="M4 9h14q2 0 2 2v21H6q-2 0-2-2Zm32 0H22q-2 0-2 2v21h14q2 0 2-2Z"/><path fill="none" stroke="${INK}" stroke-width="2.1" d="M9 15h6m-6 5h6m10-5h6"/><circle fill="${GOLD}" cx="28" cy="23" r="3.5"/>`,
  swap: `<path d="M7 15h18v-5l9 7.5-9 7.5v-5H7Z"/><path fill="${GOLD}" d="M33 26H15v5l-9-7.5 9-7.5v5h18Z"/>`,
};

const SPECIAL_TILES = {
  fold: (tx, ty) => `<g id="tile-fold" transform="translate(${tx} ${ty}) scale(1.5)">`
    + `<rect x="4" y="4" width="56" height="56" rx="12" fill="#112d3f" fill-opacity="0.92" stroke="${SAGE}" stroke-width="1.6"/>`
    + `<rect x="14" y="15" width="36" height="32" rx="6" fill="none" stroke="${FROST}" stroke-width="2.2"/>`
    + `<path d="M21 24h22M21 31h16M21 38h11" fill="none" stroke="${FROST}" stroke-width="2.2"/>`
    + `<circle cx="42" cy="36" r="3.6" fill="${GOLD}"/>`
    + `<rect x="43" y="5" width="16" height="16" rx="4" fill="#0c2030" stroke="${SAGE}" stroke-width="1.2"/>`
    + `<path d="M47 15l4-4 4 4" fill="none" stroke="${GOLD}" stroke-width="2.2"/></g>`,
  unfold: (tx, ty) => `<g id="tile-unfold" transform="translate(${tx} ${ty}) scale(1.5)">`
    + `<rect x="4" y="4" width="56" height="56" rx="12" fill="#112d3f" fill-opacity="0.92" stroke="${SAGE}" stroke-width="1.6"/>`
    + `<rect x="14" y="15" width="36" height="32" rx="6" fill="none" stroke="${FROST}" stroke-width="2.2"/>`
    + `<path d="M21 24h22M21 31h16M21 38h11" fill="none" stroke="${FROST}" stroke-width="2.2"/>`
    + `<circle cx="42" cy="36" r="3.6" fill="${GOLD}"/>`
    + `<rect x="43" y="5" width="16" height="16" rx="4" fill="#0c2030" stroke="${SAGE}" stroke-width="1.2"/>`
    + `<path d="M47 11l4 4 4-4" fill="none" stroke="${GOLD}" stroke-width="2.2"/></g>`,
  ring: (tx, ty) => `<g id="tile-ring" transform="translate(${tx} ${ty}) scale(1.5)">`
    + `<rect x="3" y="3" width="58" height="58" rx="14" fill="#e8b964" stroke="#fff1c6" stroke-width="2.2"/>`
    + `<rect x="8" y="8" width="48" height="48" rx="10" fill="none" stroke="#0f2433" stroke-opacity="0.28" stroke-width="1.5"/></g>`,
  shield: (tx, ty) => `<g id="tile-shield" transform="translate(${tx} ${ty}) scale(1.5)">`
    + `<polygon points="32,8 52,18 49,43 32,56 15,43 12,18" fill="#143648" stroke="${SAGE}" stroke-width="2.4"/>`
    + `<polygon points="32,17 44,23 42,39 32,47 22,39 20,23" fill="${SAGE}" fill-opacity="0.88"/></g>`,
  star: (tx, ty) => `<g id="tile-star" transform="translate(${tx} ${ty}) scale(1.5)">`
    + `<polygon points="32,9 51,20 51,44 32,55 13,44 13,20" fill="#143648" stroke="${SAGE}" stroke-width="2.2"/>`
    + `<circle cx="32" cy="32" r="9" fill="${GOLD}"/></g>`,
  stick: (tx, ty) => `<g id="tile-stick" transform="translate(${tx} ${ty}) scale(1.5)">`
    + `<rect x="3" y="3" width="58" height="58" rx="16" fill="#0d2233" fill-opacity="0.72" stroke="${SAGE}" stroke-opacity="0.58" stroke-width="1.8"/>`
    + `<rect x="11" y="11" width="42" height="42" rx="11" fill="none" stroke="${SAGE}" stroke-opacity="0.35" stroke-dasharray="4 4" stroke-width="1.4"/></g>`,
  pointer: (tx, ty) => `<g id="tile-pointer" transform="translate(${tx} ${ty}) scale(1.5)">`
    + `<polygon points="32,8 44,32 32,56 20,32" fill="${SAGE}" stroke="${INK}" stroke-width="2.4"/>`
    + `<polygon points="32,12 40,32 32,32" fill="${GOLD}"/><circle cx="32" cy="32" r="4" fill="${INK}"/></g>`,
  action_shadow: (tx, ty) => `<g id="tile-action_shadow" transform="translate(${tx} ${ty}) scale(1.5)">`
    + `<rect x="4" y="4" width="56" height="56" rx="12" fill="#0d2233" fill-opacity="0.78" stroke="${SAGE}" stroke-opacity="0.45" stroke-width="1.5"/></g>`,
};

let svg = fs.readFileSync(SVG_PATH, 'utf8');

// 1. Upgrade companion _face & _lead medallions from circles + 45-degree diamonds to chamfered slate-teal cards
svg = svg.replace(
  /<g id="tile-([a-z0-9-]+)_(face|lead)" transform="translate\((\d+) (\d+)\) scale\(1\.5\)">([\s\S]*?)<\/g>(?=\r?\n<g id="tile-)/g,
  (full, species, kind, tx, ty, inner) => {
    const isLead = kind === 'lead';
    // Replace outer circular <ellipse cx="32" cy="32" .../> + lead 45-deg diamond with rounded-square card + top beacon bar
    let updated = inner.replace(
      /<ellipse cx="32" cy="32" rx="[\d.]+" ry="[\d.]+"[^>]*\/>/g,
      ''
    ).replace(
      /<path d="M57 25 63 31 57 37 51 31Z"[^>]*\/>/g,
      ''
    );
    const frame = isLead
      ? `<rect x="3" y="3" width="58" height="58" rx="12" fill="#173e50" stroke="${GOLD}" stroke-width="2.6"/><rect x="18" y="5" width="28" height="3.5" rx="1.8" fill="${GOLD}"/>`
      : `<rect x="4" y="4" width="56" height="56" rx="11" fill="#0e2434" fill-opacity="0.92" stroke="${SAGE}" stroke-opacity="0.62" stroke-width="1.5"/>`;
    return `<g id="tile-${species}_${kind}" transform="translate(${tx} ${ty}) scale(1.5)">${frame}${updated}</g>`;
  }
);

// 2. Replace tiles 54..93 (timing..action_shadow) with Skyvale's original Cartographic & Botanical Instrument icon set
const timingIdx = svg.indexOf('<g id="tile-timing"');
if (timingIdx < 0) {
  throw new Error('Could not locate <g id="tile-timing"> in field_art.svg');
}
const head = svg.slice(0, timingIdx);
const rebuilt = [];
for (let i = 0; i < KEYS.length; i++) {
  const key = KEYS[i];
  const slot = 54 + i;
  const tx = (slot % 8) * 96;
  const ty = Math.floor(slot / 8) * 96;
  if (SPECIAL_TILES[key]) {
    rebuilt.push(SPECIAL_TILES[key](tx, ty));
  } else {
    rebuilt.push(
      `<g id="tile-${key}" transform="translate(${tx} ${ty}) scale(1.5)">`
      + `<g transform="translate(2 2) scale(1.5)" fill="${FROST}" stroke="${INK}" stroke-width="1.8">`
      + ICONS[key]
      + `</g></g>`
    );
  }
}

const out = head + rebuilt.join('\n') + '\n</svg>\n';
fs.writeFileSync(SVG_PATH, out, 'utf8');
console.log(`Regenerated ${SVG_PATH} (${(out.length / 1024).toFixed(1)} KB, ${KEYS.length} HUD tiles updated).`);
