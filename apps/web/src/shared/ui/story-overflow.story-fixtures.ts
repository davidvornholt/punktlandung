type Gallery = { mount: (story: { story: string }) => Promise<unknown> };

/**
 * Runs inside the gallery: draws a story and returns the text that lies
 * beyond the edge of the screen or beyond its own box, as the story opens and
 * again after each button that opens something. The function is sent to the
 * page as text, so it can use nothing from outside itself.
 */
export const findOverflow = async (
  story: string,
): Promise<ReadonlyArray<string>> => {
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

  const scrolls = (box: Element): boolean =>
    ['auto', 'scroll'].includes(getComputedStyle(box).overflowX);

  /** Text that ends in "…" or is for screen readers only is meant to be longer than its box. */
  const isMeantToRunOn = (box: Element): boolean => {
    const { overflowX, textOverflow } = getComputedStyle(box);
    return (
      overflowX !== 'visible' &&
      (textOverflow === 'ellipsis' || box.clientWidth <= 1)
    );
  };

  const isShown = (element: Element): boolean =>
    !['SCRIPT', 'STYLE', 'OPTION'].includes(element.tagName) &&
    element.checkVisibility({
      opacityProperty: true,
      visibilityProperty: true,
    });

  /** How far the text runs over a side of the block it is set in. */
  const spill = (element: Element, text: DOMRect): number => {
    const block =
      ancestors(element).find(
        (box) => getComputedStyle(box).display !== 'inline',
      ) ?? element;
    const { left, right } = block.getBoundingClientRect();
    return scrolls(block) ? 0 : Math.max(left - text.left, text.right - right);
  };

  const problemOf = (node: Node): string | null => {
    const element = node.parentElement;
    const words = node.textContent?.trim() ?? '';
    if (
      element === null ||
      words === '' ||
      !isShown(element) ||
      ancestors(element).some(isMeantToRunOn)
    ) {
      return null;
    }
    const range = document.createRange();
    range.selectNodeContents(node);
    const text = range.getBoundingClientRect();
    if (
      (text.left < -subpixel || text.right > page.clientWidth + subpixel) &&
      !ancestors(element).some(scrolls)
    ) {
      return `"${words}" is off the screen`;
    }
    // A figure sets its text where it wants it, beside its shapes and not in a box.
    const size = Number.parseFloat(getComputedStyle(element).fontSize);
    return !(element instanceof SVGElement) &&
      spill(element, text) > size * tolerance
      ? `"${words}" leaves its box`
      : null;
  };

  const problems = (): ReadonlyArray<string> => {
    const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    const found =
      page.scrollWidth > page.clientWidth
        ? [`the page is ${page.scrollWidth} pixels wide`]
        : [];
    while (walker.nextNode() !== null) {
      found.push(problemOf(walker.currentNode) ?? '');
    }
    return found.filter((problem) => problem !== '');
  };

  /** What is wrong and stays wrong once everything has found its place. */
  const settledProblems = async (): Promise<ReadonlyArray<string>> => {
    await nextPaint();
    if (problems().length > 0) {
      await new Promise((resolve) => setTimeout(resolve, settleMs));
    }
    return problems();
  };

  const { mount } = globalThis as unknown as Gallery;
  const failure = await mount({ story }).then(() => null, String);
  if (failure !== null) {
    return [`cannot be drawn without props: ${failure}`];
  }
  const closed = await settledProblems();
  const openers = document.querySelectorAll<HTMLElement>(
    'summary, button[aria-expanded="false"], button[aria-haspopup]',
  );
  // Opening one can close the one before it, so each is measured as it opens.
  return [...openers].reduce(async (before, opener) => {
    const earlier = await before;
    opener.click();
    return [...earlier, ...(await settledProblems())];
  }, Promise.resolve(closed));
};
