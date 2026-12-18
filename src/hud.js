// HUD: DOM overlay for desktop, canvas panels attached to the head / wrist / gun in VR.
import * as THREE from 'three';
import { roundRect } from './world.js';

const $ = (id) => document.getElementById(id);

export class CanvasPanel {
  constructor(w, h, pw, ph, { overlay = false } = {}) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = w;
    this.canvas.height = h;
    this.g = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(pw, ph),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: !overlay, depthWrite: false, fog: false }),
    );
    if (overlay) this.mesh.renderOrder = 999;
    this.key = '';
  }

  draw(key, fn) {
    if (key === this.key) return;
    this.key = key;
    this.g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    fn(this.g, this.canvas.width, this.canvas.height);
    this.tex.needsUpdate = true;
  }
}

function text(g, s, x, y, size, color = '#fff', align = 'left', bold = false) {
  g.font = `${bold ? 'bold ' : ''}${size}px system-ui, sans-serif`;
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillText(s, x, y);
}

export class Hud {
  constructor(camera) {
    this.el = {
      wave: $('h-wave'), left: $('h-left'), room: $('h-room'), team: $('h-team'),
      msg: $('h-msg'), prompt: $('h-prompt'), hp: $('h-hpfill'), scrap: $('h-scrap'),
      wname: $('h-wname'), wammo: $('h-wammo'), vignette: $('h-vignette'), downed: $('h-downed'),
      hit: $('h-hit'), over: $('h-over'), overBody: $('h-over-body'), lobby: $('h-lobby'), sub: $('h-sub'),
    };
    this.msgT = 0;
    this.msgText = '';
    this.hitT = 0;
    this.hurtA = 0;
    this.last = {};

    // VR panels
    this.head = new CanvasPanel(1024, 512, 1.0, 0.5, { overlay: true });
    this.head.mesh.position.set(0, -0.08, -1.1);
    this.head.mesh.visible = false;
    camera.add(this.head.mesh);
    this.wrist = new CanvasPanel(512, 256, 0.16, 0.08);
    this.wrist.mesh.position.set(0, 0.05, 0.08);
    this.wrist.mesh.rotation.set(-Math.PI / 3, 0, 0);
    this.gunAmmo = new CanvasPanel(128, 64, 0.06, 0.03);
    this.gunAmmo.mesh.position.set(0, 0.1, 0.02);
    this.vig = new THREE.Mesh(
      new THREE.SphereGeometry(0.25, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0x8a0000, transparent: true, opacity: 0, side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false }),
    );
    this.vig.renderOrder = 998;
    this.vig.visible = false;
    camera.add(this.vig);
  }

  flash(t, secs = 2.5) {
    this.msgText = t;
    this.msgT = secs;
  }

  hitmark(kill) {
    this.hitT = 0.15;
    this.el.hit.className = kill ? 'kill' : '';
  }

  hurt() {
    this.hurtA = 1;
  }

  set(k, el, v) {
    if (this.last[k] === v) return;
    this.last[k] = v;
    el.textContent = v;
  }

  update(dt, s, xr) {
    this.msgT -= dt;
    this.hitT -= dt;
    this.hurtA = Math.max(0, this.hurtA - dt * 1.5);
    const msg = this.msgT > 0 ? this.msgText : '';
    const E = this.el;

    let waveLine;
    if (s.phase === 'lobby') waveLine = 'LOBBY';
    else if (s.phase === 'pre') waveLine = `STARTING IN ${s.timer}`;
    else if (s.phase === 'break') waveLine = `WAVE ${s.wave + 1} IN ${s.timer}`;
    else if (s.phase === 'over') waveLine = 'GAME OVER';
    else waveLine = `WAVE ${s.wave}`;
    let leftLine = s.phase === 'wave' ? `${s.left} zombies left` : '';
    const ammoLine = s.reloading ? 'RELOADING' : `${s.mag} / ${s.reserve}`;
    let status = '';
    if (s.state === 'down') status = `YOU'RE DOWN — a teammate can revive you (${s.bleed}s)`;
    else if (s.state === 'dead') status = "You're out — you'll respawn next wave";

    let lobbyLine = '';
    if (s.phase === 'lobby') lobbyLine = s.isHost ? `Press ${xr ? 'A' : 'ENTER'} to start wave 1${s.code ? ` · Room ${s.code}` : ''}` : 'Waiting for the host to start...';
    if (s.phase === 'over') lobbyLine = s.isHost ? `Press ${xr ? 'A' : 'ENTER'} to play again` : 'Waiting for the host to restart...';

    if (s.story) {
      const st = s.story;
      const K = xr ? 'A' : 'ENTER';
      if (s.phase === 'lobby') {
        waveLine = `EPISODE ${st.number}`;
        leftLine = st.title;
        lobbyLine = s.isHost ? `Press ${K} to begin${s.code ? ` · Room ${s.code}` : ''}` : 'Waiting for the host to begin...';
      } else if (s.phase === 'failed') {
        waveLine = 'MISSION FAILED';
        leftLine = '';
        lobbyLine = s.isHost ? `Press ${K} to retry from the last checkpoint` : 'Waiting for the host to retry...';
      } else if (s.phase === 'complete') {
        waveLine = 'EPISODE COMPLETE';
        leftLine = st.next || '';
        lobbyLine = s.isHost ? `Press ${K} to return to the lobby` : '';
      } else {
        waveLine = st.objective ? `▸ ${st.objective}${st.progress ? '  ' + st.progress : ''}` : `EPISODE ${st.number}`;
        leftLine = `Episode ${st.number}: ${st.title}${st.dist != null ? ` · ${st.dist}m` : ''}`;
      }
      if (s.state === 'dead') status = "You're out — you'll be back at the next objective";
    }
    const subLine = s.sub ? `${s.sub.who}: ${s.sub.text}` : '';

    if (!xr) {
      this.set('wave', E.wave, waveLine);
      this.set('left', E.left, leftLine);
      this.set('room', E.room, s.code ? `ROOM ${s.code}` : '');
      this.set('msg', E.msg, msg);
      this.set('prompt', E.prompt, s.prompt);
      this.set('scrap', E.scrap, `${s.scrap} scrap`);
      this.set('wname', E.wname, s.weapon + (s.upgraded ? ' ★' : ''));
      this.set('wammo', E.wammo, ammoLine);
      this.set('downed', E.downed, status);
      this.set('lobby', E.lobby, lobbyLine);
      this.set('sub', E.sub, subLine);
      if (s.sub) E.sub.style.color = s.sub.color || '#fff';
      E.wave.classList.toggle('story', !!s.story);
      const hpPct = Math.max(0, Math.min(100, s.hp)) + '%';
      if (this.last.hp !== hpPct) {
        this.last.hp = hpPct;
        E.hp.style.width = hpPct;
      }
      const teamHtml = s.team.map((p) => `<div class="tm ${p.state}"><span>${esc(p.name)}</span><b>${p.state === 'ok' ? p.hp + '♥' : p.state === 'down' ? 'DOWN ' + p.bleed + 's' : 'OUT'}</b></div>`).join('');
      if (this.last.team !== teamHtml) {
        this.last.team = teamHtml;
        E.team.innerHTML = teamHtml;
      }
      E.vignette.style.opacity = String(Math.max(this.hurtA * 0.8, s.state !== 'ok' ? 0.75 : (1 - s.hp / 100) * 0.5));
      E.hit.style.opacity = this.hitT > 0 ? '1' : '0';
      if (s.over) {
        E.over.classList.remove('hidden');
        const body = `Survived to wave ${s.over.wave}<br>` + s.over.stats.map((p) => `${esc(p.name)} — ${p.kills} kills, ${p.downs} downs`).join('<br>');
        if (this.last.over !== body) {
          this.last.over = body;
          E.overBody.innerHTML = body;
        }
      } else E.over.classList.add('hidden');
    }

    // ---- VR ----
    this.head.mesh.visible = xr;
    this.vig.visible = xr;
    if (!xr) return;
    this.vig.material.opacity = Math.max(this.hurtA * 0.45, s.state !== 'ok' ? 0.45 : (1 - s.hp / 100) * 0.25);

    let big = msg, small = s.prompt;
    if (s.over) {
      big = `GAME OVER — wave ${s.over.wave}`;
      small = s.over.stats.map((p) => `${p.name}: ${p.kills} kills`).join('   ') + '\n' + lobbyLine;
    } else if (status) {
      big = big || (s.state === 'down' ? "YOU'RE DOWN" : "YOU'RE OUT");
      small = status;
    } else if (lobbyLine && !small) small = lobbyLine;
    this.head.draw(big + '|' + small + '|' + subLine, (g, w, h) => {
      if (subLine) {
        g.font = '28px system-ui, sans-serif';
        const lines = [];
        let line = '';
        for (const word of subLine.split(' ')) {
          const test = line ? line + ' ' + word : word;
          if (g.measureText(test).width > w - 100 && line) {
            lines.push(line);
            line = word;
          } else line = test;
        }
        lines.push(line);
        const shown = lines.slice(0, 3);
        const top = 505 - shown.length * 34;
        g.fillStyle = 'rgba(5,7,12,0.7)';
        roundRect(g, 30, top - 8, w - 60, shown.length * 34 + 14, 18);
        g.fill();
        g.fillStyle = s.sub.color || '#fff';
        g.textAlign = 'center';
        g.textBaseline = 'top';
        shown.forEach((l, i) => g.fillText(l, w / 2, top + i * 34));
      }
      if (big) {
        g.fillStyle = 'rgba(5,7,12,0.55)';
        roundRect(g, 60, 70, w - 120, 130, 30);
        g.fill();
        text(g, big, w / 2, 135, 64, '#ffd27a', 'center', true);
      }
      if (small) {
        const lines = small.split('\n');
        g.fillStyle = 'rgba(5,7,12,0.6)';
        roundRect(g, 60, 300, w - 120, 70 + 50 * (lines.length - 1), 24);
        g.fill();
        lines.forEach((l, i) => text(g, l, w / 2, 335 + i * 50, 38, '#fff', 'center'));
      }
    });

    this.wrist.draw(`${waveLine}|${leftLine}|${Math.ceil(s.hp)}|${s.scrap}|${s.weapon}|${ammoLine}|${s.code}`, (g, w, h) => {
      g.fillStyle = 'rgba(5,7,12,0.85)';
      roundRect(g, 0, 0, w, h, 28);
      g.fill();
      text(g, waveLine, 24, 40, 40, '#ffd27a', 'left', true);
      text(g, leftLine, w - 24, 40, 30, '#ccc', 'right');
      g.fillStyle = '#3a1010';
      g.fillRect(24, 80, w - 48, 26);
      g.fillStyle = s.hp > 35 ? '#4ade80' : '#ef4444';
      g.fillRect(24, 80, ((w - 48) * Math.max(0, s.hp)) / 100, 26);
      text(g, `${s.scrap} scrap`, 24, 145, 40, '#fff', 'left', true);
      text(g, s.code ? `Room ${s.code}` : '', w - 24, 145, 30, '#9ff3ff', 'right');
      text(g, `${s.weapon}${s.upgraded ? ' ★' : ''}`, 24, 210, 36, '#ddd');
      text(g, ammoLine, w - 24, 210, 40, '#fff', 'right', true);
    });
    this.gunAmmo.draw(`${ammoLine}`, (g, w, h) => {
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillRect(0, 0, w, h);
      text(g, s.reloading ? '...' : String(s.mag), w / 2, h / 2, 44, s.mag === 0 ? '#ef4444' : '#9ff3ff', 'center', true);
    });
  }
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
