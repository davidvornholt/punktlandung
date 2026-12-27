type Gallery = { mount: (story: { story: string }) => Promise<unknown> };

/**
 * Runs inside the gallery: draws every story in turn and returns the text
 * that lies beyond the edge of the screen or beyond its own box, once as the
 * story opens and once with everything opened that a button can open. One
 * call for many stories, because a test of its own for each would take most
 * of its time to start. The function is sent to the page as text, so it can
 * use nothing from outside itself.
 */
export const findOverflow = (
  stories: ReadonlyArray<string>,
): Promise<ReadonlyArray<string>> => {
  const gallery = globalThis as unknown as Gallery;
  const page = document.documentElement;
  /** Boxes are measured to fractions of a pixel. */
  const subpixel = 0.5;
  /** What a line may run over its box before it touches what stands beside it, as a part of its text size. */
  const tolerance = 0.25;
  /** Long enough for a figure that places its parts after the first paint. */
  const settleMs = 150;

  const nextPaint = (): Promise<unknown> =>
    new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });

  const ancestors = (element: Element): ReadonlyArray<Element> =>
    element.parentElement === null
      ? [element]
      : [element, ...ancestors(element.parentElement)];

  /** Text that scrolls or is cut off inside a box of its own is meant to be longer than it. */
  const isContained = (element: Element): boolean =>
    ancestors(element).some(
      (box) => getComputedStyle(box).overflowX !== 'visible',
    );

  const isShown = (element: Element): boolean =>
    !['SCRIPT', 'STYLE', 'OPTION'].includes(element.tagName) &&
    element.checkVisibility({
      opacityProperty: true,
      visibilityProperty: true,
    });

  /** How far the text runs over a side of the block it is set in. */
  const spill = (element: Element, text: DOMRect): number => {
    const block = ancestors(element).find(
      (box) => getComputedStyle(box).display !== 'inline',
    );
    const { left, right } = (block ?? element).getBoundingClientRect();
    return Math.max(left - text.left, text.right - right);
  };

  const problemOf = (node: Node): string | null => {
    const element = node.parentElement;
    const words = node.textContent?.trim() ?? '';
    if (element === null || words === '' || !isShown(element)) {
      return null;
    }
    const range = document.createRange();
    range.selectNodeContents(node);
    const text = range.getBoundingClientRect();
    // Text for screen readers only is one pixel wide.
    if (text.width <= 1 || isContained(element)) {
      return null;
    }
    if (text.left < -subpixel || text.right > page.clientWidth + subpixel) {
      return `"${words}" is off the screen`;
    }
    // A figure sets its text where it wants it, beside its shapes and not in a box.
    if (element instanceof SVGElement) {
      return null;
    }
    const size = Number.parseFloat(getComputedStyle(element).fontSize);
    return spill(element, text) > size * tolerance
      ? `"${words}" leaves its box`
      : null;
  };

  const problems = (): ReadonlyArray<string> => {
    const { body } = document;
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    const found = new Set<string>();
    while (walker.nextNode() !== null) {
      const problem = problemOf(walker.currentNode);
      if (problem !== null) {
        found.add(problem);
      }
    }
    if (page.scrollWidth > page.clientWidth) {
      found.add(`the page is ${page.scrollWidth} pixels wide`);
    }
    return [...found];
  };

  /** What is wrong and stays wrong once everything has found its place. */
  const settledProblems = async (): Promise<ReadonlyArray<string>> => {
    await nextPaint();
    if (problems().length === 0) {
      return [];
    }
    await new Promise((resolve) => setTimeout(resolve, settleMs));
    return problems();
  };

  const check = async (story: string): Promise<ReadonlyArray<string>> => {
    const failure = await gallery.mount({ story }).then(() => null, String);
    if (failure !== null) {
      return [`${story}: cannot be drawn without props: ${failure}`];
    }
    // The fallback font is narrower, so it would fit where the real one doesn't.
    await document.fonts.ready;
    const closed = await settledProblems();
    const openers = document.querySelectorAll<HTMLElement>(
      'summary, button[aria-expanded="false"], button[aria-haspopup]',
    );
    for (const opener of openers) {
      opener.click();
    }
    const opened = openers.length === 0 ? [] : await settledProblems();
    return [...new Set([...closed, ...opened])].map(
      (problem) => `${story}: ${problem}`,
    );
  };

  return stories.reduce<Promise<ReadonlyArray<string>>>(
    async (before, story) => [...(await before), ...(await check(story))],
    Promise.resolve([]),
  );
};
