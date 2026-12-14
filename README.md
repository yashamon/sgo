# SGo

Simultaneous Go: both players choose a move at the same moment, and the stones land together.

**Project status.** The website is fully operational with no known bugs, but the networking and the interface are
still loose. The rules engine, on the other hand, is specified in
[Lean](https://yashamon.github.io/web2/papers/sgoleanformalization/), and the Rust engine is tested against Lean's
runnable rules: the turn, the alive sets, the checkmates ([docs/checkmate.md](docs/checkmate.md)). It should be
bulletproof. Major remaining work: the 19×19 line under the game's rules is in training.

**Play: <https://redstonego.org>**

The game is from the paper [*Simultaneous Go via objective quantum reduction*](https://yashamon.github.io/web2/papers/sgo.pdf).[^rules]
You play against PNash bots (on 9×9 and up) and the paper's Monte Carlo agents (on 5×5 and 7×7), or against a person
online, casual or rated.

The game runs in the browser: the rules engine, the nets and their search. The server connects the players, keeps the
accounts and referees rated games. One source builds three forms: the website, an Android app that wraps it, and a
claude.ai artifact.

## PNash bots

Both players move at once, so each turn is a matrix game, and the best play is often a mix of moves (von Neumann's
minimax theorem). A bot that always plays its most visited move can be read. The site's bots are PNash (pseudo-Nash)
bots: a net of plain self-play with a mixing search on top.

**The nets.** Each board has its own: a residual net of 10 blocks and 128 channels with global pooling, trained from
scratch on that board by self-play, in the manner of AlphaZero. In self-play each player's move is drawn from his
search's visits early in a game, then the most visited one is played. The targets are each player's visit shares and
the game's result.

| Board | Bots, every fourth generation | Training |
| --- | --- | --- |
| 9×9 | g60 down to g4 | the game's rules, from scratch |
| 11×11 | g40 down to g4 | the game's rules, from scratch |
| 13×13 | g40 down to g4 | the game's rules, from scratch |
| 19×19 | g31, then g28 down to g4 | the paper's rules (a line under the game's rules is in training) |

On 5×5 and 7×7 the opponents are the paper's Monte Carlo agents.

**The search.** A decoupled search, 100 simulations a move unless Search asks for more. In the last part of it a
double oracle runs at the root (`engine/src/search.rs`, `DoRoot`): each player's most visited moves make a table of
pairs, valued by the search; the table's game is solved for each player's mix; short rounds look for an answer to the
other's mix that the table lacks (McMahan, Gordon and Blum 2003; Bošanský et al. 2013); the game is solved again, and
the move is drawn from the mix, without its shares under 5%. So a bot does not always play the same move in the same
position. Against the same net playing its most visited move, at 100 simulations, they score 60% on 9×9, 64% on 11×11
and 69% on 13×13. An earlier line trained with regret matching at every node of the search, the Nash nets:
[docs/nash.md](docs/nash.md).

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
Lean. [docs/nash.md](docs/nash.md): the Nash nets, an earlier line of bots.

## Support

SGo is free and has no ads. You can support its development through PayPal, in [Mexican pesos](https://www.paypal.com/donate/?hosted_button_id=WDGQAJ5A8H4WG) (recommended: the account is in Mexico) or [US dollars](https://www.paypal.com/donate/?hosted_button_id=EWNX83CMA5RZU), one time or monthly, by bank transfer in Mexican pesos (CLABE `012090015042432263`, to Yakov Savelyev), or in Bitcoin: `bc1quu5yf02cjz4w7jgu62aj7agjp5tl7vt3pqylhr`.

## Licence

AGPL-3.0 (see `LICENSE`). Whoever runs a changed version of the site or of its server for others must offer them its
source. `src/qr.js` keeps the MIT notice of Project Nayuki's QR Code generator.

[^rules]: The game's rules change the paper's in nine ways, to make the resolution more intuitive and to end games
    sooner. The captures (rule 4 of the rules sheet): the paper's Condition 2 is dropped, and a q-stone next to removed groups of both
    colors stays a q-stone (rule 4.4). No suicide (rule 1.5): a move where the player's stone would trap nothing and its
    group would have no liberty is not allowed (before, a suicide was allowed, and at a conflict where one player's stone
    would be a suicide and the other's would not, the stone there became the other's). Decoherence (rule 5.1): at the end
    of a turn, a q-group without liberties next to stones of one color only, none of them without liberties, takes that
    color. A single stage: a turn's captures read the turn itself as "this turn" only (the paper's later stages, which
    read earlier turns, are gone). The plain capture (rule
    4.1a) leaves out the capturer's stone placed this turn: it does not block, so two new stones that take each other's
    last liberty are both captured when no other stone blocks. Red stones block the plain and the suicidal capture only by the
    Ko clause: a red stone placed this turn, next to the group and trapped by the group's color. A red stone placed
    earlier blocks neither. The capture at a conflict: on a turn that places a red stone, a group trapped on
    this turn is captured when the red stone is not trapped by the group's color, or is trapped by the other color too;
    two groups that share their last liberty are both captured when both players take it on the same turn and the red
    stone there is trapped by both colors, or by neither. The rules
    sheet prints all of this as three rules for a trapped group: 4.1 when no stone placed next to it this turn is red
    (the plain and the suicidal capture), 4.2 when that stone is red, 4.3 for a group left standing earlier. The ending (rule 6.3): two pseudo passes in a row end the game, counted as it stands, and so does turn 1000; End game opens a count, once. Checkmate
    (rule 6.4): after every turn each player's count is made, harsh on him; a count that wins ends the game. The count
    and its proof: [docs/checkmate.md](docs/checkmate.md).
