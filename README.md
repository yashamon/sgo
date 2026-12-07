# SGo

Simultaneous Go: both players choose a move at the same moment, and the stones land together.

**Project status.** The website is fully operational with no known bugs, but the networking and the interface are
still loose. The rules engine, on the other hand, is specified in
[Lean](https://yashamon.github.io/web2/papers/sgoleanformalization/), and the Rust engine is tested against Lean's
runnable rules: the turn, the alive sets, the checkmates ([docs/checkmate.md](docs/checkmate.md)). It should be
bulletproof. Major remaining work: finish training the chain of neural-net Nash bots on all board sizes.

**Play: <https://redstonego.org>**

The game is from the paper [*Simultaneous Go via objective quantum reduction*](https://yashamon.github.io/web2/papers/sgo.pdf).[^rules]
You play against PNash bots (on 9×9, 11×11, 13×13 and 19×19), Nash nets that play mixed strategies (on 11×11), and
the paper's Monte Carlo agents, or against a person online, casual or rated.

The game runs in the browser: the rules engine, the nets and their search. The server connects the players, keeps the
accounts and referees rated games. One source builds three forms: the website, an Android app that wraps it, and a
claude.ai artifact.

## Nash bots

Both players move at once, so each turn is a matrix game, and the best play is often a mix of moves (von Neumann's
minimax theorem). A bot that always plays its most visited move can be read. The Nash bots search with regret
matching at every node, as Monte Carlo tree search for simultaneous moves does (Hart and Mas-Colell 2000; Lanctot,
Lisý and Winands 2013; Lisý, Kovařík, Lanctot and Bošanský 2013), learn the resulting mixes in self-play in the manner
of AlphaZero, and draw their move from the mix. The theory, the details, what is measured, and the references:
[docs/nash.md](docs/nash.md).

The PNash (pseudo-Nash) bots are nets of plain self-play, each player playing his most visited move, with a double
oracle at the root of the search in play: each player's most visited moves make a table of pairs, valued by the
search; the table's game is solved for each player's mix, short rounds look for an answer to the other's mix that the
table lacks (McMahan, Gordon and Blum 2003; Bošanský et al. 2013), and the move is drawn from the mix
(`engine/src/search.rs`, `DoRoot`).

## Layout

| Folder | What |
|---|---|
| `src/` | the page |
| `engine/` | the rules engine and the search, in Rust, built to WebAssembly |
| `worker/` | the server: a Cloudflare Worker with Durable Objects |
| `web/` | the built website, with the nets |
| `dist/` | the built claude.ai artifact |
| `android/` | how to make and publish the Android app |
| `tools/`, `test/` | the build script, a local server, the tests |

## Build and run

```
python3 tools/build.py          # builds web/ and dist/
node tools/devserver.mjs        # the site and its server, at http://localhost:8787
```

## Test

```
node test/server.test.mjs                       # the server; no browser needed
node test/run.cjs                               # the browser tests; they need Playwright
node test/mate.node.cjs                         # checkmate; no browser needed
node test/net.node.cjs                          # the nets' forward pass; no browser needed
sh engine/test/run.sh src/wasm/engine.wasm      # the engine; needs Rust
```

## Deploy

```
python3 tools/build.py web
npx wrangler deploy
```

This needs a Cloudflare account, and `npx wrangler login` once. The address is set in `wrangler.jsonc`.

## More

[docs/notes.md](docs/notes.md) has the details: online play, the count, accounts and rated games, the clock, the engine
and its tests, and the measurements. [docs/checkmate.md](docs/checkmate.md): checkmate, its count and its proof in
Lean. [docs/nash.md](docs/nash.md): the Nash bots.

## Support

SGo is free and has no ads. You can support its development through PayPal, in [Mexican pesos](https://www.paypal.com/donate/?hosted_button_id=WDGQAJ5A8H4WG) (recommended: the account is in Mexico) or [US dollars](https://www.paypal.com/donate/?hosted_button_id=EWNX83CMA5RZU), one time or monthly, by bank transfer in Mexican pesos (CLABE `012090015042432263`, to Yakov Savelyev), or in Bitcoin: `bc1quu5yf02cjz4w7jgu62aj7agjp5tl7vt3pqylhr`.

## Licence

AGPL-3.0 (see `LICENSE`). Whoever runs a changed version of the site or of its server for others must offer them its
source. `src/qr.js` keeps the MIT notice of Project Nayuki's QR Code generator.

[^rules]: The game's rules add four rules to the paper's, to make the resolution more intuitive and to end games
    sooner. The suicide clause (rule 2.2 of the rules sheet): when both players choose a point where one player's
    stone would be a suicide and the other's would not, the other's stone is placed. Decoherence (rule 5.5): at the end
    of a turn, a q-group without liberties next to stones of one color only, none of them without liberties, takes that
    color. The ending (rule 6.3): both players passing opens the count only on the second turn in a row. Checkmate
    (rule 6.4): after every turn each player's count is made, harsh on him; a count that wins ends the game. The count
    and its proof: [docs/checkmate.md](docs/checkmate.md).
