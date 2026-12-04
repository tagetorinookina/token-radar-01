# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/tagetorinookina/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/tagetorinookina/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar that prices pre-token protocols from the snapshot's own figures: within each category, the median market-cap-to-TVL ratio of the protocols whose token already trades becomes the multiple a launch is priced at, and each pre-token protocol's implied value is its TVL times that multiple, adjusted for seven-day growth, time run with no token recorded, and chain breadth. The board ranks 120 protocols (the full 40-protocol watchlist plus 80 early finds below the floor), sets the already-trading protocols aside unranked, and gives every row a concrete farm plan with costs and time. The dashboard is a static page (board, per-protocol detail with the value build-up, filters and search) rendered from the same data the program writes.

## Run it

```sh
node main.ts --input /input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=myv96yns&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
