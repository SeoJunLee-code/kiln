// Writes this demo's pictures, from nothing but the shapes below: node proof/demos/waypoints/art.ts
import { writeFileSync } from 'node:fs';
const to = (f: string, w: number, h: number, body: string): void => writeFileSync(new URL(f, import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>\n`);
const ring = (x: number, y: number, r: number, fill: string): string => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;

to('tree.svg', 200, 300, `<path d="M88 300 L92 180 H108 L112 300Z" fill="#6b4a32"/>${[[100, 70, 60], [58, 118, 52], [142, 118, 52], [100, 140, 58]].map(([x, y, r]) => ring(x, y, r, '#3f8f54')).join('')}${ring(80, 62, 26, '#66b574')}${ring(48, 108, 18, '#66b574')}`);
to('poster.svg', 200, 280, `<rect width="200" height="280" fill="#f6e7c8"/>${ring(100, 104, 58, '#e4572e')}<path d="M0 216 L62 138 L104 190 L146 146 L200 214 V280 H0Z" fill="#17495f"/><path d="M0 236 Q50 220 100 236 T200 236 V280 H0Z" fill="#76b7c4"/><rect x="6" y="6" width="188" height="268" fill="none" stroke="#17495f" stroke-width="6"/>`);
