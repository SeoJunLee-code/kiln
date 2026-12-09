/**
 * What every reader of another engine's project builds and the one writer turns into a Kiln game
 * (docs/IMPORT.md). Geometry is already in Kiln's units: 1 = one cell, y grows down, a box is its
 * corner with the smallest x and y and its size. Readers convert their own units and axes.
 */

/** moved: same meaning in Kiln. close: moved, not the same (why says how). lost: no Kiln match. */
export type Status = 'moved' | 'close' | 'lost';

/** One line of the report: a node, or one property of it. */
export interface Note {
  node: string;    // path in the source scene, e.g. Main/Player/Sprite2D
  what: string;    // the node's type, or the property's name
  status: Status;
  why?: string;
}

export interface Box { x: number; y: number; w: number; h: number; z?: number; d?: number }

export interface Tiles {
  size: number;                    // cell size in units
  rows: string[];                  // one character per cell, '.' empty
  solid: string;                   // characters that block
  paint: Record<string, string>;   // character -> image file name (an IrAsset name) or CSS color
}

export interface IrEntity {
  name: string;                    // wanted; the writer makes it legal and unique
  from: string;                    // where it came from, for the comment above it
  at: { x: number; y: number; z?: number };   // corner, when there is no box
  box?: Box;
  outline?: { round: true } | { poly: number[] };   // poly: absolute x,y pairs, inside the box
  kind: 'none' | 'solid' | 'mover' | 'falling';
  trigger?: { target: IrEntity | string; event: string };   // string: '#tag'
  sprite?: { image?: string; color?: string; frames?: number };
  rot?: number;                    // degrees, clockwise
  camera?: { w: number; h: number };
  tag?: string;
  label?: string;
  tiles?: Tiles;
}

export interface IrScript {
  id: string;                      // wanted stub name, without .ts
  from: string;                    // source path, e.g. res://player.gd
  lang: string;                    // GDScript, C#
  source: string;
  attached: string[];              // "Player (CharacterBody2D) in main.kiln"
  values: string[];                // "Player: speed = 300.0"
  signals: string[];               // "Coin.body_entered -> _on_coin_body_entered"
}

export interface IrScene {
  name: string;                    // wanted file name, without .kiln
  from: string;
  gravity?: [number, number];
  hz?: number;
  entities: IrEntity[];
  scripts: IrScript[];             // loaded with `use`
  notes: Note[];
}

/** An input action of the source and the Kiln action it is closest to (none: no match). */
export interface IrInput { name: string; keys: string[]; kiln: string; status: Status }

/** A file to put beside the scenes: copied from src, or these bytes. */
export interface IrAsset { name: string; src?: string; bytes?: Uint8Array }

export interface IrProject {
  engine: string;
  root: string;
  main?: string;                   // the scene that starts the game (an IrScene name)
  scenes: IrScene[];
  scripts: IrScript[];
  inputs: IrInput[];
  assets: IrAsset[];
  notes: Note[];                   // about the project as a whole
}

/** A reader: one engine's files. */
export interface Reader {
  name: string;
  detect(dir: string): boolean;
  read(dir: string, options: ImportOptions): IrProject;
}

export interface ImportOptions { px?: number }

/** A file name that is safe beside a scene (no commas or colons: tiles paint lists use them) and not taken. */
export function fileName(taken: Set<string>, wanted: string): string {
  const dot = wanted.lastIndexOf('.');
  const ext = dot > 0 ? wanted.slice(dot).toLowerCase().replace(/[^.\w]/g, '') : '';
  const stem = (dot > 0 ? wanted.slice(0, dot) : wanted).replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'file';
  let name = stem + ext;
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${stem}_${i}${ext}`;
  taken.add(name.toLowerCase());
  return name;
}
