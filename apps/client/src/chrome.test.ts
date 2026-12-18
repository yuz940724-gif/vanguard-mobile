// Static consistency locks for the app shell chrome (index.html <-> public assets).
// cycle-16 P2: the page declared no favicon, so every load fired a 404 for
// /favicon.ico and the browser tab showed the generic globe icon on an otherwise
// fully-styled game. The icon is ORIGINAL art (the AI-generated star-gear badge
// cropped from the chrome emblem sheet) — the no-EA-assets rule still holds.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as path from 'node:path';

const appRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const indexHtml = readFileSync(path.join(appRoot, 'index.html'), 'utf8');

describe('app shell chrome (cycle-16 P2: favicon)', () => {
  it('index.html declares a favicon link', () => {
    const m = indexHtml.match(/<link\s+rel="icon"[^>]*href="([^"]+)"/);
    expect(m, 'no <link rel="icon"> in index.html — tab shows the generic globe').toBeTruthy();
  });

  it('the declared icon file actually exists in public/ (no 404 tab icon)', () => {
    const m = indexHtml.match(/<link\s+rel="icon"[^>]*href="\/([^"]+)"/);
    expect(m).toBeTruthy();
    const file = path.join(appRoot, 'public', m![1]!);
    expect(existsSync(file), `${m![1]} declared but missing from public/`).toBe(true);
    // A real image, not an empty placeholder (the 64x64 badge crop is ~7-8 KB).
    expect(readFileSync(file).length).toBeGreaterThan(1000);
  });

  it('the icon is a PNG (matches the declared type)', () => {
    const m = indexHtml.match(/<link\s+rel="icon"\s+type="([^"]+)"[^>]*href="\/([^"]+)"/);
    expect(m).toBeTruthy();
    expect(m![1]).toBe('image/png');
    const bytes = readFileSync(path.join(appRoot, 'public', m![2]!));
    // PNG magic: 89 50 4E 47
    expect([...bytes.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });
});
