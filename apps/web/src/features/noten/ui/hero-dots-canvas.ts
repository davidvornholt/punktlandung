import type { SeenDot } from './hero-dots-model.ts';

/**
 * Draws the dots of the hero on a canvas laid over the figure. The circles
 * React draws stay in the figure, unseen, so that pointing at a dot picks out
 * its Fach and names it; their colours come from the stylesheet, which the
 * legend shares, and are read from them.
 */

/** A ring is drawn with a thick line; its radius is drawn in, so it takes the room of its dot. */
const ringInset = 0.75;
/** Room around the figure that a dot near its edge, or a leaning bar, may reach into. */
const margin = 32;
/** Degrees in half a turn, which is π in radians. */
const halfTurn = 180;
/** Below this, a dot is seen through: its fill stops where its line begins, as an SVG circle with opacity is drawn. */
const opaque = 0.999;

/** How one kind of dot is drawn. */
export type DotLook = {
  readonly fill: string;
  readonly stroke: string;
  readonly lineWidth: number;
  readonly ring: boolean;
};

/** How far the bar leans, and about which point. */
export type Lean = {
  readonly degrees: number;
  readonly x: number;
  readonly y: number;
};

const lookOf = (circle: Element): DotLook => {
  const style = getComputedStyle(circle);
  return {
    fill: style.fill,
    stroke: style.stroke,
    lineWidth: Number.parseFloat(style.strokeWidth) || 0,
    ring: circle.hasAttribute('data-ring'),
  };
};

/**
 * Reads how each dot is drawn from its circle. Circles of the same kind look
 * the same, so only the first of each kind is read.
 */
export const readLooks = (
  circles: HTMLCollection,
  kinds: ReadonlyArray<string>,
): ReadonlyArray<DotLook | undefined> => {
  const byKind = new Map<string, DotLook>();
  return kinds.map((kind, index) => {
    const circle = circles[index];
    const look =
      byKind.get(kind) ?? (circle === undefined ? undefined : lookOf(circle));
    if (look !== undefined) {
      byKind.set(kind, look);
    }
    return look;
  });
};

/** The radius a dot's circle is drawn with: a ring's is drawn in by half its line. */
export const drawnRadius = (r: number, ring: boolean): number =>
  ring ? Math.max(1, r - ringInset) : r;

/** Gives the canvas the figure's size, plus its margin, in device pixels. */
export const fitCanvas = (
  canvas: HTMLCanvasElement,
  { width, height }: { readonly width: number; readonly height: number },
): void => {
  const ratio = devicePixelRatio;
  const pixelWidth = Math.round((width + 2 * margin) * ratio);
  const pixelHeight = Math.round((height + 2 * margin) * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    canvas.style.left = `${-margin}px`;
    canvas.style.top = `${-margin}px`;
    canvas.style.width = `${width + 2 * margin}px`;
    canvas.style.height = `${height + 2 * margin}px`;
  }
};

/** Draws `dots` as they are seen, on a bar that leans as `lean` says, on a canvas fitted to the figure. */
export const drawDots = (
  canvas: HTMLCanvasElement,
  dots: ReadonlyArray<SeenDot>,
  looks: ReadonlyArray<DotLook | undefined>,
  lean: Lean | null,
): void => {
  const context = canvas.getContext('2d');
  if (context === null) {
    return;
  }
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  const ratio = devicePixelRatio;
  context.setTransform(ratio, 0, 0, ratio, margin * ratio, margin * ratio);
  if (lean !== null) {
    context.translate(lean.x, lean.y);
    context.rotate((lean.degrees * Math.PI) / halfTurn);
    context.translate(-lean.x, -lean.y);
  }
  dots.forEach((dot, index) => {
    const look = looks[index];
    if (look === undefined || dot.alpha <= 0 || dot.r <= 0) {
      return;
    }
    const r = drawnRadius(dot.r, look.ring);
    const line = look.lineWidth;
    context.globalAlpha = Math.min(1, dot.alpha);
    context.fillStyle = look.fill;
    context.beginPath();
    context.arc(
      dot.x,
      dot.y,
      dot.alpha < opaque ? Math.max(0, r - line / 2) : r,
      0,
      2 * Math.PI,
    );
    context.fill();
    if (line > 0) {
      context.strokeStyle = look.stroke;
      context.lineWidth = line;
      context.beginPath();
      context.arc(dot.x, dot.y, r, 0, 2 * Math.PI);
      context.stroke();
    }
  });
  context.globalAlpha = 1;
};
