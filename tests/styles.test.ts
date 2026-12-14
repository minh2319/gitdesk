import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.join(__dirname, '../src/webview/styles/jetbrains.css'), 'utf8');

describe('styles', () => {
  it('never moves a button while it is pressed', () => {
    // Moving it made a scrolling button row show a scrollbar and slide the button from under the
    // pointer, so the click did not happen
    const pressRules = [...css.matchAll(/([^{}]*:active[^{}]*)\{([^}]*)\}/g)];
    expect(pressRules.length).toBeGreaterThan(0);
    for (const [, selector, body] of pressRules) {
      expect(body, selector.trim()).not.toMatch(/\b(transform|translate|scale|margin|padding|top|height)\s*:/);
    }
  });
});
