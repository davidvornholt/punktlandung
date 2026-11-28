import type * as playwright from '@playwright/test';
import { expect } from '@playwright/test';

export const normalTextSize = 16;
export const doubleTextSize = 32;

/** The session each page's text size is set through: detaching it would set the text size back. */
const sessions = new WeakMap<playwright.Page, playwright.CDPSession>();

/**
 * Sets the browser's default font size, as a reader does who enlarges the
 * text. Media queries follow it as well; a style on `html` would leave them
 * at 16px, so the page would not know the screen is short for the text. The
 * story suite reuses one page, so a test that sets it resets it afterwards.
 */
export const setTextSize = async (
  page: playwright.Page,
  pixels: number,
): Promise<void> => {
  const session =
    sessions.get(page) ?? (await page.context().newCDPSession(page));
  sessions.set(page, session);
  await session.send('Page.setFontSizes', { fontSizes: { standard: pixels } });
  // The browser takes the new size a moment later.
  await expect
    .poll(() =>
      page.evaluate(() => getComputedStyle(document.documentElement).fontSize),
    )
    .toBe(`${pixels}px`);
};
