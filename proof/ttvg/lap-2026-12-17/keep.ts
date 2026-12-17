// Minimal repro: a string field with spaces (race.times, set by the engine) does not survive `keep`.
import { parseScene, kept, take } from '../../../src/scene.ts';
const A = parseScene('world hz=60\nentity race\n  race laps=3\n  keep race\n', 'a.kiln').world;
const id = A.ids.get('race')!;
const r = A.get(id, 'race')!;
r.times = '10.7 10.1 10.0'; r.call = ''; r.over = 1;
const text = kept(A);
console.log('handed over:\n' + text);
const B = parseScene('world hz=60\nentity race\n  race laps=3\n  keep race\n', 'b.kiln').world;
take(B, text);
console.log('arrived times =', JSON.stringify(B.get(B.ids.get('race')!, 'race')!.times));
