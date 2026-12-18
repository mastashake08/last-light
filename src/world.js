// Builds the static scene: night city block, light posts, buyables.
import * as THREE from 'three';
import { OBSTACLES, LIGHTS, BUYS, WEAPONS, ARENA, CFG } from './config.js';

export function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function makeLabel(lines, { w = 512, h = 128, scale = 1.6, color = '#ffd27a' } = {}) {
  const tex = canvasTexture(w, h, (g) => drawLabel(g, w, h, lines, color));
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false });
  const s = new THREE.Sprite(mat);
  s.scale.set(scale, (scale * h) / w, 1);
  s.userData.redraw = (newLines, newColor = color) => {
    const g = tex.image.getContext('2d');
    drawLabel(g, w, h, newLines, newColor);
    tex.needsUpdate = true;
  };
  return s;
}

function drawLabel(g, w, h, lines, color) {
  g.clearRect(0, 0, w, h);
  g.fillStyle = 'rgba(5,7,12,0.72)';
  roundRect(g, 4, 4, w - 8, h - 8, 18);
  g.fill();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const lh = (h - 16) / lines.length;
  lines.forEach((line, i) => {
    g.font = `${i === 0 ? 'bold ' : ''}${Math.floor(lh * (i === 0 ? 0.62 : 0.5))}px system-ui, sans-serif`;
    g.fillStyle = i === 0 ? color : '#e8e8e8';
    g.fillText(line, w / 2, 8 + lh * (i + 0.5));
  });
}

export function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Scale BoxGeometry UVs so textures tile at a fixed world size. */
function tileUV(geo, w, h, d, tu, tv) {
  const uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // +x -x +y -y +z -z
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, (uv.getX(i) * dims[f][0]) / tu, (uv.getY(i) * dims[f][1]) / tv);
    }
  }
  return geo;
}

function windowTextures() {
  const lit = [];
  for (let i = 0; i < 64; i++) lit.push(Math.random() < 0.14 ? (Math.random() < 0.6 ? '#ffcf7a' : '#9fd0ff') : null);
  const draw = (emissive) => (g, w, h) => {
    g.fillStyle = emissive ? '#000' : '#3a3940';
    g.fillRect(0, 0, w, h);
    if (!emissive) {
      for (let i = 0; i < 2500; i++) {
        const v = 45 + Math.random() * 20;
        g.fillStyle = `rgba(${v},${v},${v + 4},0.5)`;
        g.fillRect(Math.random() * w, Math.random() * h, 3, 3);
      }
    }
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const c = lit[y * 8 + x];
        g.fillStyle = c || (emissive ? '#000' : '#121318');
        g.fillRect(x * 32 + 8, y * 32 + 7, 16, 19);
      }
    }
  };
  const map = canvasTexture(256, 256, draw(false));
  const emissiveMap = canvasTexture(256, 256, draw(true));
  for (const t of [map, emissiveMap]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return { map, emissiveMap };
}

function drawGunSilhouette(g, key, x, y, s) {
  g.fillStyle = '#e8e2d0';
  const len = { pistol: 0.5, shotgun: 1, rifle: 0.95, magnum: 0.6, lmg: 1.1 }[key] || 0.8;
  g.fillRect(x - (len * s) / 2, y - s * 0.07, len * s, s * 0.12); // barrel/body
  g.fillRect(x + (len * s) / 2 - s * 0.32, y - s * 0.02, s * 0.1, s * 0.25); // grip
  if (key !== 'pistol' && key !== 'magnum') g.fillRect(x + (len * s) / 2 - s * 0.12, y - s * 0.05, s * 0.2, s * 0.12); // stock
}

