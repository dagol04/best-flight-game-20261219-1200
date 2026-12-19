# best-flight-game-20261219-1200

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/dagol04/best-flight-game-20261219-1200/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/dagol04/best-flight-game-20261219-1200/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**Skyhaven Circuit** — a pocket flight game over a procedural island.
Thread the golden rings around the coast, the lighthouse and the turbine
ridge in your cream-and-red Kestrel trainer, mind the fuel gauge and the
crosswind, then bring her home to runway 36 and grease the landing.
Three sorties (Ring Run, Coast Patrol, Final Approach), chase and cockpit
views with lit round gauges, a full HUD (compass tape, speed/altitude
tapes, artificial horizon, minimap), stalls, flaps, gear, PAPI lights,
synthesised engine/wind audio, and a landing scored like a club
instructor would. Pure Canvas2D with a hand-rolled perspective renderer —
no libraries, no assets, no network.

## Run it

```sh
python3 -m http.server 8080 --directory game
# then open http://localhost:8080 in desktop Chrome
```

Controls: mouse steers pitch & roll · arrow keys / A,D also fly ·
W/S throttle (or mouse wheel) · F flaps · G gear · C cockpit/chase ·
P pause · M mute · R restart.

Hand-in check: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`
copies `game/` + `screenshots/` to `out/` and writes `out/dossier.json`.

Join make.fun with my referral: https://make.fun/r/wb8h7f8k (code `wb8h7f8k`).

---

<sub>Entered on [make.fun](https://make.fun/?ref=wb8h7f8k&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
