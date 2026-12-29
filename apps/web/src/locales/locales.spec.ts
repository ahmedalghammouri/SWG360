/**
 * The Arabic translation files, checked without a browser.
 *
 * A screen file (clips.json, cycle.json, …) carries its texts inside the namespace
 * they are read from: `swg` for the screens, `nav` for the menu, `apps` for the
 * launcher. lib/i18n.ts merges only those objects, so a text written beside them
 * is never read and the screen silently shows the English key.
 */
import * as fs from 'fs';
import * as path from 'path';

const AR = path.resolve(__dirname, 'ar');
const NAMESPACES = ['swg', 'nav', 'apps'];

describe('Arabic translation files', () => {
  const files = fs.readdirSync(AR).filter((f) => f.endsWith('.json'));

  it('keep every text of a screen file inside its namespace', () => {
    const stray: string[] = [];
    for (const f of files) {
      const d = JSON.parse(fs.readFileSync(path.join(AR, f), 'utf8')) as Record<string, unknown>;
      // a file is a screen file when it carries the screens' namespace as an object
      if (!d.swg || typeof d.swg !== 'object') continue;
      for (const [k, v] of Object.entries(d)) {
        if (!NAMESPACES.includes(k) || !v || typeof v !== 'object') stray.push(`${f}: "${k}"`);
      }
    }
    expect(stray).toEqual([]);
  });

  it('hold no empty translation', () => {
    const empty: string[] = [];
    for (const f of files) {
      const d = JSON.parse(fs.readFileSync(path.join(AR, f), 'utf8')) as Record<string, unknown>;
      for (const ns of NAMESPACES) {
        const sub = d[ns];
        if (!sub || typeof sub !== 'object') continue;
        for (const [k, v] of Object.entries(sub as Record<string, unknown>)) if (typeof v === 'string' && !v.trim()) empty.push(`${f}: ${ns}."${k}"`);
      }
    }
    expect(empty).toEqual([]);
  });
});
