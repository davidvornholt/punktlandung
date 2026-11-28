import { expect, test as it } from '@playwright/test';

/**
 * How the canvas of the Übersicht's hero draws its dots. How a dot moves
 * over time is tested without the page, in hero-dots-model.test.ts.
 */
const story = 'features/noten/ui/overview-hero/Verlauf';

const opaque = 255;
const phone = { width: 390, height: 844 } as const;
/** A canvas that has been given its size. */
const sized = /\d/u;
/** The second and third Note, as `slice` takes them. */
const arrivedThird = 3;

type Centre = {
  readonly fach: string | null;
  readonly away: boolean;
  /** How strongly the canvas shows the dot at the centre of its circle, from 0 to 255. */
  readonly alpha: number;
};

/**
 * Which canvas is read: the one seen `now`; with `keep`, the one seen in the
 * second frame after the Verlauf's day next changes is kept, and nothing is
 * read; `kept` reads that one, if it has been kept yet.
 */
type Moment = 'now' | 'keep' | 'kept';

/** Tells how the canvas shows each dot at the centre of its circle, read where the circle is now. */
const centres = (root: Element, moment: Moment): Promise<Array<Centre>> => {
  const canvas = root.querySelector('canvas');
  const kept = root as Element & { kept?: ImageData };
  const read = (image: ImageData | undefined): Array<Centre> => {
    if (canvas === null || image === undefined) {
      return [];
    }
    const box = canvas.getBoundingClientRect();
    return [...root.querySelectorAll('[data-part="hero-dots"] > circle')].map(
      (circle) => {
        const at = circle.getBoundingClientRect();
        const x = Math.floor(
          ((at.left + at.width / 2 - box.left) * canvas.width) / box.width,
        );
        const y = Math.floor(
          ((at.top + at.height / 2 - box.top) * canvas.height) / box.height,
        );
        const channels = 4;
        return {
          fach: circle.getAttribute('data-fach'),
          away: circle.hasAttribute('data-away'),
          alpha:
            image.data[(y * image.width + x) * channels + channels - 1] ?? 0,
        };
      },
    );
  };
  const snapshot = () =>
    canvas?.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height);
  if (moment === 'now') {
    return Promise.resolve(read(snapshot()));
  }
  if (moment === 'kept') {
    return Promise.resolve(read(kept.kept));
  }
  kept.kept = undefined;
  root.querySelector('input[type="range"]')?.addEventListener(
    'input',
    () =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          kept.kept = snapshot();
        }),
      ),
    { once: true },
  );
  return Promise.resolve([]);
};

/** The moments, typed as such, for `evaluate` to pass on. */
const at = {
  now: 'now',
  keep: 'keep',
  kept: 'kept',
} as const satisfies Record<Moment, Moment>;

/** Reads the canvas kept after the day changed, once it has been kept. */
const keptOf = async (read: () => Promise<ReadonlyArray<Centre>>) => {
  await expect.poll(async () => (await read()).length).toBeGreaterThan(0);
  return read();
};

const shown = (all: ReadonlyArray<Centre>) => all.filter((dot) => !dot.away);

it('zeichnet jeden Punkt dort, wo man auf ihn zeigen kann', async ({
  mount,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const component = await mount(story);

  await expect
    .poll(async () =>
      shown(await component.evaluate(centres, at.now)).map((dot) => dot.alpha),
    )
    .toEqual(Array.from({ length: 12 }, () => opaque));
});

it('lässt die Noten der anderen Fächer zurücktreten, während auf einen Punkt gezeigt wird', async ({
  mount,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const component = await mount(story);
  const deutsch = component.locator(
    '[data-part="hero-dot"][data-fach="deutsch"]',
  );

  await deutsch.last().hover();
  await expect
    .poll(async () => {
      const dots = shown(await component.evaluate(centres, at.now));
      const others = dots.filter((dot) => dot.fach !== 'deutsch');
      return {
        deutsch: dots.every(
          (dot) => dot.fach !== 'deutsch' || dot.alpha === opaque,
        ),
        others:
          others.length > 0 &&
          others.every((dot) => dot.alpha > 0 && dot.alpha < opaque / 2),
      };
    })
    .toEqual({ deutsch: true, others: true });
});

it('lässt einen Punkt nicht weiter landen, wenn die Bewegung mitten im Landen abgeschaltet wird', async ({
  mount,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const component = await mount(story);
  const slider = component.getByRole('slider');

  await slider.focus();
  await page.keyboard.press('Home');
  await expect(slider).toHaveValue('0');
  // With motion, the first Note is still on its way in the second frame after it arrives.
  await component.evaluate(centres, at.keep);
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(async () => (await component.evaluate(centres, at.now))[0]?.alpha)
    .toBe(opaque);
  expect(
    (await keptOf(() => component.evaluate(centres, at.kept)))[0]?.alpha,
  ).toBeLessThan(opaque);

  // The second Note is still landing when motion is turned off: it is put at its place at once, as the third is.
  await page.keyboard.press('ArrowRight');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await component.evaluate(centres, at.keep);
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveValue('3');
  expect(
    (await keptOf(() => component.evaluate(centres, at.kept)))
      .slice(1, arrivedThird)
      .map((dot) => dot.alpha),
  ).toEqual([opaque, opaque]);
});

it('lässt die Seite auf dem Telefon nicht zur Seite rollen', async ({
  mount,
  page,
}) => {
  await page.setViewportSize(phone);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const component = await mount(story);

  await expect(component.locator('canvas')).toHaveAttribute('width', sized);
  expect(
    await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    })),
  ).toEqual({ scroll: phone.width, client: phone.width });
});

it('zeigt Hilfstechnik nur das Bild der Figur, nicht die Leinwand darüber', async ({
  mount,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const component = await mount(story);

  await expect(component.getByRole('img')).toHaveCount(1);
  expect(
    await component
      .locator('canvas')
      .evaluate((canvas) => canvas.closest('[aria-hidden="true"]') !== null),
  ).toBe(true);
});
