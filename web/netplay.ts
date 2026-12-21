// The player's side of a network game: joins a room on a relay and lets a Session
// (src/net.ts) drive the ticks. Fetched only when the page is opened with ?net.
//
// The relay's token is kept in sessionStorage, so a tab whose connection dropped comes back
// to its seat when it is loaded again within the relay's grace time. A relay that runs the
// game itself (`kiln relay --scene`) says so when the game starts: the Session then predicts
// and takes that server's word, and its state when this tab joins late or goes wrong.
import { Session, maskOf } from '../src/net.ts';
import type { World } from '../src/world.ts';

export interface Net {
  /** Run one tick if the game has started and the others are close enough; false otherwise. */
  step(): boolean;
  /** One line for the panel. */
  status(): string;
  session(): Session | null;
}

/** Ticks run in one step at most while a peer that came back replays the game so far. */
const CATCH_UP = 120;

/** Milliseconds before a connection that never opened is tried again. */
const AGAIN = 500;

/** `at` is the relay's address ('' for the server this page came from); room '*' takes any open room. */
export function join(at: string, room: string, players: number, world: () => World, held: Set<string>): Net {
  const base = at || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/relay`, key = `kiln-net ${base} ${room}`;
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
    }
    const s = socket = new WebSocket(url);
    let opened = false;
    s.onopen = () => { opened = true; };
    s.onmessage = (e) => {
      if (socket !== s) return;
      const m = JSON.parse(e.data as string);
      if (m.you) { me = m.you; keep({ room: m.room, token: m.token }); told = `player ${me} of ${players} in room ${m.room}, waiting for the others`; }
      else if (m.start) {
        session = new Session(world(), { player: me, players, server: m.server === true });
        told = `player ${me} of ${players}${m.server ? ', server' : ''}`;
      }
      else if (m.away) told = `player ${me} of ${players}; player ${m.away} is away and holds nothing until back`;
      else if (m.back) told = `player ${me} of ${players}; player ${m.back} is back`;
      else if (m.left) { told = `player ${m.left} left; the game is over`; session = null; keep(null); }
      // The seat is gone (the game is over, or was another): join anew.
      else if (m.refused) { keep(null); connect(null); }
      else if (m.full) told = 'the room is full';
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
        send(session.local(maskOf(held)));
        more = session.advance();
        ran ||= more;
        send(session.check());
        more &&= session.catching;
      }
      return ran;
    },
    status: () => (session?.desync != null ? `${told}; OUT OF SYNC since tick ${session.desync}` : told),
    session: () => session,
  };
}
