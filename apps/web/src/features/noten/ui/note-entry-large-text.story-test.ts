import type * as playwright from '@playwright/test';
import { expect, test as it } from '@playwright/test';
import { entryForm } from './noten-list.story-locators.ts';
import {
  doubleTextSize,
  normalTextSize,
  setTextSize,
} from './text-size.story-fixtures.ts';

type Locator = playwright.Locator;
type Page = playwright.Page;

/** The small phone of #193, and a taller one on which the buttons were pinned again. */
const phones = [
  { width: 320, height: 568 },
  { width: 320, height: 667 },
] as const;
const [phone] = phones;
/** Boxes are measured to fractions of a pixel. */
const subpixel = 0.5;
const datum = /^Datum/u;
const story = 'features/noten/ui/noten-list-voll/VollImRahmen';

it.afterEach(async ({ page }) => {
  await setTextSize(page, normalTextSize);
});

/** Opens a new Note's sheet in the mounted story. */
const openNewNote = async (
  page: Page,
  mounted: Promise<Locator>,
  fachId: 'kunst' | 'nwt',
) => {
  const component = await mounted;
  // The fallback font is narrower, so it would fit where the real one doesn't.
  await page.evaluate(() => document.fonts.ready);
  await component.locator(`[data-add-note="${fachId}"]`).click();
  return entryForm(component);
};

const onPhone = async (
  page: Page,
  theme: 'dark' | 'light',
  size: { readonly width: number; readonly height: number } = phone,
) => {
  await page.setViewportSize(size);
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
};

/** What a finger needs to reach on the sheet, with "Gewicht und Notiz" open. */
const controls = (form: Locator): ReadonlyArray<Locator> => [
  form.getByRole('button', { name: 'Anderes Fach' }),
  ...['Klausur', 'GFS', 'Test', 'Mündlich', 'Sonstige'].map((name) =>
    form.getByRole('radio', { name }),
  ),
  form.getByRole('button', { name: datum }),
  form.getByText('Gewicht und Notiz'),
  form.getByRole('button', { name: 'Gewicht verringern' }),
  form.getByRole('button', { name: 'Gewicht erhöhen' }),
  form.getByRole('textbox', { name: 'Notiz' }),
  form.getByRole('button', { name: 'Als ausstehend eintragen' }),
  form.getByRole('button', { name: 'Abbrechen' }),
];

const themes = ['light', 'dark'] as const;

