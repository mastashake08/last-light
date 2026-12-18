# Story Mode backend API (to build)

The game already calls these endpoints from `src/api.js`. Until the backend exists, the client runs in **offline catalog mode**: it reads `public/episodes/catalog.json`, plays free episodes from `public/episodes/`, and the Unlock and Sign in buttons show "coming soon".

To switch the game over, build with your API's URL:

```bash
VITE_API_BASE=https://api.example.com npm run build
```

For the GitHub Pages deploy, add `VITE_API_BASE` as a repository variable and pass it to the build step in `.github/workflows/deploy.yml`:

```yaml
      - run: npm run build
        env:
          BASE_PATH: /${{ github.event.repository.name }}/
          VITE_API_BASE: ${{ vars.VITE_API_BASE }}
```

## Model
- **One product**: "Story Mode", a one-time purchase that unlocks every episode, including future ones.
- **Only the host needs it.** The host's browser downloads the episode and sends everything players need over the game connection, so joiners never call the episode endpoint.
- **Free episodes** (`"free": true` in the catalog) are public and can stay in this repo. **Paid episode files must not be in the public repo.** Keep them in private storage and serve them only through `GET /episodes/:id`.

## Auth
Sessions are bearer tokens. The client stores the token in `localStorage` (`ll-session`) and sends `Authorization: Bearer <token>`.

The client picks up a token from a `?session=<token>` query parameter on any page load, then removes it from the URL. Both the sign-in link and the post-checkout redirect should land on the game URL with `?session=`.

Return `401` for a missing or expired token on authenticated endpoints. The client then clears the token.

## Endpoints

CORS: allow the game's origin (`https://mastashake08.github.io`), methods `GET, POST`, header `Authorization, Content-Type`.

### `GET /episodes`
Public. The episode list shown in the menu.
```json
{
  "product": { "name": "Last Light: Story Mode", "price": "$9.99", "blurb": "One purchase unlocks every episode..." },
  "episodes": [
    { "id": "ep1", "number": 1, "title": "Lights Out", "summary": "...", "free": true, "released": true },
    { "id": "ep2", "number": 2, "title": "Dead Air", "summary": "...", "free": false, "released": false }
  ]
}
```
To release a new episode: upload its JSON to private storage, then add or flip its entry here to `"released": true`. No game redeploy needed.

### `GET /me`
Authenticated.
```json
{ "email": "player@example.com", "ownsStory": true }
```

### `GET /episodes/:id`
Authenticated. Returns the episode JSON (format in `public/episodes/README.md`) if the episode is released and the account owns Story Mode. Otherwise `403`. Free episodes may also be served here without auth.

If a future episode needs its own models or audio, return them as short-lived signed URLs inside the episode JSON. The host passes them to joiners, so the links must work without a session.

### `POST /auth/magic-link`
Public. Body: `{ "email": "...", "redirect": "https://mastashake08.github.io/last-light/" }`. Email a one-time link that verifies the address, creates the account if it's new, and redirects to `redirect?session=<token>`. Respond `204`. Validate that `redirect` is the game's origin.

### `POST /checkout`
Authenticated (or allow guest checkout; see below). Body: `{ "redirect": "<game url>" }`. Create a **Stripe Checkout Session** (`mode: "payment"`, one-time price for Story Mode) and respond `{ "url": "<session.url>" }`.
- `success_url`: `<redirect>?session=<token>` (for guests, create the account from the Checkout email in the webhook and issue the token on a small `/checkout/complete` hop).
- `cancel_url`: `<redirect>`
- Put the account id in `client_reference_id` or `metadata`.

If the player isn't signed in, the request arrives without a token. Either return `401` (the client tells them to sign in) or allow guest checkout using the email Stripe collects.

### `POST /stripe/webhook`
Called by Stripe, not the game. Verify the signature. On `checkout.session.completed` with `payment_status: "paid"`, mark the account as `ownsStory = true`. This is the only place ownership is granted. Never trust the redirect alone.

## Suggested stack
Any of these work and have free tiers:
- **Cloudflare Workers + D1 + R2**: Worker for the API, D1 for accounts and purchases, R2 (private bucket) for paid episode files.
- **Supabase**: Auth (magic links built in), Postgres for purchases, Storage (private bucket) for episodes, Edge Functions for `/checkout` and the webhook.

## Testing without a backend
- `?devunlock=1` on the game URL unlocks paid episodes that are bundled locally in `public/episodes/` (developer use only; `?devunlock=0` turns it off). Don't commit paid episodes to the public repo; test them locally with `npm run dev`.
