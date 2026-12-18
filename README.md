# Last Light

Co-op zombie survival for the browser. Play in a VR headset (Quest, via WebXR) or on desktop, together, with no install. It's also an installable PWA.

**Play:** https://mastashake08.github.io/last-light/

## The idea
Four street lights hold back the dark. Zombies standing in light burn and slow down, but each light's fuel drains during a wave. Spend scrap to refuel them, buy guns off the walls, roll the Salvage Crate for a random weapon, and upgrade at the Workbench. Every 5th wave, Brutes show up and go straight for the lights.

## Modes
- **Survival**: endless waves. Free.
- **Story**: episodes with objectives, scripted events and radio dialogue. Episode 1, *Lights Out*, is free. A one-time Story Mode purchase will unlock every episode, including future ones. Only the host needs to own it; friends join free.

Episodes are JSON files, so new ones ship without a game update. See [`public/episodes/README.md`](public/episodes/README.md) for the format. The store backend isn't built yet: [`docs/API.md`](docs/API.md) describes the endpoints the game already calls.

## Playing together (headset + desktop)
1. One player clicks **Host co-op game** and gets a 4-letter room code.
2. The other player enters the code and clicks **Join game**.
3. On the Quest, open the site in the Quest Browser, then press **Enter VR**.
4. The host presses **Enter** (desktop) or **A** (VR) to start wave 1.

Multiplayer is peer-to-peer over WebRTC using [PeerJS](https://peerjs.com). The host's browser runs the game simulation, so the host should stay in the game. **Play solo** works offline.

## Controls
| | Desktop | Quest / VR | Gamepad |
|---|---|---|---|
| Move | WASD, Shift to sprint | Left stick (click to sprint) | Left stick, LB |
| Look / turn | Mouse | Head, right stick snap-turn | Right stick |
| Shoot | Left click | Right trigger | RT |
| Reload | R | A | X |
| Swap weapon | Q / mouse wheel | B | Y |
| Buy / revive (hold) | E | X or left trigger | A |
| Start / restart (host) | Enter | A | Start |

## Credits
Zombie models by [Quaternius](https://quaternius.com), via [Poly Pizza](https://poly.pizza):
- [Zombie](https://poly.pizza/m/VlXjG0N8Eg): CC0 1.0 (walkers and runners)
- [Animated Zombie](https://poly.pizza/m/jkrEvQZb8J): [CC-BY 3.0](https://creativecommons.org/licenses/by/3.0/) (walkers)
- [Zombie](https://poly.pizza/m/22K0aSZkHV): [CC-BY 3.0](https://creativecommons.org/licenses/by/3.0/) (Brutes)

Guns and the survivor character are also by Quaternius via Poly Pizza, all CC0 1.0: [Pistol](https://poly.pizza/m/Jyn9qex4ba), [Shotgun](https://poly.pizza/m/DcNE0HVdW8), [Assault Rifle](https://poly.pizza/m/Bgvuu4CUMV), [Revolver](https://poly.pizza/m/9C26wSpMS0), [Bullpup](https://poly.pizza/m/iKAlIbHUFD), [SWAT](https://poly.pizza/m/Btfn3G5Xv4). Unused animation clips were stripped from some files to make them smaller.

Everything else (map, effects, sound) is generated in code.

## Development
```bash
npm install
npm run dev        # http://localhost:5173/last-light/ (also exposed on your LAN)
npm run test:sim   # headless smoke test: survival waves + a bot playing every released episode
npm run build
```
WebXR needs HTTPS (or localhost), so test the headset against the GitHub Pages build or use an HTTPS tunnel.

Pushing to `main` builds and deploys to GitHub Pages with `.github/workflows/deploy.yml`.

## Code map
- `src/server.js`: host-authoritative simulation (waves, zombie AI, scrap, lights). No DOM, so it also runs in Node.
- `src/story.js`: story-mode director that runs an episode's steps on the host
- `src/storyView.js`: objective beacons, pickups, props, subtitles and voice
- `src/api.js`: store, account and episode-download client (placeholder until the backend exists)
- `src/nav.js`: flow-field pathfinding and collision
- `src/net.js`: PeerJS host/join and the local loopback for the host
- `src/game.js`: client (rendering, input for desktop/gamepad/WebXR, weapons, buying)
- `src/world.js`, `src/models.js`, `src/fx.js`, `src/audio.js`, `src/hud.js`: map, models, effects, synthesized audio, HUD
- `src/config.js`: weapons, prices, map layout, and tuning
