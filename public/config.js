// Saved-settings files: every editor setting (including dragged column widths)
// is packed into a small HTML file. Opening that file redirects to the hosted
// editor with the settings in the URL hash; the editor restores them on load.
// The same JSON is embedded in the file so it can also be opened directly via
// "Buka pengaturan" when offline or when the URL would be too long.

export const APP_URL = 'https://flexible-pdf.autoaudit.id/';
export const CONFIG_VERSION = 1;
// The only document types the editor offers.
export const DOC_TYPES = ['Private', 'Group', 'Semua'];
const HASH_KEY = 'config=';

const DATE_KEYS = ['generatedAt', 'dateStart', 'dateEnd'];
const SAVED_KEYS = [
  'title', 'generatedAt', 'modelId', 'modelName', 'dateStart', 'dateEnd', 'type', 'markdown',
  'fontFamily', 'fontSizePt', 'paperSize', 'paperW', 'paperH', 'orientation', 'autoOrientation',
  'marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'marginLinked', 'pageOverrides',
  'columnWidths', 'tokenOverride', 'footerEnabled', 'logoUrl', 'logoSize',
];

export function serializeState(state) {
  const out = { app: 'FlexiblePDF-Editor', version: CONFIG_VERSION };
  for (const key of SAVED_KEYS) {
    const value = state[key];
    out[key] = value instanceof Date ? value.toISOString() : value;
  }
  return out;
}

// Returns only well-typed fields so a damaged or hand-edited file cannot put
// the editor into an invalid state.
export function sanitizeConfig(raw) {
  if (!raw || typeof raw !== 'object' || raw.app !== 'FlexiblePDF-Editor') {
    throw new Error('Bukan file pengaturan FlexiblePDF');
  }
  const out = {};
  const str = (k) => { if (typeof raw[k] === 'string') out[k] = raw[k]; };
  const num = (k) => { if (Number.isFinite(raw[k])) out[k] = raw[k]; };
  const bool = (k) => { if (typeof raw[k] === 'boolean') out[k] = raw[k]; };
  ['title', 'modelId', 'modelName', 'markdown', 'fontFamily', 'paperSize'].forEach(str);
  if (DOC_TYPES.includes(raw.type)) out.type = raw.type;
  ['fontSizePt', 'paperW', 'paperH', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft'].forEach(num);
  ['autoOrientation', 'marginLinked', 'footerEnabled'].forEach(bool);
  if (raw.orientation === 'portrait' || raw.orientation === 'landscape') out.orientation = raw.orientation;
  for (const k of DATE_KEYS) {
    const d = new Date(raw[k]);
    if (typeof raw[k] === 'string' && !isNaN(d.getTime())) out[k] = d;
  }
  if (raw.tokenOverride === null || Number.isFinite(raw.tokenOverride)) out.tokenOverride = raw.tokenOverride;
  if (raw.logoUrl === null || (typeof raw.logoUrl === 'string' && raw.logoUrl.startsWith('data:image/'))) {
    out.logoUrl = raw.logoUrl;
  }
  if (Array.isArray(raw.logoSize) && raw.logoSize.length === 2 && raw.logoSize.every(n => Number.isFinite(n) && n > 0)) {
    out.logoSize = raw.logoSize;
  }
  if (raw.columnWidths && typeof raw.columnWidths === 'object') {
    out.columnWidths = {};
    for (const [id, weights] of Object.entries(raw.columnWidths)) {
      if (Array.isArray(weights) && weights.length && weights.every(n => Number.isFinite(n) && n > 0)) {
        out.columnWidths[id] = weights;
      }
    }
  }
  if (raw.pageOverrides && typeof raw.pageOverrides === 'object') {
    out.pageOverrides = {};
    for (const [idx, ov] of Object.entries(raw.pageOverrides)) {
      if (!ov || typeof ov !== 'object' || !/^\d+$/.test(idx)) continue;
      const clean = { enabled: ov.enabled === true };
      if (typeof ov.paperSize === 'string') clean.paperSize = ov.paperSize;
      if (ov.orientation === 'portrait' || ov.orientation === 'landscape') clean.orientation = ov.orientation;
      for (const k of ['paperW', 'paperH', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft']) {
        if (Number.isFinite(ov[k])) clean[k] = ov[k];
      }
      out.pageOverrides[idx] = clean;
    }
  }
  return out;
}

function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64Url(text) {
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}
async function pipe(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

export async function encodeConfig(config) {
  const bytes = new TextEncoder().encode(JSON.stringify(config));
  return toBase64Url(await pipe(bytes, new CompressionStream('deflate-raw')));
}
export async function decodeConfig(encoded) {
  const bytes = await pipe(fromBase64Url(encoded), new DecompressionStream('deflate-raw'));
  return JSON.parse(new TextDecoder().decode(bytes));
}

export function configFromHash(hash) {
  const value = (hash || '').replace(/^#/, '');
  return value.startsWith(HASH_KEY) ? value.slice(HASH_KEY.length) : null;
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export async function buildConfigHtml(config, appUrl = APP_URL) {
  const url = `${appUrl}#${HASH_KEY}${await encodeConfig(config)}`;
  // "<" is escaped so report HTML inside the markdown cannot close the tag.
  const json = JSON.stringify(config).replace(/</g, '\\u003c');
  const title = escapeHtml(config.title || 'Dokumen');
  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Pengaturan FlexiblePDF</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.6 system-ui,sans-serif;color:#1E293B;background:#F8FAFC}main{max-width:520px;padding:24px;text-align:center}a{color:#2563EB;font-weight:600}</style>
</head>
<body>
<main>
<p>Membuka <strong>${title}</strong> di FlexiblePDF-Editor dengan semua pengaturannya…</p>
<p><a id="open" href="${escapeHtml(url)}">Klik di sini jika tidak terbuka otomatis</a></p>
</main>
<script type="application/json" id="flexiblepdf-config">${json}</script>
<script>location.replace(document.getElementById('open').href);</script>
</body>
</html>
`;
}

// Accepts a saved .html settings file or a raw .json config.
export function parseConfigFile(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) return JSON.parse(trimmed);
  const doc = new DOMParser().parseFromString(text, 'text/html');
  const script = doc.getElementById('flexiblepdf-config');
  if (!script) throw new Error('Data pengaturan tidak ditemukan di file ini');
  return JSON.parse(script.textContent);
}
