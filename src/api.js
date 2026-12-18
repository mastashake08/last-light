// Store / account / episode delivery client.
//
// The backend doesn't exist yet. Until VITE_API_BASE is set at build time, this runs in
// "offline catalog" mode: the catalog and free episodes come from /public/episodes, and the
// store buttons explain that purchases aren't open yet. The endpoint contract the backend
// must implement is documented in docs/API.md.

const API = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');
const LOCAL = import.meta.env.BASE_URL + 'episodes/';
const TOKEN_KEY = 'll-session';

export const storeOpen = !!API;

// A magic-link sign-in or Stripe checkout redirects back with ?session=TOKEN
(() => {
  const url = new URL(location.href);
  const session = url.searchParams.get('session');
  if (session) {
    localStorage.setItem(TOKEN_KEY, session);
    url.searchParams.delete('session');
    history.replaceState(null, '', url);
  }
  // Developer testing: ?devunlock=1 unlocks paid episodes that are bundled locally
  if (url.searchParams.get('devunlock') === '1') localStorage.setItem('ll-dev-unlock', '1');
  if (url.searchParams.get('devunlock') === '0') localStorage.removeItem('ll-dev-unlock');
})();

const token = () => localStorage.getItem(TOKEN_KEY);
const devUnlocked = () => localStorage.getItem('ll-dev-unlock') === '1';

async function call(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    throw new Error('Please sign in again.');
  }
  if (!res.ok) throw new Error((await res.text().catch(() => '')) || `Request failed (${res.status})`);
  return res.status === 204 ? null : res.json();
}

/** GET /episodes → { product, episodes: [{ id, number, title, summary, free, released }] } */
export async function getCatalog() {
  if (!API) return (await fetch(LOCAL + 'catalog.json')).json();
  return call('GET', '/episodes');
}

/** GET /me → { email, ownsStory } (null when signed out) */
export async function getAccount() {
  if (!API) return devUnlocked() ? { email: 'developer', ownsStory: true } : null;
  if (!token()) return null;
  try {
    return await call('GET', '/me');
  } catch {
    return null;
  }
}

/** Episode JSON for the host. Free episodes are public; paid ones need GET /episodes/:id with a session. */
export async function getEpisode(entry) {
  if (entry.free || !API) {
    if (!entry.free && !devUnlocked()) throw new Error('This episode is part of Story Mode.');
    const res = await fetch(LOCAL + entry.id + '.json');
    if (!res.ok) throw new Error(`Episode ${entry.number} isn't available yet.`);
    return res.json();
  }
  return call('GET', `/episodes/${encodeURIComponent(entry.id)}`);
}

/** POST /auth/magic-link { email, redirect } → 204. The emailed link returns here with ?session= */
export async function requestSignIn(email) {
  if (!API) throw new Error("Accounts aren't open yet.");
  await call('POST', '/auth/magic-link', { email, redirect: location.origin + location.pathname });
}

/** POST /checkout { redirect } → { url } of a Stripe Checkout page */
export async function startCheckout() {
  if (!API) throw new Error("The store isn't open yet. Story Mode purchases are coming soon!");
  const { url } = await call('POST', '/checkout', { redirect: location.origin + location.pathname });
  location.href = url;
}

export function signOut() {
  localStorage.removeItem(TOKEN_KEY);
}
