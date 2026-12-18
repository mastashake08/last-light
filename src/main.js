import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { Net } from './net.js';

registerSW({ immediate: true });

const $ = (id) => document.getElementById(id);
const nameEl = $('name'), codeEl = $('code'), statusEl = $('status');
nameEl.value = localStorage.getItem('ll-name') || '';
const params = new URLSearchParams(location.search);
if (params.get('join')) codeEl.value = params.get('join').toUpperCase().slice(0, 4);

let vrSupported = false;
if (navigator.xr) navigator.xr.isSessionSupported('immersive-vr').then((ok) => (vrSupported = ok)).catch(() => {});

function status(text, err = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('err', err);
}

function busy(on) {
  for (const b of document.querySelectorAll('#menu button')) b.disabled = on;
}

async function start(mode) {
  const name = (nameEl.value.trim() || 'Survivor').slice(0, 16);
  localStorage.setItem('ll-name', name);
  const code = codeEl.value.trim().toUpperCase();
  if (mode === 'join' && code.length !== 4) return status('Enter the 4-letter room code.', true);
  busy(true);
  status(mode === 'join' ? `Joining ${code}...` : mode === 'host' ? 'Opening a room...' : 'Loading...');
  const net = new Net();
  // download the zombie models while the connection is being set up
  const assetsP = import('./zombieModels.js').then((m) => m.loadZombieAssets());
  const gearP = import('./gearModels.js').then((m) => m.loadGearAssets());
  let assets, gear;
  try {
    if (mode === 'join') await net.join(code, name);
    else await net.host(name, mode === 'host');
    status('Loading models...');
    [assets, gear] = await Promise.all([assetsP, gearP]);
  } catch (e) {
    console.error(e);
    busy(false);
    return status(e.message || String(e), true);
  }
  // load the renderer only once a connection exists, so the menu stays light
  const { Game } = await import('./game.js');
  (await import('./models.js')).setGear(gear);
  const game = new Game(net, { container: $('app'), assets });
  window.__game = game;
  $('menu').classList.add('hidden');
  $('hud').classList.remove('hidden');
  if (vrSupported) {
    const btn = $('vr-btn');
    btn.classList.remove('hidden');
    btn.onclick = () => game.enterVR().catch((e) => game.hud.flash('Could not start VR: ' + e.message, 4));
  }
  if (net.code) game.hud.flash(`Room code: ${net.code}`, 6);
}

$('btn-host').onclick = () => start('host');
$('btn-solo').onclick = () => start('solo');
$('btn-join').onclick = () => start('join');
codeEl.addEventListener('keydown', (e) => e.key === 'Enter' && start('join'));
