# Writing episodes

An episode is a JSON file. The host's browser runs it; friends who join receive everything from the host over the game connection, so they don't need to own or download anything.

`catalog.json` lists the episodes shown in the menu. Set `"free": true` for episodes anyone can play (e.g. a free pilot). Paid episodes will be served by the backend once it exists; see `docs/API.md`.

## Top-level fields
| Field | Meaning |
|---|---|
| `id`, `number`, `title` | Shown in the menu and HUD |
| `map` | Map id. Only `blackout-block` exists today |
| `level` | Default zombie toughness (like a survival wave number) |
| `fuelDrain` | % of fuel each light loses per second (0 = lights never drain) |
| `start` | `scrap` each player starts with, `lights` starting fuel for the 4 lamps |
| `next` | Teaser text shown on the "episode complete" screen |
| `cast` | Speakers: subtitle `color`, voice `pitch` and `rate` |
| `props` | Extra objects placed in the world. Types: `radio`, `fuelcan` |
| `steps` | The story, played in order |

## Steps
```json
{
  "objective": "Text shown in the HUD",
  "checkpoint": true,          // a wipe restarts from here
  "level": 2,                  // zombie toughness for this step
  "marker": [x, z],            // optional beacon (added automatically for reach/interact)
  "onStart": [ actions ],
  "timeline": [ { "at": seconds, ...action } ],
  "complete": { condition },
  "onComplete": [ actions ]
}
```

### Conditions (`complete.type`)
- `wait`: `seconds`
- `survive`: `seconds` (shows a countdown)
- `reach`: any player gets within `r` of `x`,`z`
- `interact`: a player holds the use button for `hold` seconds within `r` of `x`,`z`; `label` is the prompt
- `collect`: walk over every point in `items` (`[[x,z], ...]`); `label` names the item
- `kill`: `count` zombie kills during the step
- `clear`: every zombie spawned so far is dead and nothing is queued

### Actions (`do`)
- `say`: `who`, `text` (subtitle plus synthesized voice)
- `msg`: big centre text
- `spawn`: `count`, `types` weights (`walker`/`runner`/`brute`), optional `at` points, `hp` multiplier, `interval`
- `horde`: continuous spawning at `rate` per second up to `max` alive; ends when the step ends or on `stopHorde`
- `light`: set lamp `light` (0-3) to `fuel`
- `scrap`: give every player `amount`
- `give`: give every player `weapon` (`shotgun`, `rifle`, `magnum`, `lmg`)
- `clearZombies`

Map coordinates run from -30 to 30. Lamps are at (±7, ±7). Run `npm run test:sim` after editing; it plays every released episode with bots.
