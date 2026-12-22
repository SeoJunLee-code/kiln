// The game scene around a finished object: a person walks in from the left, the object stands in the
// way, and the goal is behind it. y grows downward in a Kiln scene, so the object's top is at -height.

/** A length as the scene writes it: the engine keeps 1/65536, so five decimals lose nothing that matters. */
const n = (v: number): string => String(Number(v.toFixed(5)) + 0);

export interface SceneText { text: string; ticks: number }

/** `size`: the object's box (width, height, depth), standing on the floor with its middle at x = z = 0. */
export function sceneText(file: string, size: readonly number[]): SceneText {
  const [w, h, d] = size;
  const body = 0.6, tall = 1.7;
  // The person starts level with the object's near edge: `right` alone runs into it, two steps aside goes round it.
  const z = d / 2 - Math.min(d / 2, body / 2), start = -w / 2 - 1.5 - body, goal = w / 2 + 1.5;
  const way = goal - start + 2 * body + 1;
  // A person walks 4 m/s; past a big object, fast enough that the way round takes about six seconds.
  const speed = Math.max(4, Math.ceil(way / 6));
  const ticks = Math.min(1800, Math.max(600, Math.ceil((way / speed) * 60 / 60) * 60 * 3));
  const left = start - 2, right = goal + 3, near = d / 2 + 3, far = -d / 2 - 3;
  const look = Math.max(4, Math.max(w, h, d) * 1.1);
  const text = `# Walk round the object to the green goal. Keys: left, right, up, down.
world hz=60 gravity=0,30

entity player
  pos ${n(start)} ${n(-tall)} ${n(z - body / 2)}
  box ${n(body)} ${n(tall)} ${n(body)}
  vel
  body
  ctrl ${speed} 0 xz
  sprite @ dodgerblue

entity view
  pos 0 ${n(-h / 2)} 0
  eye 0 ${n(-look * 0.6)} ${n(d / 2 + look)}

entity floor
  pos ${n(left)} 0 ${n(far)}
  box ${n(right - left)} 1 ${n(near - far)}
  solid
  sprite color=dimgray

entity object
  pos ${n(-w / 2)} ${n(-h)} ${n(-d / 2)}
  box ${n(w)} ${n(h)} ${n(d)}
  solid
  sprite mesh=${file}

entity goal
  pos ${n(goal)} -1 ${n(z - 0.5)}
  box 1 1 1
  sprite color=limegreen

expect reach player goal by ${ticks}
`;
  return { text, ticks };
}
