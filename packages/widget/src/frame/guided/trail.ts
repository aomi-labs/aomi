import type { Layer, View } from "./canvas";
import { mix, paintPearl } from "./pearl";
import { ball, circle, css, cut, smooth, stroke, TAU, WHITE } from "./paint";

/** One turn of the thread. */
const TURN = 30;
/** Past this the thread stops winding, so a very long wait never fills the
 * page with lines. */
const LONGEST = 240;

export type Mark = { id: string; at: number; failed: boolean };

/** Finished steps in the order they came, each at its own second. Steps that
 * finish together move just far enough along the thread not to overlap. */
export function spread(marks: readonly Mark[], gap: number): Mark[] {
  let last = -Infinity;
  return marks.map((mark) => {
    last = Math.max(Math.min(mark.at, LONGEST), last + gap);
    return { ...mark, at: last };
  });
}

export type Trail = {
  /** Seconds since the question went out. */
  seconds: () => number;
  marks: readonly Mark[];
  /** The words the pearl stands beside. */
  beside?: () => Element | null | undefined;
  /** From 0, close to a few words, to 1, in its own place. It never goes back,
   * so closing a step does not pull the pearl. */
  settled: number;
  /** Carried from frame to frame. */
  tip: number;
  grown: Map<string, number>;
};

/** A thread winds round the pearl for as long as the question is out. It has
 * no end, so it never says how much is left. Each finished step is a small
 * pearl on the thread, or an empty ring if the step failed. */
export const waitingTrail = (trail: Trail): Layer => ({
  kind: "wait",
  rest: ({ width, height, rem, box }, room) => {
    const narrow = width <= 1100;
    const full = narrow
      ? Math.min(room.height * 0.3, height * 0.1, width * 0.17)
      : Math.min(room.height * 0.25, height * 0.17, room.width * 0.24);
    // It grows with every step that is done, not towards a known total.
    const found = trail.marks.filter(({ failed }) => !failed).length;
    const r = full * (0.72 + 0.28 * (1 - Math.exp(-found / 2)));
    let x = room.x + room.width / 2;
    let y = room.y + room.height / 2;
    const beside = trail.beside?.();
    const words = beside && box(beside);
    // In two columns it starts near the first words and level with them, and
    // moves to the middle of its room as the trace grows down.
    if (words && words.x + words.width <= room.x + 1) {
      trail.settled = Math.max(
        trail.settled,
        smooth((words.height / rem - 11) / 13),
      );
      const level = words.y + Math.max(words.height / 2, r * 1.1);
      x = mix(room.x + r * 1.5, x, trail.settled);
      y = mix(Math.min(level, y), y, trail.settled);
    }
    return { x, y, r, turn: 0 };
  },
  draw(view, room, shown) {
    const { context, pearl, ease, still, rem } = view;
    if (pearl.r < 2) return;
    // They shrink with the large pearl when it leaves.
    const size = Math.min((6.2 * rem) / 16, pearl.r * 0.12);
    const marks = spread(
      trail.marks,
      ((2.5 * size) / (pearl.r * 1.25) / TAU) * TURN,
    );
    const end = Math.max(
      Math.min(trail.seconds(), LONGEST),
      marks.at(-1)?.at ?? 0,
    );
    trail.tip = still ? end : mix(trail.tip, end, ease(3.4));
    const { tip } = trail;
    if (tip < 0.05) return;

    const at = place(view, tip, Math.min(room.width, room.height) / 2 - 8);
    const steps = Math.max(24, Math.ceil(tip * 3));
    for (let i = 0; i < steps; i += 6) {
      context.beginPath();
      for (let j = i; j <= Math.min(steps, i + 6); j++)
        context.lineTo(...at((tip * j) / steps));
      stroke(context, shown * (0.5 + (0.5 * i) / steps), (1.6 * rem) / 16);
    }
    circle(context, ...at(tip), (2.6 * rem) / 16);
    context.fillStyle = css(WHITE, shown);
    context.fill();
    cut(context, pearl.x, pearl.y, pearl.r);

    for (const mark of marks) {
      if (mark.at > tip + 0.05) continue;
      // It opens where it belongs. It never travels there.
      const grown = still
        ? 1
        : Math.min(1, (trail.grown.get(mark.id) ?? 0) + ease(1.25));
      trail.grown.set(mark.id, grown);
      const open = 1 - (1 - grown) ** 3;
      const radius = size * mix(0.3, 1, open);
      const [x, y] = at(Math.min(mark.at, tip));
      if (grown < 1) glow(view, x, y, size * mix(1.2, 3.2, open), 1 - grown);
      context.globalAlpha = shown * smooth(grown * 3);
      if (mark.failed) {
        cut(context, x, y, radius);
        circle(context, x, y, radius);
        stroke(context, 1, (1.6 * rem) / 16);
      } else ball(context, paintPearl(), x, y, radius);
      context.globalAlpha = 1;
    }
  },
});

/** A point on the thread at a second. The turns move closer as they add up. */
function place({ pearl }: View, tip: number, room: number) {
  const apart = Math.min(
    0.19,
    Math.max(0.004, (room / pearl.r - 1.3) / Math.max(1, tip / TURN)),
  );
  return (second: number): [number, number] => {
    const angle = (second / TURN) * TAU - Math.PI / 2;
    const reach = pearl.r * (1.22 + (apart * second) / TURN);
    return [
      pearl.x + reach * Math.cos(angle),
      pearl.y + reach * Math.sin(angle),
    ];
  };
}

/** The light that goes out as a new pearl settles. */
function glow(
  { context }: View,
  x: number,
  y: number,
  radius: number,
  left: number,
) {
  const light = context.createRadialGradient(x, y, 0, x, y, radius);
  light.addColorStop(0, css(WHITE, 0.42 * left ** 1.5));
  light.addColorStop(0.5, css(WHITE, 0.14 * left ** 1.5));
  light.addColorStop(1, css(WHITE, 0));
  context.fillStyle = light;
  circle(context, x, y, radius);
  context.fill();
}
