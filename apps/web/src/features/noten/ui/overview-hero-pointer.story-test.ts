import type * as playwright from '@playwright/test';
import { expect, test as it } from '@playwright/test';

/**
 * Pointing at the dots of the Übersicht's hero while they move: the canvas
 * draws them, and the circles that the pointer finds at rest lie elsewhere.
 */
const story = 'features/noten/ui/overview-hero/Verlauf';

type HeldFrames = {
  readonly step: (ms: number) => void;
  readonly thaw: () => void;
};

/**
 * Lets the page's frames come only when `step` asks for them, so a dot can
 * be held in the middle of its way; `thaw` lets them run on again.
 */
const freezeFrames = () => {
  const page = globalThis as typeof globalThis & { held?: HeldFrames };
  const real = {
    request: requestAnimationFrame.bind(globalThis),
    cancel: cancelAnimationFrame.bind(globalThis),
    now: performance.now.bind(performance),
  };
  const frameMs = 16;
  let time = real.now();
  let queue = new Map<number, FrameRequestCallback>();
  let last = 0;
  page.requestAnimationFrame = (callback) => {
    last += 1;
    queue.set(last, callback);
    return last;
  };
  page.cancelAnimationFrame = (id) => {
    queue.delete(id);
  };
  performance.now = () => time;
  Object.defineProperty(document.timeline, 'currentTime', {
    configurable: true,
    get: () => time,
  });
  page.held = {
    step: (ms) => {
      const end = time + ms;
      while (time < end) {
        time = Math.min(end, time + frameMs);
        const due = queue;
        queue = new Map();
        for (const callback of due.values()) {
          callback(time);
        }
      }
    },
    thaw: () => {
      page.requestAnimationFrame = real.request;
      page.cancelAnimationFrame = real.cancel;
      performance.now = real.now;
      Reflect.deleteProperty(document.timeline, 'currentTime');
      for (const callback of queue.values()) {
        real.request(callback);
      }
    },
  };
};

/** Where the canvas shows a dot in the column of `x`, above `below`: the middle of the topmost painted run. */
const paintedAbove = (
  root: Element,
  { x, below }: { readonly x: number; readonly below: number },
): number | null => {
  const canvas = root.querySelector('canvas');
  const image = canvas
    ?.getContext('2d')
    ?.getImageData(0, 0, canvas.width, canvas.height);
  if (canvas === null || image === undefined) {
    return null;
  }
  const box = canvas.getBoundingClientRect();
  const column = Math.floor(((x - box.left) * canvas.width) / box.width);
  const end = Math.floor(((below - box.top) * canvas.height) / box.height);
  const channels = 4;
  const painted = (row: number) =>
    (image.data[(row * image.width + column) * channels + channels - 1] ?? 0) >
    0;
  let top = 0;
  while (top < end && !painted(top)) {
    top += 1;
  }
  let bottom = top;
  while (bottom < end && painted(bottom)) {
    bottom += 1;
  }
  return top >= end
    ? null
    : box.top + (((top + bottom) / 2) * box.height) / canvas.height;
};

/** Keeps on `root` what the tooltip layer would name: the tip of what the pointer was last over. */
const listenForTips = (root: Element): void => {
  const told = root as Element & {
    tip?: string | null;
    stopTelling?: AbortController;
  };
  told.tip = null;
  told.stopTelling = new AbortController();
  document.addEventListener(
    'pointerover',
    (event) => {
      told.tip =
        event.target instanceof Element
          ? (event.target.closest('[data-tip]')?.getAttribute('data-tip') ??
            null)
          : null;
    },
    { signal: told.stopTelling.signal },
  );
};

/** A Note of the Verlauf story held part of the way down, and where it is painted then. */
type HeldLanding = {
  readonly x: number;
  readonly y: number;
  readonly tip: string | null;
  readonly fachId: string | null;
};

/**
 * Steps the Verlauf to its second Note and holds the page's frames 120 ms
 * into that Note's landing, when the dot is drawn above its place and its
 * circle is not there yet. Records the tips the page names on `component`.
 */
