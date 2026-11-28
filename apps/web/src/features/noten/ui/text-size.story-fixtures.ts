import type * as playwright from '@playwright/test';

export const normalTextSize = 16;
export const doubleTextSize = 32;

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
  const session = await page.context().newCDPSession(page);
  await session.send('Page.setFontSizes', { fontSizes: { standard: pixels } });
  await session.detach();
};