for (const [theme, size] of themes.flatMap((scheme) =>
  phones.map((screen) => [scheme, screen] as const),
)) {
  it(`reach every field of a new Note on a ${size.width} × ${size.height} phone with twice the text size in ${theme}`, async ({
    mount,
    page,
  }) => {
    await setTextSize(page, doubleTextSize);
    await onPhone(page, theme, size);
    const form = await openNewNote(page, mount(story), 'kunst');
    // Opened directly, because its summary is one of the controls under test.
    await form.locator('details').evaluate((details) => {
      if (details instanceof HTMLDetailsElement) {
        details.open = true;
      }
    });
    // The part of the screen that the bars pinned above and below leave free.
    const above = await page
      .getByRole('navigation', { name: 'Fächer dieser Seite' })
      .boundingBox();
    const below = await page.locator('[data-part="tab-bar"]').boundingBox();
    const top = (above?.y ?? 0) + (above?.height ?? 0);
    const bottom = below?.y ?? size.height;
    const handles = await Promise.all(
      controls(form).map((control) => control.elementHandle()),
    );
    // Each control in turn is scrolled to just under the bars and measured.
    const measured = await form.evaluate(
      (sheet, { elements, freeTop }) => {
        const { left, right } = sheet.getBoundingClientRect();
        const { borderLeftWidth, borderRightWidth } = getComputedStyle(sheet);
        const inner = {
          left: left + Number.parseFloat(borderLeftWidth),
          right: right - Number.parseFloat(borderRightWidth),
        };
        return elements.map((element) => {
          if (element === null) {
            return null;
          }
          scrollBy({
            behavior: 'instant',
            top: element.getBoundingClientRect().top - freeTop,
          });
          const box = element.getBoundingClientRect();
          const words = document.createRange();
          words.selectNodeContents(element);
          const text = words.getBoundingClientRect();
          const hit = document.elementFromPoint(
            box.left + box.width / 2,
            box.top + box.height / 2,
          );
          return {
            name:
              element.getAttribute('aria-label') ??
              element.closest('label')?.textContent ??
              element.textContent ??
              '',
            box: {
              left: box.left,
              right: box.right,
              top: box.top,
              bottom: box.bottom,
            },
            sheet: inner,
            // How far its words run past its right edge, as the date's did.
            spill: text.width === 0 ? 0 : text.right - box.right,
            // A tap in its middle reaches it, not a bar or a neighbour lying over it.
            reached: hit !== null && (element === hit || element.contains(hit)),
          };
        });
      },
      { elements: handles, freeTop: top },
    );
    expect(measured).not.toContain(null);
    for (const control of measured) {
      const name = control?.name ?? '';
      const { box, sheet } = control ?? {
        box: { left: 0, right: 0, top: 0, bottom: 0 },
        sheet: { left: 0, right: 0 },
      };
      expect.soft(box.left, `${name} left`).toBeGreaterThanOrEqual(sheet.left);
      expect.soft(box.right, `${name} right`).toBeLessThanOrEqual(sheet.right);
      expect
        .soft(box.top, `${name} top`)
        .toBeGreaterThanOrEqual(top - subpixel);
      expect
        .soft(box.bottom, `${name} bottom`)
        .toBeLessThanOrEqual(bottom + subpixel);
      expect.soft(control?.spill, `${name} words`).toBeLessThanOrEqual(0);
      expect.soft(control?.reached, `${name} reached`).toBe(true);
    }
    // The last Leistungsart is the one that ran off the sheet before.
    const sonstige = form.getByRole('radio', { name: 'Sonstige' });
    await sonstige.evaluate(
      (element, freeTop) =>
        scrollBy({
          behavior: 'instant',
          top: element.getBoundingClientRect().top - freeTop,
        }),
      top,
    );
    const box = await sonstige.boundingBox();
    await page.mouse.click(
      (box?.x ?? 0) + (box?.width ?? 0) / 2,
      (box?.y ?? 0) + (box?.height ?? 0) / 2,
    );
    await expect(sonstige).toBeChecked();
  });
}

for (const theme of themes) {
  it(`turn the calendar of a new Note to the next month on a small phone with twice the text size in ${theme}`, async ({
    mount,
    page,
  }) => {
    await setTextSize(page, doubleTextSize);
    await onPhone(page, theme);
    const form = await openNewNote(page, mount(story), 'kunst');
    await form.getByRole('button', { name: datum }).click();
    const calendar = form.getByRole('dialog', { name: 'Datum wählen' });
    // Taps in the middle of a button, as a finger does, wherever the page has scrolled to.
    const tap = async (control: Locator) => {
      await control.scrollIntoViewIfNeeded();
      // Sideways the page stays where it starts.
      await page.evaluate(() => scrollTo({ behavior: 'instant', left: 0 }));
      const box = await control.boundingBox();
      const x = (box?.x ?? 0) + (box?.width ?? 0) / 2;
      expect(x, 'within the screen').toBeLessThan(phone.width);
      await page.mouse.click(x, (box?.y ?? 0) + (box?.height ?? 0) / 2);
    };
    await tap(calendar.getByRole('button', { name: 'Nächster Monat' }));
    await expect(calendar.getByText('Dezember 2026')).toBeVisible();
    await tap(calendar.locator('[data-date="2026-12-03"]'));
    await expect(form.getByRole('button', { name: datum })).toContainText(
      '03.12.',
    );
  });
}

