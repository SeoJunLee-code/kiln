// The player's side of a network game: joins a room on a relay and lets a Session
// (src/net.ts) drive the ticks. Fetched only when the page is opened with ?net.
//
// The relay's token is kept in sessionStorage, so a tab whose connection dropped comes back
// to its seat when it is loaded again within the relay's grace time. A relay that runs the
// game itself (`kiln relay --scene`) says so when the game starts: the Session then predicts
// and takes that server's word, and its state when this tab joins late or goes wrong.
import { NET, Session, goodTaps, maskOf, someTaps } from '../src/net.ts';
import type { World } from '../src/world.ts';

export interface Net {
  /** Run one tick if the game has started and the others are close enough; false otherwise. */
  step(): boolean;
  /** One line for the panel. */
  status(): string;
  session(): Session | null;
  /** A button tapped or a control set (`play`, `name=Ada`): sent with the next tick. */
  tap(what: string): void;
  /** Which player this page is; 0 until the relay said. */
  me(): number;
}

/** Ticks run in one step at most while a peer that came back replays the game so far. */
const CATCH_UP = 120;

/** Milliseconds before a connection that never opened is tried again. */
const AGAIN = 500;

/** `at` is the relay's address ('' for the server this page came from); room '*' takes any open room. */
export function join(at: string, room: string, players: number, world: () => World, held: Set<string>): Net {
  const base = at || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/relay`, key = `kiln-net ${base} ${room}`;
  // What was tapped and not yet sent.
  let taps: string[] = [];
  let socket: WebSocket | null = null, session: Session | null = null, me = 0, told = 'connecting';
  const keep = (seat: { room: string; token: string } | null): void => {
    try { if (seat) sessionStorage.setItem(key, JSON.stringify(seat)); else sessionStorage.removeItem(key); } catch { /* no storage: no coming back */ }
  };
  const kept = (): { room: string; token: string } | null => {
    try { return JSON.parse(sessionStorage.getItem(key) ?? 'null'); } catch { return null; }
  };
  const send = (m: object | null): void => { if (m) socket?.send(JSON.stringify(m)); };
  const connect = (seat: { room: string; token: string } | null): void => {
    const url = new URL(base);
    if (seat) { url.searchParams.set('room', seat.room); url.searchParams.set('token', seat.token); }
    else {
      if (room !== '*') url.searchParams.set('room', room);
      url.searchParams.set('players', String(players));
      url.searchParams.set('v', String(NET));
    }
    const s = socket = new WebSocket(url);
    let opened = false;
    s.onopen = () => { opened = true; };
    s.onmessage = (e) => {
      if (socket !== s) return;
      const m = JSON.parse(e.data as string);
      // A relay that says no version leaves out what is tapped: the pages would part without a word.
      if (m.you && m.v !== NET) { told = `the relay speaks version ${m.v ?? 1} of the network game and this page version ${NET}: start it again with the newer Kiln`; keep(null); socket = null; s.close(); }
      else if (m.you) { me = m.you; keep({ room: m.room, token: m.token }); told = `player ${me} of ${players} in room ${m.room}, waiting for the others`; }
      else if (m.start) {
        taps = [];
        session = new Session(world(), { player: me, players, server: m.server === true, said: m.said });
        told = `player ${me} of ${players}${m.server ? ', server' : ''}`;
      }
      else if (m.away) told = `player ${me} of ${players}; player ${m.away} is away and holds nothing until back`;
      else if (m.back) told = `player ${me} of ${players}; player ${m.back} is back`;
      else if (m.left) { told = `player ${m.left} left; the game is over`; session = null; keep(null); }
      // The seat is gone (the game is over, or was another): join anew.
      else if (m.refused) { keep(null); connect(null); }
      else if (m.full) told = m.why ?? 'the room is full';
      else session?.receive(m);
    };
    s.onclose = () => {
      if (socket !== s) return;
      // It never opened (the relay is not up yet, or the system refused the connection, as Windows
      // now and then does: ERR_NO_BUFFER_SPACE), so nobody has this seat: ask for it again.
      if (!opened) { told = 'no connection to the relay, trying again'; setTimeout(connect, AGAIN, seat); }
      if (session) told = 'the connection was lost: load the page again soon to come back';
      session = null;
    };
  };
  connect(kept());
  return {
    step() {
      if (!session) return false;
      let ran = false, more = true;
      for (let n = 0; more && n < CATCH_UP; n++) {
        const now = someTaps(taps), said = session.local(maskOf(held), now);
        if (said) send(said);
        else taps.unshift(...now);
        more = session.advance();
        ran ||= more;
        send(session.check());
        more &&= session.catching;
      }
      return ran;
    },
    status: () => (session?.desync != null ? `${told}; OUT OF SYNC since tick ${session.desync}` : told),
    session: () => session,
    tap(what) {
      if (!session || !goodTaps([what])) return;
      // A text typed or a slider drawn on within a tick is set once, to what it came to.
      const to = /^[\w-]+=(?!~)/.exec(what)?.[0], last = taps.at(-1);
      if (to && last?.startsWith(to) && last[to.length] !== '~') taps.pop();
      taps.push(what);
    },
    me: () => me,
  };
}