export function buildWorld(scene) {
  const solids = [];
  const updaters = [];

  scene.background = new THREE.Color(0x05070c);
  scene.fog = new THREE.FogExp2(0x05070c, 0.042);
  scene.add(new THREE.HemisphereLight(0x4a5a80, 0x141414, 1.5));
  const moon = new THREE.DirectionalLight(0x8090ff, 0.4);
  moon.position.set(-20, 40, 10);
  scene.add(moon);

  // sky: stars + moon (not affected by fog)
  {
    const n = 700, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const th = Math.random() * Math.PI * 2, ph = Math.random() * Math.PI * 0.45;
      pos.set([Math.cos(th) * Math.sin(ph) * 150, Math.cos(ph) * 150, Math.sin(th) * Math.sin(ph) * 150], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xaab4ff, size: 0.6, fog: false })));
    const moonMesh = new THREE.Mesh(new THREE.CircleGeometry(6, 32), new THREE.MeshBasicMaterial({ color: 0xdfe6ff, fog: false }));
    moonMesh.position.set(-60, 90, -80);
    moonMesh.lookAt(0, 0, 0);
    scene.add(moonMesh);
  }

  // ground
  const groundTex = canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#2a2b2e';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const v = (30 + Math.random() * 30) | 0;
      g.fillStyle = `rgb(${v},${v},${v + 3})`;
      g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.lineWidth = 1.5;
    for (let i = 0; i < 14; i++) {
      g.beginPath();
      let x = Math.random() * w, y = Math.random() * h;
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        x += (Math.random() - 0.5) * 60;
        y += (Math.random() - 0.5) * 60;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  });
  groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
  groundTex.repeat.set(18, 18);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(ARENA * 2 + 14, ARENA * 2 + 14), new THREE.MeshLambertMaterial({ map: groundTex }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  solids.push(ground);

  // road dashes in the four streets
  const dashMat = new THREE.MeshBasicMaterial({ color: 0x8a7a3a });
  const dashGeo = new THREE.PlaneGeometry(0.15, 1.6);
  for (let s = 14; s < ARENA; s += 3) {
    for (const [x, z, rot] of [[0, s, 0], [0, -s, 0], [s, 0, 1], [-s, 0, 1]]) {
      const m = new THREE.Mesh(dashGeo, dashMat);
      m.rotation.x = -Math.PI / 2;
      if (rot) m.rotation.z = Math.PI / 2;
      m.position.set(x, 0.01, z);
      scene.add(m);
    }
  }

  // obstacles
  const win = windowTextures();
  const buildingMat = new THREE.MeshLambertMaterial({ map: win.map, emissiveMap: win.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0.7 });
  const carCols = [0x4a2020, 0x1f2c40, 0x333333, 0x40381f, 0x22382a];
  const glassMat = new THREE.MeshLambertMaterial({ color: 0x0c1118 });
  const crateTex = canvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = '#5a4128';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#3a2814';
    g.lineWidth = 6;
    g.strokeRect(4, 4, w - 8, h - 8);
    g.beginPath();
    g.moveTo(4, 4);
    g.lineTo(w - 4, h - 4);
    g.stroke();
  });
  const crateMat = new THREE.MeshLambertMaterial({ map: crateTex });
  const concreteMat = new THREE.MeshLambertMaterial({ color: 0x6b6b66 });

  for (const o of OBSTACLES) {
    if (o.kind === 'building') {
      const geo = tileUV(new THREE.BoxGeometry(o.w, o.h, o.d), o.w, o.h, o.d, 20, 24);
      const m = new THREE.Mesh(geo, buildingMat);
      m.position.set(o.x, o.h / 2, o.z);
      scene.add(m);
      solids.push(m);
    } else if (o.kind === 'car') {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(o.w, 0.8, o.d), new THREE.MeshLambertMaterial({ color: carCols[(Math.abs(o.x * 7 + o.z * 3) | 0) % carCols.length] }));
      body.position.y = 0.55;
      const along = o.d > o.w;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(along ? o.w * 0.86 : o.w * 0.5, 0.6, along ? o.d * 0.5 : o.d * 0.86), glassMat);
      cab.position.y = 1.25;
      g.add(body, cab);
      g.position.set(o.x, 0, o.z);
      g.rotation.z = (Math.random() - 0.5) * 0.04;
      scene.add(g);
      solids.push(body, cab);
    } else if (o.kind === 'crate' || o.kind === 'barrier') {
      const m = new THREE.Mesh(new THREE.BoxGeometry(o.w, o.h, o.d), o.kind === 'crate' ? crateMat : concreteMat);
      m.position.set(o.x, o.h / 2, o.z);
      scene.add(m);
      solids.push(m);
    }
  }

  // light posts + generators
  const lamps = LIGHTS.map((l, i) => {
    const g = new THREE.Group();
    g.position.set(l.x, 0, l.z);
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x2c2f33 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 4.3, 8), poleMat);
    pole.position.y = 2.15;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.18, 0.6), poleMat);
    head.position.y = 4.3;
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe2a0 });
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, 0.45), bulbMat);
    bulb.position.y = 4.19;
    const gen = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.9), new THREE.MeshLambertMaterial({ color: 0x6b5a1e }));
    gen.position.y = 0.35;
    g.add(pole, head, bulb, gen);
    const light = new THREE.PointLight(0xffd59a, 28, 16, 1.4);
    light.position.y = 3.9;
    g.add(light);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(CFG.lightRadius - 0.1, CFG.lightRadius, 64),
      new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    g.add(ring);
    const label = makeLabel(['LIGHT ' + (i + 1), 'FUEL 100%'], { w: 256, h: 96, scale: 0.9 });
    label.position.y = 1.4;
    g.add(label);
    scene.add(g);
    solids.push(pole, gen);
    return { light, bulbMat, ring, label, fuel: 100, shown: -1 };
  });

  // wall buys
  for (const [key, b] of Object.entries(BUYS)) {
    if (b.kind !== 'wall') continue;
    const def = WEAPONS[b.weapon];
    const tex = canvasTexture(512, 300, (g, w, h) => {
      g.fillStyle = '#1a1410';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#ffd27a';
      g.lineWidth = 8;
      g.strokeRect(10, 10, w - 20, h - 20);
      drawGunSilhouette(g, b.weapon, w / 2, 110, 300);
      g.fillStyle = '#ffd27a';
      g.textAlign = 'center';
      g.font = 'bold 54px system-ui, sans-serif';
      g.fillText(def.name.toUpperCase(), w / 2, 215);
      g.fillStyle = '#e8e8e8';
      g.font = '34px system-ui, sans-serif';
      g.fillText(`${b.cost}  ·  ammo ${b.ammo}`, w / 2, 265);
    });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.88), new THREE.MeshBasicMaterial({ map: tex, fog: false }));
    board.position.set(b.wall.x, 1.6, b.wall.z);
    board.rotation.y = b.wall.ry;
    board.userData.buy = key;
    scene.add(board);
  }

  // salvage crate
  {
    const b = BUYS.crate;
    const g = new THREE.Group();
    g.position.set(b.x, 0, b.z);
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.8, 0.9), new THREE.MeshLambertMaterial({ color: 0x24303a }));
    box.position.y = 0.4;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.12, 0.94), new THREE.MeshBasicMaterial({ color: 0x38e0ff }));
    lid.position.y = 0.86;
    const label = makeLabel(['SALVAGE CRATE', `Random weapon · ${b.cost}`], { color: '#38e0ff' });
    label.position.y = 1.7;
    g.add(box, lid, label);
    scene.add(g);
    solids.push(box);
    updaters.push((t) => {
      lid.material.color.setHSL(0.53, 1, 0.45 + Math.sin(t * 3) * 0.12);
    });
  }

  // workbench
  {
    const b = BUYS.bench;
    const g = new THREE.Group();
    g.position.set(b.x, 0, b.z);
    const top = new THREE.Mesh(new THREE.BoxGeometry(2, 0.12, 1), new THREE.MeshLambertMaterial({ color: 0x5a3d22 }));
    top.position.y = 0.86;
    const legMat = new THREE.MeshLambertMaterial({ color: 0x333333 });
    for (const [x, z] of [[-0.9, -0.4], [0.9, -0.4], [-0.9, 0.4], [0.9, 0.4]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.8, 0.08), legMat);
      leg.position.set(x, 0.4, z);
      g.add(leg);
    }
    const vice = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.25), new THREE.MeshLambertMaterial({ color: 0x8a2a2a }));
    vice.position.set(0.6, 1.02, 0);
    const label = makeLabel(['WORKBENCH', `Upgrade weapon · ${b.cost}`], { color: '#c58bff' });
    label.position.y = 1.7;
    g.add(top, vice, label);
    scene.add(g);
    solids.push(top);
  }

  return {
    solids,
    lamps,
    update(dt, t, fuels) {
      for (const f of updaters) f(t);
      lamps.forEach((lamp, i) => {
        const fuel = fuels ? fuels[i] : 100;
        const on = fuel > 0;
        const flicker = on && fuel < 20 ? (Math.sin(t * 37 + i) > 0.6 ? 0.25 : 1) : 1;
        lamp.light.intensity = on ? 28 * (0.65 + 0.35 * Math.min(1, fuel / 40)) * flicker : 0;
        lamp.bulbMat.color.setHex(on ? 0xffe2a0 : 0x222222);
        lamp.ring.visible = on;
        if (lamp.shown !== fuel) {
          lamp.shown = fuel;
          lamp.label.userData.redraw(['LIGHT ' + (i + 1), on ? `FUEL ${fuel}%` : 'OUT — REFUEL'], fuel > 25 ? '#ffd27a' : '#ff5a4a');
        }
      });
    },
  };
}