/** The size of a day in the calendar at the normal text size, which large text never makes smaller. */
const normalDayPixels = 14.5;
/** A new Note is dated the story's today, 26.11.2026, so its calendar opens on November. */
const daysInNovember = 30;

for (const theme of themes) {
  it(`read and tap every day of the calendar on a small phone with twice the text size in ${theme}`, async ({
    mount,
    page,
  }) => {
    await setTextSize(page, doubleTextSize);
    await onPhone(page, theme);
    const form = await openNewNote(page, mount(story), 'kunst');
    await form.getByRole('button', { name: datum }).click();
    const calendar = form.getByRole('dialog', { name: 'Datum wählen' });
    await calendar.scrollIntoViewIfNeeded();
    await page.evaluate(() => scrollTo({ behavior: 'instant', left: 0 }));
    // Each day or weekday with the box it has, the box its words take, and what a tap in its middle reaches.
    const measure = (cells: ReadonlyArray<Element>) =>
      cells.map((cell) => {
        const box = cell.getBoundingClientRect();
        const words = document.createRange();
        words.selectNodeContents(cell);
        const text = words.getBoundingClientRect();
        const hit = document.elementFromPoint(
          box.left + box.width / 2,
          box.top + box.height / 2,
        );
        return {
          name: cell.textContent ?? '',
          box: { left: box.left, right: box.right },
          text: { left: text.left, right: text.right },
          pixels: Number.parseFloat(getComputedStyle(cell).fontSize),
          reached: hit !== null && (hit === cell || cell.contains(hit)),
        };
      });
    const days = await calendar.locator('[data-date]').evaluateAll(measure);
    const weekdays = await calendar
      .locator('span[aria-hidden="true"]')
      .evaluateAll(measure);
    expect(days).toHaveLength(daysInNovember);
    for (const cell of [...days, ...weekdays]) {
      // Its words stay inside its own column, so they don't run into the next.
      expect
        .soft(cell.text.left, `${cell.name} left`)
        .toBeGreaterThanOrEqual(cell.box.left);
      expect
        .soft(cell.text.right, `${cell.name} right`)
        .toBeLessThanOrEqual(cell.box.right);
      expect
        .soft(cell.box.right, `${cell.name} on the screen`)
        .toBeLessThanOrEqual(phone.width);
    }
    for (const day of days) {
      expect
        .soft(day.pixels, `${day.name} size`)
        .toBeGreaterThan(normalDayPixels);
      expect.soft(day.reached, `${day.name} reached`).toBe(true);
    }
    await calendar.locator('[data-date="2026-11-12"]').click();
    await expect(form.getByRole('button', { name: datum })).toContainText(
      '12.11.',
    );
  });
}

it('keep the buttons of a new Note pinned on a small phone at the normal text size', async ({
  mount,
  page,
}) => {
  await setTextSize(page, normalTextSize);
  await onPhone(page, 'light');
  // Many Noten follow its sheet, so the page can scroll it under the tab bar.
  const form = await openNewNote(page, mount(story), 'nwt');
  const above = await page
    .getByRole('navigation', { name: 'Fächer dieser Seite' })
    .boundingBox();
  const top = (above?.y ?? 0) + (above?.height ?? 0);
  // The sheet's top just under the bars, so the rest runs on behind the tab bar.
  await form.evaluate(
    (element, freeTop) =>
      scrollBy({
        behavior: 'instant',
        top: element.getBoundingClientRect().top - freeTop,
      }),
    top,
  );
  const below = await page.locator('[data-part="tab-bar"]').boundingBox();
  const sheet = await form.boundingBox();
  expect((sheet?.y ?? 0) + (sheet?.height ?? 0)).toBeGreaterThan(below?.y ?? 0);
  const submit = await form
    .getByRole('button', { name: 'Als ausstehend eintragen' })
    .boundingBox();
  expect(submit?.y).toBeGreaterThan(top);
  expect((submit?.y ?? 0) + (submit?.height ?? 0)).toBeLessThanOrEqual(
    below?.y ?? 0,
  );
});
