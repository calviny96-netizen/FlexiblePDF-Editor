import assert from 'node:assert/strict';
import {
  serializeState, sanitizeConfig, encodeConfig, decodeConfig, configFromHash, buildConfigHtml, APP_URL,
} from '../public/config.js';

const state = {
  title: 'Sabe Indonesia - Sales Counter', generatedAt: new Date('2026-10-05T02:15:00Z'),
  modelId: 'z-ai/glm', modelName: 'Glm 5.3 Flash', dateStart: new Date('2026-09-27T17:00:00Z'),
  dateEnd: new Date('2026-10-04T16:59:00Z'), type: 'Group', markdown: '| A | B |\n|---|---|\n| <x> | </script> |',
  fontFamily: "'Instrument Sans', Arial, sans-serif", fontSizePt: 10.5, paperSize: 'A4', paperW: 21, paperH: 29.7,
  orientation: 'portrait', autoOrientation: true, marginTop: 1, marginRight: 1, marginBottom: 1, marginLeft: 1,
  marginLinked: true, pageOverrides: { 1: { enabled: true, paperSize: 'Letter', orientation: 'landscape', marginTop: 2 } },
  columnWidths: { 0: [12.5, 40, 47.5] }, tokenOverride: 8678, footerEnabled: true, logoUrl: null, logoSize: [108.67, 44.33],
  detectedColumns: 3, // runtime-only: must not be saved
};

const saved = serializeState(state);
assert.equal(saved.app, 'FlexiblePDF-Editor');
assert.equal('detectedColumns' in saved, false);

// Round trip through the URL hash keeps every setting, including column widths.
const encoded = await encodeConfig(saved);
assert.match(encoded, /^[A-Za-z0-9_-]+$/, 'hash must be URL safe');
assert.equal(configFromHash('#config=' + encoded), encoded);
assert.equal(configFromHash('#other'), null);
const restored = sanitizeConfig(await decodeConfig(encoded));
for (const key of Object.keys(saved)) {
  if (key === 'app' || key === 'version') continue;
  const expected = state[key] instanceof Date ? state[key].getTime() : state[key];
  const actual = restored[key] instanceof Date ? restored[key].getTime() : restored[key];
  assert.deepEqual(actual, expected, key);
}

// Damaged or foreign data is rejected or filtered.
assert.throws(() => sanitizeConfig({ title: 'x' }), /Bukan file pengaturan/);
const filtered = sanitizeConfig({ app: 'FlexiblePDF-Editor', fontSizePt: 'big', logoUrl: 'javascript:alert(1)',
  columnWidths: { 0: [1, -2], 1: [3, 4] }, orientation: 'sideways', pageOverrides: { x: {} } });
assert.equal('fontSizePt' in filtered, false);
assert.equal('logoUrl' in filtered, false);
assert.equal('orientation' in filtered, false);
assert.deepEqual(filtered.columnWidths, { 1: [3, 4] });
assert.deepEqual(filtered.pageOverrides, {});

// Type is limited to Private | Group | Semua.
assert.equal(sanitizeConfig({ app: 'FlexiblePDF-Editor', type: 'Semua' }).type, 'Semua');
assert.equal('type' in sanitizeConfig({ app: 'FlexiblePDF-Editor', type: 'Public' }), false);
assert.equal('type' in sanitizeConfig({ app: 'FlexiblePDF-Editor', type: 'Kustom' }), false);

// The saved HTML redirects to the hosted editor and embeds the config safely.
const html = await buildConfigHtml(saved);
assert.ok(html.includes(`href="${APP_URL}#config=`), 'redirect target');
assert.equal(APP_URL, 'https://flexible-pdf.autoaudit.id/');
assert.ok(!html.includes('</script> |'), 'markdown must not close the embedded script');
const json = html.match(/<script type="application\/json" id="flexiblepdf-config">([\s\S]*?)<\/script>/)[1];
assert.equal(JSON.parse(json).markdown, state.markdown);

console.log('Config save/restore tests passed');
