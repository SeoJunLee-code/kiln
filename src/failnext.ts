export type Next = { why: string; say: string; tag: string };
export function failNext(_cmd: string, _reply: string): Next[] { return []; }
