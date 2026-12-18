import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { Net } from './net.js';
import { getCatalog, getAccount, getEpisode, startCheckout, requestSignIn, signOut, storeOpen } from './api.js';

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
  // story mode: the host loads the episode; joiners get everything from the host
  let episode = null;
  if (mode !== 'join' && menuMode === 'story') {
    if (!selected) {
      busy(false);
      return status('Pick an episode first.', true);
    }
    try {
      episode = await getEpisode(selected);
    } catch (e) {
      busy(false);
      return status(e.message || String(e), true);
    }
  }
  const net = new Net();
  // download the zombie models while the connection is being set up
  const assetsP = import('./zombieModels.js').then((m) => m.loadZombieAssets());
  const gearP = import('./gearModels.js').then((m) => m.loadGearAssets());
  let assets, gear;
  try {
    if (mode === 'join') await net.join(code, name);
    else await net.host(name, mode === 'host', episode);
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

// ---------- Survival / Story menu ----------
let menuMode = localStorage.getItem('ll-mode') === 'story' ? 'story' : 'survival';
let catalog = null, account = null, selected = null;

const owns = () => !!(account && account.ownsStory);
const playable = (e) => e.released && (e.free || owns());

function setMode(m) {
  menuMode = m;
  localStorage.setItem('ll-mode', m);
  $('mode-survival').classList.toggle('active', m === 'survival');
  $('mode-story').classList.toggle('active', m === 'story');
  $('story-panel').classList.toggle('hidden', m !== 'story');
  $('btn-host').textContent = m === 'story' ? 'Host co-op episode' : 'Host co-op game';
  if (m === 'story' && !catalog) loadStore();
}

async function loadStore() {
  try {
    [catalog, account] = await Promise.all([getCatalog(), getAccount()]);
  } catch (e) {
    $('episodes').innerHTML = '<p class="muted">Could not load episodes. Check your connection.</p>';
    return;
  }
  renderStore();
}

function renderStore() {
  const list = $('episodes');
  list.innerHTML = '';
  if (!selected || !playable(selected)) selected = catalog.episodes.find(playable) || null;
  for (const e of catalog.episodes) {
    const el = document.createElement('div');
    const can = playable(e);
    el.className = 'ep' + (can ? '' : ' unavailable') + (selected && selected.id === e.id ? ' selected' : '');
    const badge = !e.released ? ['Coming soon', ''] : e.free ? ['Free', 'free'] : owns() ? ['Owned', 'free'] : ['🔒 Story Mode', 'locked'];
    el.innerHTML = `<div class="num">${e.number}</div><div class="title"></div><span class="badge ${badge[1]}">${badge[0]}</span><div class="summary"></div>`;
    el.querySelector('.title').textContent = e.title;
    el.querySelector('.summary').textContent = e.summary || '';
    el.onclick = () => {
      if (can) {
        selected = e;
        renderStore();
      } else if (e.released) status('Unlock Story Mode to play this episode.', true);
      else status(`Episode ${e.number} is coming soon.`);
    };
    list.appendChild(el);
  }
  const p = catalog.product || {};
  $('store-blurb').textContent = owns() ? 'Story Mode unlocked. Thanks for supporting the game!' : p.blurb || '';
  $('btn-unlock').textContent = `Unlock all episodes${p.price ? ' — ' + p.price : ''}`;
  $('btn-unlock').classList.toggle('hidden', owns());
  $('btn-signin').classList.toggle('hidden', !!account);
  const acct = $('acct');
  acct.textContent = account ? `Signed in as ${account.email}` : storeOpen ? 'Already bought it? Sign in to restore your purchase.' : '';
  if (account && storeOpen) {
    const out = document.createElement('button');
    out.textContent = 'Sign out';
    out.onclick = () => {
      signOut();
      account = null;
      renderStore();
    };
    acct.appendChild(out);
  }
}

$('mode-survival').onclick = () => setMode('survival');
$('mode-story').onclick = () => setMode('story');
$('btn-unlock').onclick = async () => {
  try {
    status('Opening checkout...');
    await startCheckout();
  } catch (e) {
    status(e.message, true);
  }
};
$('btn-signin').onclick = async () => {
  try {
    if (!storeOpen) throw new Error("Accounts aren't open yet.");
    const email = prompt('Enter your email and we will send you a sign-in link:');
    if (!email) return;
    await requestSignIn(email.trim());
    status('Check your email for the sign-in link.');
  } catch (e) {
    status(e.message, true);
  }
};
setMode(menuMode);
