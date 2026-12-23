export const W = 20, H = 12;
const DIR = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
function feed(g, random) {
  const free = [];
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (!g.body.some((p) => same(p, [x, y]))) free.push([x, y]);
  g.food = free[Math.floor(random() * free.length)];
}
export function newGame(random) {
  const g = { body: [[10, 6], [9, 6], [8, 6]], dir: [1, 0], next: [1, 0], score: 0, food: [0, 0] };
  feed(g, random);
  return g;
}
export function turn(g, key) {
  const d = DIR[key];
  if (d && !(d[0] === -g.dir[0] && d[1] === -g.dir[1])) g.next = d;
}
export function tick(g, random) {
  g.dir = g.next;
  const head = [g.body[0][0] + g.dir[0], g.body[0][1] + g.dir[1]], ate = same(head, g.food);
  if (!ate) g.body.pop();
  if (head[0] < 0 || head[1] < 0 || head[0] >= W || head[1] >= H || g.body.some((p) => same(p, head))) { if (!ate) g.body.push(g.body.at(-1)); return false; }
  g.body.unshift(head);
  if (ate) { g.score++; feed(g, random); }
  return true;
}
