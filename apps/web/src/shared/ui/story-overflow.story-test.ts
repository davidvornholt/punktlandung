import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test as it } from '@playwright/test';

import { findOverflow } from './story-overflow.story-fixtures.ts';
import {
  doubleTextSize,
  normalTextSize,
  setTextSize,
} from './text-size.story-fixtures.ts';

const sources = join(import.meta.dirname, '../..');
const storyFile = '.story.tsx';
const storyExport = /^export const (?<name>\w+)/gmu;

/** Every story there is, so a new one is checked without being listed. */
const stories = readdirSync(sources, { encoding: 'utf8', recursive: true })
  .filter((file) => file.endsWith(storyFile))
  .flatMap((file) =>
    [...readFileSync(join(sources, file), 'utf8').matchAll(storyExport)].map(
      (match) => `${file.slice(0, -storyFile.length)}/${match[1]}`,
    ),
  );

/** The smallest phone. */
const phone = { width: 320, height: 568 } as const;

it.describe.configure({ mode: 'parallel' });

it.afterEach(async ({ page }) => {
  await setTextSize(page, normalTextSize);
});

for (const half of [0, 1]) {
  it(`text keeps inside a small phone's screen at double size (${half + 1} of 2)`, async ({
    page,
  }) => {
    await page.setViewportSize(phone);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('');
    await page.waitForFunction(() => 'mount' in globalThis);
    await setTextSize(page, doubleTextSize);
    const mine = stories.filter((_, index) => index % 2 === half);
    expect(mine).not.toEqual([]);
    expect(await page.evaluate(findOverflow, mine)).toEqual([]);
  });
}
