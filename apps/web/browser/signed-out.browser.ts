import { scanWcag22AaViolations } from '@davidvornholt/browser-testing/axe';
import type * as playwright from '@playwright/test';
import { expect, test } from '@playwright/test';
import { appOrigin } from './addresses.ts';

/**
 * Die Anmeldung läuft nur über GitHub-OAuth, daher erreichen die Journeys
 * (noch) keine angemeldeten Seiten; siehe "Known gaps" in AGENTS.md.
 */

/** Hell und dunkel sind zwei Farbsätze mit eigenen Kontrasten, also wird jede Seite in beiden geprüft. */
const scanInBothColorSchemes = async (page: playwright.Page) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    expect(await scanWcag22AaViolations(page)).toEqual([]);
  }
};

test('Ohne Anmeldung führt die Startseite zur Anmeldung, die zu GitHub weiterleitet', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page).toHaveURL('/anmelden');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Punktlandung' }),
  ).toBeVisible();
  await scanInBothColorSchemes(page);

  // GitHub selbst bleibt außen vor: Die Journey hält die Weiterleitung an und
  // prüft, dass Better Auth sie für diese App und ihren Callback ausgestellt hat.
  const authorize = page.waitForRequest('https://github.com/login/oauth/**');
  await page.route('https://github.com/**', (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.getByRole('button', { name: 'Mit GitHub anmelden' }).click();
  const url = new URL((await authorize).url());
  expect(url.searchParams.get('client_id')).toBe('browser-journeys-client-id');
  expect(url.searchParams.get('redirect_uri')).toBe(
    `${appOrigin}/api/auth/callback/github`,
  );
  expect(url.searchParams.get('state')).not.toBeNull();
});

test('Eine unbekannte Adresse zeigt ohne Anmeldung eine eigene Seite', async ({
  page,
}) => {
  await page.goto('/gibt-es-nicht');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Diese Seite gibt es nicht' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Zur Übersicht' })).toBeVisible();
  await scanInBothColorSchemes(page);
});
