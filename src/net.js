// PeerJS networking. The host runs GameServer locally; joiners talk to it over a data channel.
// Every client (including the host's own) reads messages from `inbox` once per frame.
import Peer from 'peerjs';
import { GameServer } from './server.js';
import { PEER_PREFIX, MAX_PLAYERS } from './config.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const makeCode = () => Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');

function openPeer(id) {
  return new Promise((resolve, reject) => {
    const peer = id ? new Peer(id, { debug: 1 }) : new Peer({ debug: 1 });
    const fail = (e) => {
      clearTimeout(timer);
      peer.destroy();
      reject(e);
    };
    const timer = setTimeout(() => fail(new Error('Matchmaking server timed out. Check your internet connection.')), 12000);
    peer.once('error', fail);
    peer.once('open', () => {
      clearTimeout(timer);
      peer.off('error', fail);
      resolve(peer);
    });
  });
}

export class Net {
  constructor() {
    this.inbox = [];
    this.isHost = false;
    this.code = null;
    this.myId = null;
    this.conns = new Map();
  }

  /** Host a room. online=false runs solo with no PeerJS at all (works offline).
   *  episode: story-mode episode JSON (only the host needs it), or null for survival. */
  async host(name, online = true, episode = null) {
    this.isHost = true;
    this.myId = 'host';
    this.server = new GameServer((to, msg, except) => this._route(to, msg, except), episode);
    if (online) {
      for (let attempt = 0; attempt < 4 && !this.peer; attempt++) {
        const code = makeCode();
        try {
          this.peer = await openPeer(PEER_PREFIX + code);
          this.code = code;
        } catch (e) {
          if (e.type !== 'unavailable-id') throw e;
        }
      }
      if (!this.peer) throw new Error('Could not reserve a room code. Try again.');
      this.peer.on('connection', (c) => this._accept(c));
      this.peer.on('disconnected', () => {
        // signalling dropped; existing players stay connected, reconnect so new ones can join
        setTimeout(() => !this.peer.destroyed && this.peer.reconnect(), 1000);
      });
      this.peer.on('error', (e) => console.warn('[peer]', e.type, e));
    }
    this.server.addPlayer('host', name, false);
    let last = performance.now();
    // setInterval (not rAF) so the sim keeps running while the host is inside WebXR
    this._timer = setInterval(() => {
      const now = performance.now();
      this.server.update((now - last) / 1000);
      last = now;
    }, 1000 / 30);
  }

  async join(code, name) {
    this.isHost = false;
    this.code = code.trim().toUpperCase();
    this.peer = await openPeer();
    const conn = this.peer.connect(PEER_PREFIX + this.code, { reliable: true, serialization: 'json' });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Could not reach that room. Check the code and try again.')), 15000);
      conn.on('open', () => {
        clearTimeout(timer);
        resolve();
      });
      conn.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      this.peer.on('error', (e) => {
        if (e.type === 'peer-unavailable') {
          clearTimeout(timer);
          reject(new Error(`No room found with code ${this.code}.`));
        }
      });
    });
    this.conn = conn;
    this.myId = this.peer.id;
    conn.on('data', (m) => this.inbox.push(m));
    conn.on('close', () => this.inbox.push({ t: 'disconnected' }));
    conn.send({ t: 'hello', name });
  }

  send(msg) {
    if (this.isHost) this.server.receive('host', msg);
    else if (this.conn && this.conn.open) this.conn.send(msg);
  }

  _route(to, msg, except) {
    if (to === null) {
      if (except !== 'host') this.inbox.push(msg);
      for (const [id, c] of this.conns) if (id !== except && c.open) c.send(msg);
    } else if (to === 'host') this.inbox.push(msg);
    else {
      const c = this.conns.get(to);
      if (c && c.open) c.send(msg);
    }
  }

  _accept(conn) {
    conn.on('open', () => {
      if (this.conns.size >= MAX_PLAYERS - 1) {
        conn.send({ t: 'full' });
        setTimeout(() => conn.close(), 500);
        return;
      }
      this.conns.set(conn.peer, conn);
    });
    conn.on('data', (m) => {
      if (!m || typeof m !== 'object' || !this.conns.has(conn.peer)) return;
      if (m.t === 'hello') this.server.addPlayer(conn.peer, m.name, false);
      else this.server.receive(conn.peer, m);
    });
    const drop = () => {
      if (!this.conns.has(conn.peer)) return;
      this.conns.delete(conn.peer);
      this.server.removePlayer(conn.peer);
    };
    conn.on('close', drop);
    conn.on('error', drop);
  }

  /** Drain received messages; keeps only the newest snapshot if frames were skipped. */
  poll() {
    const msgs = this.inbox;
    this.inbox = [];
    let lastSnap = -1;
    for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].t === 'snap') { lastSnap = i; break; }
    return lastSnap < 0 ? msgs : msgs.filter((m, i) => m.t !== 'snap' || i === lastSnap);
  }
}
