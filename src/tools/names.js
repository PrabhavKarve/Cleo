// Comparing names the way people say them, and telling the user's folders from the system's.
const fs = require('fs');
const path = require('path');

const plain = (s) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '');

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}

// 0 = no match, 100 = same name. Forgiving, because names arrive by voice.
function score(wanted, name) {
  const w = plain(wanted), stem = plain(path.parse(name).name), full = plain(name);
  if (!w) return 0;
  if (w === stem || w === full) return 100;
  if (stem.startsWith(w)) return 85;
  if (full.includes(w)) return 70;
  const words = wanted.split(/[\s_\-.]+/).map(plain).filter(Boolean);
  if (words.length > 1 && words.every((x) => full.includes(x))) return 65;
  if (w.length >= 4 && Math.abs(w.length - stem.length) <= .28 * Math.max(w.length, stem.length)) {
    const near = 1 - distance(w, stem) / Math.max(w.length, stem.length);
    if (near >= .72) return Math.round(near * 60);
  }
  return 0;
}

// Where Windows and apps keep their things. Searched, but ranked after everything else.
const SYSTEM = /^([.$].*|appdata|programdata|windows|program files.*|node_modules|__pycache__|site-packages|venv|winsxs|perflogs|recovery|inetpub|windowsapps|system volume information)$/i;
const inSystem = (p) => p.split(/[\\/]/).some((x) => SYSTEM.test(x));

// Reads a folder. Windows marks cloud folders such as OneDrive as links although they
// lead nowhere else, so those count as folders. True links stay links: they can loop.
function readFolder(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).map((e) => (e.isSymbolicLink() && isCloudFolder(path.join(dir, e.name)) ? asFolder(e) : e));
}
function isCloudFolder(p) {
  try { fs.readlinkSync(p); return false; } catch (err) { if (err.code !== 'EINVAL') return false; }
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}
const asFolder = (e) => ({ name: e.name, isDirectory: () => true, isSymbolicLink: () => false, isFile: () => false });

module.exports = { isCloudFolder, asFolder, readFolder, plain, score, inSystem };