const holdLanding = async (
  page: playwright.Page,
  component: playwright.Locator,
): Promise<HeldLanding> => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const slider = component.getByRole('slider');
  const second = component.locator('[data-part="hero-dot"]').nth(1);
  await slider.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveValue('2');
  // Where the second Note rests once it has landed, when its circle has been put there.
  let rest = await second.boundingBox();
  await expect
    .poll(async () => {
      const was = JSON.stringify(rest);
      rest = await second.boundingBox();
      return rest !== null && JSON.stringify(rest) === was;
    })
    .toBe(true);
  const tip = await second.getAttribute('data-tip');
  const fachId = await second.getAttribute('data-fach');
  await page.keyboard.press('ArrowLeft');
  await expect(slider).toHaveValue('1');
  await component.evaluate(listenForTips);

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(freezeFrames);
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveValue('2');
  const stepMs = 120;
  await page.evaluate(
    (ms) => (globalThis as { held?: HeldFrames }).held?.step(ms),
    stepMs,
  );
  const x = (rest?.x ?? 0) + (rest?.width ?? 0) / 2;
  const y = await component.evaluate(paintedAbove, {
    x,
    below: rest?.y ?? 0,
  });
  expect(y).not.toBeNull();
  return { x, y: y ?? 0, tip, fachId };
};

/** Stops recording tips and lets the page's frames run on. */
const letGo = async (
  page: playwright.Page,
  component: playwright.Locator,
): Promise<void> => {
  await component.evaluate((root) =>
    (root as Element & { stopTelling?: AbortController }).stopTelling?.abort(),
  );
  await page.evaluate(() => (globalThis as { held?: HeldFrames }).held?.thaw());
};

const toldTip = (component: playwright.Locator) =>
  component.evaluate((root) => (root as Element & { tip?: string }).tip);

it('nennt die Note eines Punkts, auf den man zeigt, während er noch landet', async ({
  mount,
  page,
}) => {
  const component = await mount(story);
  try {
    const { x, y, tip, fachId } = await holdLanding(page, component);
    await page.mouse.move(x, y);
    await expect.poll(() => toldTip(component)).toBe(tip);
    await expect(
      component
        .locator(`[data-part="hero-dot"][data-fach="${fachId}"]`)
        .first(),
    ).toHaveAttribute('data-picked', '');

    // Straight on to the bar: the Note is no longer pointed at.
    const bar = await component
      .locator('[data-part="ruler-body"]')
      .boundingBox();
    await page.mouse.move(
      (bar?.x ?? 0) + (bar?.width ?? 0) - 2,
      (bar?.y ?? 0) + (bar?.height ?? 0) / 2,
    );
    await expect(component.locator('[data-picked]')).toHaveCount(0);
    await expect.poll(() => toldTip(component)).not.toBe(tip);
    // And back to the dot, still on its way.
    await page.mouse.move(x, y);
    await expect(
      component
        .locator(`[data-part="hero-dot"][data-fach="${fachId}"]`)
        .first(),
    ).toHaveAttribute('data-picked', '');

    // The dot lands below the pointer, which is then over no Note.
    await page.evaluate(() =>
      (globalThis as { held?: HeldFrames }).held?.thaw(),
    );
    await expect.poll(() => toldTip(component)).toBeNull();
    await expect(component.locator('[data-picked]')).toHaveCount(0);
  } finally {
    await letGo(page, component);
    await page.mouse.move(0, 0);
  }
});

it('nennt die Note eines landenden Punkts, auf dem ein Finger liegt, bis er sich hebt', async ({
  mount,
  page,
}) => {
  const component = await mount(story);
  // A finger, sent to the browser as it sends real touches: it touches down and stays still, so no move follows.
  const client = await page.context().newCDPSession(page);
  try {
    const { x, y, tip, fachId } = await holdLanding(page, component);
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: Math.round(x), y: Math.round(y) }],
    });
    await expect.poll(() => toldTip(component)).toBe(tip);
    await expect(
      component
        .locator(`[data-part="hero-dot"][data-fach="${fachId}"]`)
        .first(),
    ).toHaveAttribute('data-picked', '');

    // Lifting the finger lets the Fach go, though the dot is still on its way. A phone shows no tooltip, so none needs hiding.
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    await expect(component.locator('[data-picked]')).toHaveCount(0);
  } finally {
    await letGo(page, component);
    await client.detach();
  }
});
