# SGo: notes

The details behind the [README](../README.md): how the parts work, and what was measured.

## Three forms

SGo comes in three forms, built from the same source:

| Form | Where | Online play | Saved games |
|---|---|---|---|
| Website | Cloudflare: the Worker in `worker/` serves `web/` | this site's game server | in the browser; with an account, on the server |
| Android app | a Trusted Web Activity around the website (`android/`) | same | on the phone |
| claude.ai artifact | `dist/sgo-arena.html`, published on claude.ai | claude.ai rooms | the viewer's claude.ai account |

On an iPhone or a desktop, open the website; it can be added to the home screen and then works offline against the bots.

The game is the paper's rules, which the code calls rule D, with the game's nine changes: the ban on suicide (1.5: a
move that would be a classical suicide is not legal; Lean SgoBan), the decoherence (5.1), the ending by two pseudo
passes in a row (6.3: a pseudo pass is a double pass, or a turn that leaves the board, stamps included, as it was; the
game ends, counted as it stands; it ends so after turn 1000 too, the turn cap: rules.rs TURN_CAP, server.js and referee.js
TURN_CAP, checked alike by tools/build.py; a presence holds the moves of 1000 turns, and a room's message 3,600 characters), checkmate (6.4; under the ban the attacker's alive sets are read by Benson's
condition, Lean SgoCountB), and the simplified captures (rule 4 without the paper's Condition 2; a q-stone next to
removed groups of both colors stays a q-stone, 4.4; Lean SgoSimp), and the single stage (a turn's captures read the
turn itself as "this turn" only; the paper's later stages, which read earlier turns, are gone; Lean SgoSimp.resolveTurnS1,
SgoSite.resolveTurnSite1, every checkmate theorem stated for it), the plain capture leaving out the capturer's stone placed this turn (4.1a)
and red stones blocking the plain and the suicidal capture only by the Ko clause (a red stone placed this turn, next to the group and trapped
by the group's color; a red stone placed earlier blocks neither; Lean SgoSimp.capCond3K, capCond5K), and the capture
at a conflict (4.2: on a turn that places a red stone, a group trapped on this turn is captured when that stone is
not trapped by the group's color, or is trapped by the other color too; Lean SgoSimp.capCondM,
SgoKoPrint.isCapturedS_conflict). The rules sheet prints the capture rule in three rules for a trapped group G,
without a Ko clause: 4.1 when G is trapped on this turn and no stone placed next to G on this turn is red (4.1a the
plain capture, 4.1b the suicidal capture), 4.2 when a stone placed next to G on this turn is red (it is not trapped
by G's color, or it is trapped by the other color too: the Ko defense is the case that fails), 4.3 for a group left
standing (the old 4.2). 4.1 needs "trapped on this turn": without it a standoff would be captured on the next turn,
and a stone of this turn inside G with none next to it would be read otherwise (Lean SgoKoPrint, header). Lean proves this
is the game's test at every round of a turn (SgoKoPrint.sheet_print, sheet_rule). The banner names 4.2 for every
capture of a group trapped on this turn while the red stone of the turn is red (12-rules.js firedLines). The numbers
in the comments on older levels, here and in the engine, are the sheet's of their time: 4.1 the plain capture, 4.2
the group left standing, 4.3 the suicidal capture, 4.3a the capture at a conflict. The level
`cm` 10, the engine's flags 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384 and 32768 with checkmate after every turn.
The rules of the levels before are the engine's switches (placeOf). The claude.ai artifact keeps them: a record is
played under the rules its header names (a header that names none: the paper's rules; moves without a header line:
the current rules), and a game kept in the browser under the level it was played at. The website plays the current
rules only (`SWITCHES` in 01-board.js is off there): every record, and every game kept in the browser or with the
account, is read under them, with a notice; one whose turns do not replay is not opened. Two exceptions on the
website: an online game goes by the level its two pages agreed on, and a page lets in no other than the current one
(13-online.js `cmKnown`; a rated game in progress across a deployment keeps the referee's level); the fixed demo game
of a first visit is a recording of level 5 (08d-demo.js). Under the switches, games of the
levels before keep their rules: levels 1 to 4 had the suicide clause (the engine's flag 32: a conflict where one
stone would be a suicide and the other not gives the other's) in place of the ban, levels 1 to 5 the later stages,
levels 1 to 6 read 4.3 on chains and red groups apart, levels 1 to 7 let the new stone block 4.1, levels 7 and 8 read 4.3 on groups of trappers (the black and the red stones next to a white group, joined by adjacency), and levels 1 to 8 let every trapped red stone next to a group block its capture by 4.1. With a single stage the rules sheet no longer speaks of
stamps: the rules read only which stones were placed this turn (the same thing, as no stamp exceeds the turn's
number; a pseudo pass compares the board alone, as a stone keeps its stamp and a point emptied this turn is not filled
again on it). The engine keeps the stamps: the records of older levels read them, and the option Stamps shows them. The page does not name rule D. The paper's variants A and B
(section 8) are not played: the page offers no choice of rule, a record of another rule is refused, saved games of
those rules are not listed, and the game server takes rule D only. The engine keeps them. A record that names no
rule is read under D.

## Layout

- `src/`: the page. `page.html` (layout, styles, rules sheet), `page/*.js` (the page code: one function, cut into
  files by section and joined by the build in the order of their names), `engine_wasm.js` and
  `wasm/engine.wasm` (the engine, built from `engine/`), `znet.js`, `zgpu.js` and `wasm/net.wasm` (the nets' forward
  pass on the CPU and the GPU; `net.wasm` is built from `engine/net`, in Rust), `server.js` (the bots), `coach.js` (assisted mode, AI assist and Analyse game), `life.js`, `puzzles.js` and `puzsolve.js` (life and death: the alive sets, the puzzles and White's answers in them
  of Training). For the website:
  `standalone.js` (the link to the game server, identity, offline cache of the nets; the build puts it into the
  site's page, so a page and its script are always of one build), `sw.js` (the service worker), `privacy.html`,
  `_headers`.
- `engine/`: the engine, in Rust: rules, scoring, random play, the Monte Carlo agents, the search of the nets, and
  checkmate (the count of rule 6.4, the same code the trainer plays by). See
  "The Rust engine".
- `web/`: the built website, with `web/nets/` (the nets' weights, base64) and `web/icons/`.
- `worker/src/`: the game server. `room.js` is the room logic; `index.js` runs it in a Cloudflare Durable Object, one
  per room (the lobby, and one per game), with the WebSocket Hibernation API.
- `tools/`: `build.py` (builds `web/` and `dist/`), `devserver.mjs` (the website and the game server on your own
  computer, for testing), `make_icons.py`, `znet_pack.py` (packs a trainer checkpoint into a net file), `znet_q8.py`
  (a net file in 8 bits a weight), `get_fonts.mjs` (the fonts, to be served by the site itself).
- `test/`: the tests. `run.cjs` plays the browser tests (`*.test.cjs`); `server.test.mjs` tests the game server's
  logic without a browser.
- `android/`: how to make and publish the Android app, and the store graphics.

## Build

```
python3 tools/build.py          # web/ and dist/sgo-arena.html
python3 tools/make_icons.py     # only when the icon changes
```

The build takes the engine as built: `src/wasm/engine.wasm`. It changes only when `engine/` changes ("The Rust engine").

## Test on your own computer

```
node tools/devserver.mjs        # then open http://localhost:8787 in two browsers (or a normal and a private window)
```

The browser tests play through the app: bot games, the count, records, resignation, the clock, options, the rules
sheet, online play between two to four browsers (find opponent, invite, join, the invite link, the clock by the
server's stamps, time-outs), accounts with passkeys and rated games (a virtual authenticator),
a net game and the coach, the sandbox and the puzzles. They need Playwright once (`npm i -D playwright`, `npx playwright install chromium`).

```
node test/run.cjs               # all; a name selects (node test/run.cjs clock); --slow adds a three-minute test; it builds first (--no-build: not)
node test/server.test.mjs       # the server alone: Glicko-2, passkey checks, the referee (no browser needed; it builds first)
node test/life.node.cjs         # life and the puzzles (no browser needed; "Training: life and the puzzles")
node test/lessons.node.cjs      # the tutorial on the engine (no browser needed; "Training: the tutorial")
node test/frame.node.cjs        # the nets' agents see the board from their own side (no browser needed)
node test/mate.node.cjs         # checkmate: its properties, and the engine's count against the JavaScript reference
node test/net.node.cjs          # the nets' forward pass (src/wasm/net.wasm): the stored hash of its numbers
node test/demo.node.cjs         # the fixed demo game replays at its level: every move legal, checkmate on the last turn
sh engine/test/run.sh src/wasm/engine.wasm      # the engine (needs Rust; see "The Rust engine")
```

## Deploy the website and game server (Cloudflare)

One time:

1. Create a free account at <https://dash.cloudflare.com>.
2. Install Node.js (LTS) from <https://nodejs.org>.
3. In this folder: `npx wrangler login` (opens the browser to authorize).

Every time:

```
python3 tools/build.py web
npx wrangler deploy
```

The site's address is `https://redstonego.org`, a domain of the Cloudflare account, set in `wrangler.jsonc` (`routes`
and `CANONICAL`). The Worker forwards every other address to it (`www`, and its own
`https://sgo.yashamon.workers.dev`), so that every visitor uses one address: saved games, sessions and passkeys belong
to an address. `sgoplay.com` (at Namecheap; Cloudflare refuses to host it) is forwarded there by its registrar. The free plan
covers the static site, the Worker and the Durable Objects of a small game server; idle rooms cost nothing, thanks to
WebSocket hibernation.

## Speed

- The page paints before its fonts arrive. The website serves its own font files (`web/fonts`, from
  `tools/get_fonts.mjs`) and names them in the page. The claude.ai artifact takes them from Google Fonts: there the
  font stylesheet is added by script, so a slow or blocked `fonts.googleapis.com` does not hold the page back.
- A net is megabytes of text. It is decoded in a worker, and the board's wood grain is drawn in one, so the page stays
  responsive while they load.
- The service worker answers with the cached page when the network takes more than two seconds, and at once when
  offline; the fresh copy is kept for the next load.
- The GPU is timed once per browser and the result kept for a week.
- By default a click plays a move at once and a turn appears without animation. Options (in the page's header)
  turn the two-click selection and the animation back on; the animation adds about half a second to every turn.

## Online play

New game, Person. Find opponent pairs two players who look for the same board and clock: the first one opens a
game and waits, the next one joins it, and two who start at the same moment meet in the game whose code comes
first. A casual game needs no account: the opponent is the next player who comes. Invite opens a game with
the chosen board and clock and shows its code, and on the website a link (`/?join=CODE`) that opens straight into
the game. Join takes a code, or an open game from the list; anyone on the site can join one. The page connects to the server only then, or to come back to an online game. Each player has a
random secret kept in the browser; the server shows the others only a hash of it, so nobody can take another
player's seat. Moves are sealed: each player first publishes a hash of the move with a random salt, and reveals it
only when both have sealed. The server relays; it stores nothing once the players disconnect.

A sealed turn cannot be taken back. A page whose move is sealed neither asks for a count nor resumes play, and a
reload keeps the sealed move. A page that does either after the other move was revealed has seen that move: a casual
game stops there (the other page takes nothing more from it), and a rated game is ruled by the referee (below).

Every player is Black on its own board, against a bot and against a person. The rules treat the two colors alike
(463,502 random turns under rules A, B and D, played with the colors swapped, gave mirror positions every time), so
no color is chosen, and the two boards of an online game are mirror images in the colors.

At the count the site marks the stones it judges dead, and the players may change the marks. On 9×9 the net g60
judges, alone. It plays the position out up to fifty times: twice with search, and 48
times by its policy (fewer on an emptier board where there is no GPU; a count late in a game has them all). Neither
side passes while it has a move, and a group is marked dead where its points went to the other side in at least 98%
of the playouts. On the other boards, and where the net cannot be loaded or has no answer within forty seconds,
random playouts judge. Online the two pages judge separately; where they differ the host's marks stand.

In these playouts no player fills its own single eye. The playout policy of the agents allows that move only where
the stone connects a chain that has its last liberty there to a chain that keeps another one. (A group whose last
liberty is its eye does not fill it: under the game's rules that is a suicide, which is not allowed (1.5: the move
counts as a pass, and a stone the opponent plays there on the same turn is placed alone). Under the paper's rules the two stones made a q-stone
there, which blocked the capture; the policy offered that fill until 12-04.) A count credits no group with one eye.
One eye is no life; two are (the genus two condition). Before this rule the judges took a group with one eye inside the opponent's wall for
alive, and a bot then refused a count that marked it dead. Checked on such a game (three positions, 50 playouts
each): exactly the stones inside the wall died, in every playout, and no stone of the wall.

A bot agrees to a marking that counts no better for the user than the site's own with, besides, the bot's own
groups that died in more than half of the playouts: it gives up what is probably dead, and does not ask the user to
give up more than what is surely dead.

Two pseudo passes in a row end the game, counted as it stands (rule 6.3), with no stone taken off, as the bots'
training counts: a player who passes with dead stones in his area should capture them first. A count opens only by
End game (before level 3, a double pass opened one too), and it can be disputed once: when it ends in play resuming
(a player resumes, or a bot does not agree), End game is no longer offered. So a count cannot be offered and
disputed again and again, and nobody can end the game alone. The turn of the dispute is kept with the game (`disp`; a record's `Disputed` line).

An earlier version let three judges vote (the net with search, its policy, random playouts). The measurement that
chose it, on 22 positions, predates the rule above and is not repeated for the present method.

Resign gives the game up (two clicks). While the tab is in the background, its title says when the opponent joined
or chose, or a turn was played; with the Sound option a knock is heard too.

## Accounts and rated games

Website only (the claude.ai artifact has no server of its own, so it stays casual). The Sign in button at the top
opens the account: a name and a passkey (WebAuthn). Signed in, "Your games" (bot games and online games) is kept with
the account on the server, up to 500 games, and shows on every device; games played before signing in move to the
account, and signing out takes the account's games out of the browser. There is no password and no e-mail; the server keeps the passkey's public key and
checks a signature at every sign-in. Add a passkey on each device. A recovery key (Create recovery key; 64 letters
and digits, as Signal's, shown once, kept on the server as a hash) opens the account when every passkey is lost. The key alone is
asked for, no name: it puts a new passkey on the device at hand, removes the old passkeys and sessions, and is
replaced by a new key. Making one needs the passkey's signature, not just a session.
Without a recovery key, losing every passkey loses the account. "Add another browser or device" gives a one-time link (a code of 80 bits, good for ten minutes, kept as a
hash), shown also as a QR code (`src/qr.js`, the site's own generator): opened in a browser that shares no password
manager with this one (Chrome, for a Google passkey), or scanned by a phone's camera, it lets that browser or phone
make its own passkey for the account. "Add a phone or security key" asks the browser itself for a passkey that is not
kept on this computer (its own QR code and Bluetooth, or a USB key); on Windows the system's dialog decides what is
offered. The account lists its passkeys (where each was made,
when it was added and last used, whether it is synced), and any one can be removed, with the sessions it opened; the
last one cannot. Adding or removing a passkey, making or removing the recovery key and deleting the account need a
passkey's signature from the last ten minutes: a session alone is not enough, and the page asks the passkey to sign.
A passkey belongs to the site's address: moving the site to another domain later orphans the passkeys, unless the
old and new addresses are linked (`/.well-known/webauthn`, "related origins").

New game, Person, Rated: needs an account and a clock. Find opponent then pairs rated seekers, the nearest
rating first, with a window that widens while you wait (150 points, 60 more a second, anyone after twenty seconds).
An invited game can be rated too. A player without an account cannot join a rated game.

The server referees a rated game (`worker/src/referee.js`) from the same messages the two pages exchange: it checks
every reveal against its seal, plays the turns on its own board with the Rust engine, keeps the clock, and decides
the result: a count both agree to, the rules' own endings, a resignation, time, or a broken protocol. Nothing is rated
before the first turn is complete: leaving then aborts the game (after twenty seconds away). After that, leaving
loses: starting a new game resigns the rated one. A player away from a count for two minutes loses. The referee
opens no count for a player whose move is sealed, and takes no resumption without a count. Once both moves are
sealed, each player has two minutes to reveal its own (a page does so at once), and the time from the second seal to
its reveal, beyond two seconds, is charged to its clock: a player who has seen the other's move cannot hold its own
back to think for free. The one who holds its move back past its time, or the two minutes, or left, loses on time; if
neither revealed, the one who was there to reveal and did not loses, and with both there or both away nothing is
rated. Two pseudo passes in a row end the game, counted as it stands (rule 6.3); after a count that ended in play
resuming the referee takes no count offer.

The server limits what one address may ask of the accounts: 40 sign-ups, sign-ins, link codes and recovery keys in
ten minutes, and 10 new accounts an hour (`PER_IP` in `accounts.js`). The list of games in progress holds 500 games
at most; a rated game takes the place of a casual one.

Ratings are Glicko-2 with Lichess's settings (1500 at the start, deviation 500, a "?" while the deviation is over
110), one rating per board size (`worker/src/accounts.js`). The leaderboard lists settled ratings with five rated
games or more and a rated game in the last thirty days. Accounts and ratings live in one Durable Object (`Accounts`).
Delete account, in the account's dialog, removes the account at once, with its saved games; `/delete-account.html` says how (Google Play asks for it).

## Watching

Website only. Watch a game, under New game, lists the online games in progress, the highest rated first: the mean of
the two players' ratings on that board; the one rating where only one player has an account; games between players
without accounts last. A game's room tells the list when the host has paired a guest and both are here, and takes the
game off when it is over or a player has left (`liveOf` in `worker/src/room.js`; the list is kept with the accounts,
`GET /api/live`). A rated game stays listed while its referee has no result. An entry no room renewed for three hours
is dropped, and a spectator who comes to a room makes it say its state again, so an entry left by a room that died
clears itself.

A spectator joins the game's room on a connection marked as watching (`w=1`). The server takes no message from it and
does not list it; the players see only how many are watching. A room takes sixty spectators, apart from its players'
eight connections, and one address has a share of each (four of a game's players' connections, eight of its
spectators', forty of the lobby's 400; an IPv6 address counts by its /64). A game room full of players' connections
makes way for a newcomer (`room.js`, `makesWay`): first a connection that set no presence, then any other that is
neither the host's (it publishes the game as its host) nor the guest's the host paired, nor in a rated game under way
one signed in as one of its players; of these, those of the address that holds the most connections in the room go
first, then the oldest. Then the oldest of the rated player who holds more than two. So connections that are no
player's (an address filling the room with presences of its own) never keep a player out of its game. The lobby takes
as a presence only an open game of short fields (`lobbyPresence`); anything else is no presence, and is not listed or
sent. It sends a newcomer the list alone, and everyone the list only when what it lists changed, at most four times a
second (index.js `soon`). A full lobby makes way for a newcomer: the oldest idle connection of an address that holds
more than four. A room's events are queued and each is given the time it came (index.js `run`), so a seal held up
behind other events is stamped when it came. A sign-in (`{t:'a'}`) is looked up before it is queued, at most once
every two seconds a connection, so the call to the accounts never holds up the room. A game's entry in the list of
games in progress is told at once when the game begins or ends, and its changes (names, ratings) at most every ten
seconds. The spectator's page reads what the players' pages publish to each other (`src/page/13w-watch.js`):
the moves revealed, the seal of the turn in hand, the count, a resignation, a loss on time, and in a rated game the
referee's view. So a move is seen when both players have revealed it, never before. The board is the host's: the host
is Black. For spectators the players' pages also say the turn counts after which play resumed (`rm`), the clocks at
the start of the turn (`bk`) and that the game is over (`ov`). The clocks of a rated game are the referee's; those of
a casual game are read from `bk` and the server's stamps, as the players' pages compute them.

## Zen mode

An option, off by default (the page of a game in progress is plain already; zen mode is mostly for a phone, the Android app). A click on the board of a game in play (the click still plays its move) leaves the board
alone: the header, the side panel, the players' line with the clocks and the score, the message and the buttons under
the board all go. The board takes the window: its height or its width, whichever is less (`fitZen` in
`src/page/14-input.js`). Small buttons stay at the right (Sandbox, What the rules did, Exit zen mode, Stamps, and in assisted mode Ask coach), under the title (its Rules). Stamps, as in play the button under Zen mode, turns the stamps on the stones on or off (the option Stamps). The title and the buttons are faded until the pointer is on one; What the rules did, while on, is not. Where the window is wide enough for the board and the
buttons side by side, they are a column at mid height; the board stays in the middle if they fit at its right, and
otherwise moves left by what they need. In a narrower window they are a row under the board, at its right end. They
are not in a corner of a wide window: other programs draw their own overlays there. "What the rules did", or its key, shows the banner of the last turn
next to the buttons: under them where there is room, else above them. The key again or the next click on the board puts it
away. "Exit zen mode", or Esc, brings the page back. In assisted mode a third button, Ask coach, or its key, stands with
them; the coach's answer shows where the banner does. A count and the end of the game bring the page back too. In zen mode
there is no button to pass: the key P passes, as always when the board has the keyboard. The clocks of a timed game stay as well, in larger figures than the buttons: right next to the board at mid height
where the buttons are a column (above the buttons, in their column, when there is no room between), and at the left
end of the row under the board otherwise. Online the opponent's clock stands above the user's, each with a dot of its
color. On a touch screen the
buttons do not name the keys. The keys are options (Options, Keys: Alt+B for Sandbox, Alt+W for What the rules did, Alt+A for Ask coach): a click on a key's button, then the next key or combination
pressed becomes it (`comboOf` names it: `Alt+W`, `Ctrl+Shift+F2`, `R`). They start as Alt+W and Alt+A. A bare letter
is taken by keyboard extensions of browsers (there r reloads the page), and the overlays of graphics drivers hold
Alt+R and Alt+Z; a combination another program holds never reaches the page. The board's own keys and Esc are
refused, and so is a key another action has. The browser tests run with the option off, except the tests of zen mode. Stored prefs carry the version of the defaults (`pv`): prefs stored before zen mode went off by default (pv 3) take the new default.

Training is a button under New game with three sub-buttons, Tutorial, Sandbox and Puzzles ("Training" below).

The sandbox is self play on the board last chosen in New game: the user chooses both moves of every turn, Black's first, and the
turn is played in the page (`selfCommit`, 08-games.js); no bot is asked, there is no clock and nothing to resign. The
AI assist button turns the coach's search of the position in play on (`coach.js` `analyse`): the coach's moves for both
sides and Black's winning chance, in a box under the board, with the board showing the side whose move is being
chosen. It is the sandbox's alone (`assistOK`, 04-coach.js); a game over or a record has Analyse game. The coach
follows the board side: on 9×9 its net is g60 (`TOP9`), on 11×11 and 19×19 the last net of that side's line
(`coachNet`), with fewer simulations; Analyse game uses it too. Assisted mode stays on 9×9.

Analyse game (the game analysis: coach.js `fullAnalysis`, 04-coach.js `fgaCalc`, 05-count.js `renderFga`, 10-drawing.js
`fgaMarks`) is the one analysis button, in the replay bar. It takes every turn of a finished game, a record, an online
game over or a sandbox, on a board with a net (9, 11, 13, 19), and searches the position before it once from each
side (as that side sees it). A move is judged against the other side's likely moves
(the search's spread), never against the move the other side then played: its loss is the winning chance the best
move kept less the chance of the move played (`moveValue`). Marks: ?? a loss of more than 15 points, ? more than 6, ?!
more than 3; ! the best move by 10 points or more over the next best visited 8 times or more (the only good move); !!
such a move that the net's policy alone gave less than 5% (found by reading, not by instinct). Luck: when Black's
winning chance after the turn differs by 15 points or more from the chance before it less Black's loss plus White's,
the two moves met in one side's favor; the turn list says "luck".

The analysis is a view of the page (`st.fgav`, `body.fgaon`), which Exit analysis leaves (the button itself, pressed, and
a button of the panel). Its panel stands at the right of the board in the place of Your games, above the turns (under
the board on a narrow window): Black's winning chance after every turn as a graph (a click goes to that turn) and the
turn on view (both moves, the luck). Under the turns: each player's marks and mean loss, and the five biggest swings
(10 points or more), each with the move or the luck that did most of it. New game and the rest come under them. The
right column is wider there when the window has the room beside the board at its full size, so the board moves left.
The turn list carries the marks. Nothing is added under the board. On the board, at the position on view: the marks
of the turn just played at the corner of its stones (at a point both played, Black's at the left), and each side's
top moves as numbered translucent stones (`FGA_TOP` 3 in coach.js: the most visited; the second and third from 8% of
the visits; a point both sides want is one stone in two halves, Black's number at the left). The pointer on a
numbered stone (a tap, by touch) shows its winning chance when the other side plays its own first choice: a second
search of the side's, with the other side's move fixed at the root (half the simulations; a top move that search
visits less than twice takes the net's value of the position after the two moves). The two first choices against each
other are one pair of moves, with one value, the mean of the two sides' own. The numbers of the stones are by the
visits, so a second choice can show a higher chance than the first: the first is the best against all of the other
side's likely moves, the chance shown is against one of them. The analysis fills in turn by turn; Stop keeps what it
found, and Continue goes on from there (`from`). In a sandbox in play it follows the line: a turn played is analysed
by itself, and after Undo the turns before stay (`fgaFollow`, `fgaCut`); AI assist stands aside meanwhile. It is kept
with the game while the page is open (not saved), so Analyse game pressed again shows it at once. Simulations a
search: 200 on the GPU and 64 on the CPU on 9×9, 100 and 32 off it. With the analysis on view (or AI assist on) an
evaluation bar stands at the left of the board, as on Lichess (`renderEval`, 04-coach.js): Black's winning chance at the
position on view, in black from the user's side (the bottom; the top when the user is White), the leading side's
percentage at its end. While a position is searched it keeps the last value, faded; at the last position of a game over
it shows the result. Its numbers are those of the coach's net: they get better as the nets learn the game's rules (g60
has: the paper's rules to g56, then the game's). A sandbox game comes back after a reload
(`self` in the stored game) and is not kept among the saved games, whose records name an opponent.

A sandbox counts no checkmate (6.4; `noMate`, `src/page/08-games.js`): its turns are played by the rules of its level
without the count, so laying out a position never ends it. Its record says "without checkmate" and loads back so. A
game continued from a sandbox has the count again: where a checkmate lies before its last turn, play is read as resumed
there (`replay`, `auto`), and a checkmate at the last turn ends it at once. The bot that plays from a sandbox position (one bot for both colors, so that one net is loaded, not two swapped
every move) plays its own game, with checkmate: the game server replays the turns before without the count (`nmh`) and counts on the
turns the bot plays; at a checkmate it stops, and the sandbox goes on. The first-visit demo is a game shown: it keeps
checkmate.

The sandbox has Undo and Redo (also Ctrl+Z and Ctrl+Y; `src/page/08s-sandbox.js`). Undo first drops Black's held
move, then takes back the last turn; a count or an agreed end goes with the turn that opened it. The turns taken back
wait on `g.redo` until a different turn is played: playing the turn taken back follows it. In the sandbox the replay
bar's Back to this turn (Play from here elsewhere) goes back to the turn on view, the later turns waiting for Redo. A game against a bot, live or a
record, enters the sandbox at the position on view (Sandbox, in the replay bar). The sandbox keeps what it came from
(`g.from`, kept over a reload): Play from here continues the game against that bot from the sandbox's position. A game in
progress continues as itself, the saved game taking the sandbox's line from its next turn; an ended game or a record
continues as a new game. The clock comes back as it stood when the sandbox was entered. A plain sandbox offers the
same against the opponent chosen in New game (Play against); a sandbox from a set position does not.

Zen mode begins only in a game the user started or resumed: New game, a game in progress that comes back when the
page loads, Play from here (a record, or a sandbox), a game online. The page also puts a fresh game up by itself, against the opponent
last chosen (g60 at first): when it loads with no game to resume, and when an online search, an online game or a game
watched is left. Such a game (`auto` on the game) keeps the whole page: a click on its board plays and nothing else.
Once it has a turn and the page is loaded again, it is a game resumed.

## Training: life and the puzzles

`src/life.js` is life as the Lean formalization of the paper defines it (`SgoLife.Alive`). A set of stones of one
color, with q-stones, is alive when holes hold it up. A hole is a region of the points outside the set, closed, with
only empty points and stones of the other color in it, one empty point at least. Every group of the set needs two
holes with all of their points next to the group. A q-stone of the set needs its neighbors that are q-stones or stones
of the color in the set, and a stone of the color next to it, or two holes of its own. `SGOL.alive(k, NBR, c)` returns
the largest alive set of a color: it starts from all the stones and takes away what the definition refuses, until
nothing changes.

Two theorems of the formalization say what this is good for. The stones of an alive set are never captured while the
other side moves alone, in any position (`alive_white_run`). Without q-stones, where every group has a liberty, the
converse holds: a stone outside every alive set is captured by the other side alone, and all of them together
(`SgoSolo.safe_iff_alive`, `converse_sgo`). So "safe" (the other side alone never captures it) and "alive" are the
same there. With q-stones, or groups standing without a liberty, alive still implies safe, but not the reverse.

The puzzles (`src/puzzles.js`, played by `src/page/08p-puzzles.js`) are life and death in this sense. The user is
Black. In the Beginner puzzles White only passes, so a move is a whole turn, played in the page. In the Intermediate
puzzles (`forced`) White answers every move, attacking or defending, by a search of the puzzle's region
(`src/puzsolve.js`). A puzzle starts from stones set on the board (`init` on the game; the replay starts there too).
Three kinds: capture the marked groups within a
number of moves; make the marked group alive within a number of moves (or, on an empty board, build an alive group);
judge which groups are safe (a click marks a group, Check compares the marks with the alive sets of both colors). The
puzzles solved are kept with the options (`prefs.puz`). A puzzle in progress is not kept: a reload leaves it.

    node test/life.node.cjs      # needs no browser

checks the module and the puzzles: the Lean examples; on random positions, that the set returned meets the
definition word for word, for both colors, with and without q-stones; on random positions without q-stones where
every group has a liberty (4×4 to 6×6), that every black stone outside the set is captured by White alone, by moves
of the engine found by search; and for every puzzle, that its solution solves it, that no shorter one exists (every
shorter sequence is tried), and that the groups outside the alive sets of a judge puzzle are captured by the other
side alone.

## Training: the tutorial

The tutorial (`src/lessons.js`, played by `src/page/08t-tutorial.js`) is for players new to Go: lessons of a few
steps on a small board, the rules first (How to play), then a little strategy. The user is Black; White's move on
each turn is the lesson's (`white` of a step). A lesson runs as a puzzle does (`g.puzzle`, with `L` the lesson: not
saved, no count, no clock, no bot), under the puzzles’ rules (level 10 without checkmate and without the ending by two pseudo passes; a step marked `mate` is
played with it). A step asks for a move (`play`), for a suicide that is then refused (`tryBan`), or nothing (a step to
read). A wrong move is not played: the step's hint shows, and the user tries again. After the turn the step's text
says what happened, the banner names the rules, and Next goes on; a step with `rows` starts from a position of its
own. The lesson's box stands under Training in a wide window, under the board in a narrow one. The lessons done are
kept with the options (`prefs.tut`).

    node test/lessons.node.cjs   # needs no browser

replays every lesson on the engine: each accepted move is legal, the rules the banner names for each turn are the
ones the step's text names, and each step's claim holds over every move White could have played on that turn, not
only the lesson's: a stone in atari is captured whatever he plays (`captured`), the diagonal step away from a red stone joins whatever
he plays (`connected`), the vital point makes life (`alive`), a run keeps two liberties (`libs`), the checkmate is called
(`mate`). In the lesson on anticipating invasions it searches the corner: after the defense Black forces life whatever
White plays (`forced`), also when White invades on the same turn, and after an invasion left unanswered neither side
forces anything for four turns (`guess`). A ring on the board marks where the step asks you to play, nothing else. `test/tutorial.test.cjs` plays every lesson through the page.

## Donations

The footer says that SGo is free and open source, with a link to the repository, in every form. Under it the website
has a Donate button. Its dialog leads to PayPal's donation page, where the donor chooses the amount and one time,
monthly or yearly, and pays with a PayPal account or a card. The dialog offers the currency: US dollars or Mexican
pesos. A donation button of PayPal holds one currency, and the page's address cannot change it (`currency_code` is
ignored), so there is one button per currency and the choice picks the link. Pesos are marked as recommended: the account is in Mexico, and PayPal keeps a part of whatever it converts. Pesos are
chosen at first for a browser on Mexican time or set to a Mexican language; dollars otherwise. Another currency is one more button made in PayPal and
one more line in `src/page.html`. The language of PayPal's page is the visitor's, not the button's: one button showed
in English and in Spanish on one computer, in two browsers. The dialog says that a monthly or yearly donation is
cancelled in the donor's PayPal account. The dialog also gives a bank account for a transfer in Mexican pesos: its CLABE (the 18-digit number of a Mexican
account) and the holder's name. Within Mexico such a transfer (SPEI) usually costs nothing; from abroad Wise sends to
a CLABE, and asks for the name and the number. The dialog also gives a Bitcoin address, as text to copy and as a QR code of
its payment link (`bitcoin:<address>`). The button is hidden inside the Android app: Google Play's Payments policy forbids an app to
lead its users to another way of paying, and it counts links in a web view. The page takes itself to be in the app
when the visit came from it (the referrer of a Trusted Web Activity is `android-app://<package>`; the page keeps that
for the tab), or, to be safe, on Android in a window of its own. The claude.ai artifact does not show the button
either. A donation buys nothing in the game: under the same policy a badge or a feature would make it a purchase.

## Clock

A new game can have a clock: minutes for the game, plus seconds added after every turn (3+5, 5+5, 10+10, 20+15). Both
clocks run from the start of a turn until that player's move is played. A player out of time loses. Against a bot
both clocks run from the second turn; the bot's stops when it has chosen its move (the server's `ready`). At the start
of each timed turn the page sends the bot's time left (`clock`); the server lets the bot think for a fifteenth of it
plus 0.8 of the increment, never closer than 1.5 s to the end, and then stops its search early (a net's search ends
after the round under way, the Monte Carlo agent takes the best candidate so far, `sgo_mc_stop`). A bot can still lose on
time. A count holds the clocks, and is charged to nobody, whoever resumes play (rule 6.5). Until 12-14 a count was
charged to its offerer when the offerer resumed: the other player could then sit on the offer, present and silent,
until the offerer gave up and resumed, and the offerer paid for the whole wait. A count is offered at most once a
game, and the other player can end it at once by resuming.

A rated game is heard by its referee and by each page from the same connections. The referee reads each player
from one connection, the player's seat (`room.js`, `seats`: of the connections signed in as the player that publish
the game's presence in its role, the one whose page joined last), and takes only a presence the pages take from each
other (`validP`, the same test in `referee.js` and `13-online.js`). Its view names the seats, and a page reads its
opponent from that seat alone. The guest's presence names the board, the clock and the level it joined; a referee
starts only when they equal the host's at that moment. A page ends a rated game on time by the referee's word alone;
"I ran out of time" (`tl`) is believed by the referee as by a page, in a count too. A page paired as rated that
hears of no referee within six seconds says "not rated".

On the website the game server keeps the time (`worker/src/room.js`). It notes when each seal, each reveal, the
pairing, a resumption and the start of a count reached it, and sends these stamps to both players. Both pages compute
the clocks from them: a turn's clock starts at the later reveal of the turn before, and a player's time runs to the
stamp of its seal, and again from the later seal to its own reveal beyond two seconds (a reveal held back is charged,
as the referee charges it). So the two pages hold the same times to the millisecond, neither measures the other, and a page
that slept reads the right times when it wakes. A seal that reaches the server more than a second after its
player's time is up loses the game. A player who sends nothing is claimed by the other page three seconds after the
time is up. Limits: a player who reconnects is stamped again (each page keeps the first stamp it saw), and in a
casual game the server does not judge the game: a page that was changed can still refuse a result, and then the game
stops. A rated game has the server's referee (`worker/src/referee.js`): there a page reveals its move only once the
referee holds both seals of the turn (its view: `sealed`), and takes the opponent's presence only from a connection
signed in as the account the referee holds; a player cannot sign its connection out while the game is on.

On claude.ai the rooms carry no stamps. There each browser measures its own time and its opponent's: a player
publishes its time left with each sealed move, and the other side accepts it up to 3 seconds beyond its own measure.

## Fonts and net size

`node tools/get_fonts.mjs`, run once on a computer that reaches Google Fonts, puts the page's fonts into
`web/fonts/`; from the next build the website serves them itself and asks Google for nothing (the privacy page says
which of the two holds). The claude.ai artifact keeps Google Fonts.

`python3 tools/znet_q8.py` writes every net of `web/nets/` in 8 bits a weight (`<name>.q8.txt`): a range per output
channel and one byte per weight, 3.2 MB to download instead of 6.3 MB. The website asks for that file first and
falls back to the 16-bit one. Measured on 676 positions from g48's own play (g48, a net since removed from the site): the same top move in 98.8% of the
policies, policy divergence 9e-5 on average, value off by 0.004 on average (0.027 at most). Strength in games was
not measured. Fewer bits were tried: at 4 bits (1.8 MB) the top move changes in 22% of the policies.

The website asks for a net by the hash of its content (`nets/<file>?v=<hash>`; `tools/build.py` writes the hashes into
the page as `SGO_NET_V` and into the service worker's list of files). A net packed again under its name is then a new
file to every cache: the service worker's, the browser's and Cloudflare's (`_headers` keeps `/nets/*` for a year). The
service worker drops the files of a build before, a net by an older hash too. The build refuses to make the website
when a net the page offers (`src/page/02-agents.js`) is missing from `web/nets`, both files of it (`--no-nets` makes it
anyway): a site without them would serve no bots, and its service worker would drop the nets visitors keep. `_headers`
also sets `nosniff`, a referrer policy, and forbids framing the site (`X-Frame-Options`, `frame-ancestors`).

## Nets of other board sides

The net is fully convolutional: one file serves every board side, and the page gives the side when it loads a net
(`ZNet.create(wasm, bytes, maxBatch, side)`, `ZGpu.create(bytes, maxBatch, side)`, `init(w, maxBatch, side)` in
`engine/net`, sides 3 to 19). Only the global pooling depends on the side (KataGo's `mean * (side - 14) / 10`).
The engine's features and search already took any side.

On 9×9 and 11×11 (12-15) the opponents are the PNash bots of the lines trained from scratch under the game's rules
of level 10: sgoz9x on 9×9 (g4 to g60, every fourth generation; `nets/g60-9x.txt` and so on) and sgoz11x on 11×11
(g4 to g40; `nets/g40-11x.txt`). They replace sgoz9n (9×9, trained under the rules of 12-02: the suicide clause,
Condition 2, the later stages) and sgoz11p (11×11, 12-07). The PNash bots are unrated; the plain nets have ladders
(`runs/ladder_site_o4.txt` of each line, 12-15: 96 games a neighbouring pair and 32 a second neighbour, the first
four turns sampled from the search, 100 simulations, mc26 = 0). On 9×9 g60 is at +2860, level with g44 to g56: the
line stopped gaining from g44 on (sgoz9n's ladder still rose to its g60, +3052, under its own rules). On 11×11 g40 is
at +3713, still gaining. A saved game against a generation keeps its name (g60 PNash) and resumes against the new
line's net of that generation. The coach and the count's estimate on 9×9 use g60-9x (`TOP9`).

On 19×19 the opponents are the nets of the 19×19 line: every fourth generation and the last (g4, g8,
… g28, g31; files `nets/g31-19.txt` and so on). The Monte Carlo agents are not offered there: on 19×19 they take
seconds a move and play far weaker. A saved 19×19 game against one of them resumes against g31. The 19×19 line is the same net, trained from scratch on
19×19 by the 9×9 recipe; its training stopped at generation 31 and goes on later. The nets are unrated: there is no
19×19 ladder yet. On the CPU a 19×19 net takes about six seconds a move on one core (100 simulations), less with
the helper workers of more cores. The count of a 19×19 game is by random playouts, as on the other sides off 9×9;
assisted mode stays 9×9; Analyse game and AI assist use the 19×19 line's last net.

`python3 tools/znet_pack.py models/g31.pt web/nets/g31-19.txt` makes a net file from the training's `.pt` file;
it needs numpy only (the `.pt` file is read without torch). Then `tools/znet_q8.py` makes its 8-bit file. The 13×13
line is training (`sgoz/queue.sh` in the SGo folder); its nets join the same way.

## The Rust engine

`engine/` is a Rust crate without dependencies; the app runs on it. The C++ engine of the paper (`sgo.cpp`) stays as
it is, for the experiments. Its parts: `rules.rs` (the display calculus, one turn, the record of what the rules did,
area scoring), `play.rs` (the playout policy, playouts, the dead-stone estimate, the Monte Carlo agents, run in
steps), `search.rs` (the 22 feature planes, the symmetries, the search of the nets in rounds: collect leaves, the
page evaluates them with the net, apply; its own exponential, so that results are the same on every platform),
`fast.rs` and `mate.rs` (the trainer's fast position, and on it life and the checkmate count: `sgo_mate_check`,
`E.mateCheck` in the page, run by the page's bots and by the game server's referee), `abi.rs` (the functions the page
calls) and `rng.rs`. The page's side is `src/engine_wasm.js`: a game is copied into the module's memory for a call and
back after it. `src/mate.js` (with `life.js` and `stop.js`), the JavaScript count the app ran before, is now only
the reference of `test/mate.node.cjs`, which checks that the two agree on every position of random games (169,162
positions and 2,379 checkmates at scale 15, no difference; the engine's count about 2.6 times as fast).

The tests print traces from a fixed random procedure: every state, record and number of the turns under rules A,
B and D on sides 3 to 19 ("rules", 54,932 lines), of 95,076 lines under the site's rules of levels 2 to 4 ("site", taken from the Rust engine
itself, once checked against the Lean test sheets), of random play, the dead-stone estimate and agent moves ("play"),
of 80 searches against a stand-in net ("search"), and of the experiments' numbers ("exp"). `engine/test/golden.txt`
holds the hashes of these traces. The "rules" traces were taken when they equalled, byte for byte, those of the
JavaScript engine the app first ran on (a port of `sgo.cpp`, since removed). The Rust
engine and the built module, through the page's binding, must both reproduce them:

    sh engine/test/run.sh src/wasm/engine.wasm

The record of a turn marks where each round of the capture resolution begins (rule 4.5 of the sheet: 4.1–4.3 read on
the board as it stands, the captured groups removed, the q-stones next to them recolored; repeated until a round
captures nothing): the event `round` (stage, round), tag 7 of the module's log, written before the round's captures.
It is not in the traces, so it left the hashes as they were; `engine/tests/rounds.rs` checks it on a turn of two
rounds. The banner names only the rules that fired (a capture, a recolor, the decoherence, a conflict, a banned move); a
group trapped on the turn and still trapped at its end gets a line without a number, "Capture of … was blocked by …".
It heads each round of a turn of two rounds or more ("round 1: 4.1b · round 2: 4.1a"), and its button Replay the
resolution steps through the turn on the board (`resolSteps` in `src/page/12-rules.js`): the stones placed, each round
with the stones it removed drawn faint and the q-stones it recolored ringed, the decoherence, and the board after the
turn; the replay is offered only when its steps end on that board. The rules sheet's examples play the rounds one after
the other. A record from a game server older than the marker splits its captures by stage, and at a capture after a
recolor.

A change of the rules changes the hashes; they are then taken again (`sgo_lock <part> <scale> hash`) once the new
behavior is checked against `sgo.cpp` or the Lean test sheets.

To build the module: `rustup target add wasm32-unknown-unknown`, then in `engine/`

    cargo build --profile wasm --target wasm32-unknown-unknown
    cp target/wasm32-unknown-unknown/wasm/sgo_engine.wasm ../src/wasm/engine.wasm

The nets' forward pass is a module of its own (`src/wasm/net.wasm`, loaded by `src/znet.js` in every helper worker),
built from `engine/net` (Rust, no standard library, 128-bit SIMD; its flags are in `engine/net/.cargo/config.toml`):

    cd engine/net && cargo build --release --target wasm32-unknown-unknown
    cp target/wasm32-unknown-unknown/release/sgo_net.wasm ../../src/wasm/net.wasm

It replaced the C version (`net.c`) on 12-02, line by line with every sum in the same order: the same numbers bit for
bit (45 runs of g60 on sides 5 to 19, batches 1 to 8), and as fast (9×9, batch 8: 106 ms for C, 109 for Rust; 19×19,
batch 4: 260 and 253). `node test/net.node.cjs` checks the hash of its numbers on a made-up net against the one the C
version gave.

The module is built on one's own computer, as above, and kept in the repository. A rebuild from the same sources
with the same Rust gives the same bytes. GitHub Actions could do it instead, on every push that touches the engine:
copy `engine/ci/engine.yml` to `.github/workflows/engine.yml` (the repository has no workflow so far). It builds, runs
the tests on the module, and commits `src/wasm/engine.wasm`.

The engine's functions refuse a call that names no point of the board (a move, a point, a leaf slot): a panic would
stop the module for good, as it aborts with the context still in use. The page's binding refuses the same first.

Against the JavaScript engine, in the same browser engine (V8): the Monte Carlo agents and the dead-stone estimate ran
1.5 to 2 times faster, the search's own bookkeeping 3 times; the nets' forward pass is unchanged.

## Mixed play

The players of SGo move at once, so a turn is a matrix game: the best play is often a mix of moves, not one move. A bot
that always plays its most visited move can be read: an opponent who knows the move answers it.

The nets' search is the decoupled PUCT: each player picks his move by his own visits and values, as if alone. On g60,
in the middle game, an opponent who knows the most visited move gains on average 0.15 (against Black) and 0.21
(against White) of the value (Black's, in [-1, 1]; turns 10 to 30 of three games, 11 positions; 400 simulations at the
root, 64 for each pair of the 8 top moves a player, the pairs' matrix solved). Played as a mix, the visit shares give
away 0.09. The theory, the Nash bots and the references: [nash.md](nash.md).

`engine/src/rm.rs` holds four ways to mix (`Search::rm_mode`, `sgo_search_rm`):

- 0: regret matching at every node of the search (Lisý, Kovařík, Lanctot, Bošanský 2013); its mix is the result.
- 1: the same at the root only.
- 2: the search as before; at its end, the matrix game of the root's pairs of moves is solved (regret matching+, 1000
  rounds). The candidates: each player's most visited moves (at most the `rm` setting: 8 in the Nash lines), those with
  at least a quarter of the top's visits.
  A pair's mean value is drawn towards a guess by 4 visits: the root's mean plus what each of its two moves adds.
  With `Search::rm_cand` (`sgo_search_cand`; the trainer's `rm_cand`, a ladder rung's `@u`) the table also takes the
  replies it lacks: once it is solved, a move outside it that the search tried four times or more joins it when, by the
  pairs' means, it does better against the other player's mix than the table's value; each player's best such move
  joins, and the table is solved again, up to `rm` moves. The visits follow the net's prior, so a move as good as the
  top one can stay under a quarter of its visits, and in a position that needs two moves mixed the table holds one.
  At the matching-pennies position (sgoz9s g30, 12 searches) the table was pure in 1 search at 400 simulations and 4 at
  100; with the replies in 0 and 2, and the mix gave away 0.034 of value instead of 0.057 at 400. On 21 positions of
  g60's games it changed the table in 40% of the searches and what the mix gives away not at all (-0.003 ± 0.012, plain
  g30 and sgoz9s g30 alike). A first rule, a move's own mean against the top one's, fixed the case at 400 simulations
  and none at 100: a move's mean is taken against the other player's visits, not his mix. Off by default.
- The solved backups (`Search::solve_min`, `sgo_search_solve`; the trainer's `solve_min`, a rung's `@b16`), with any
  mode: inside the tree a node's mean over its visits is not the value of a position that needs a mix (the players'
  visits chase each other there, and the mean follows the chase). A node below the root with at least `solve_min`
  visits reports to its parent the value of its own solved table (each player's `rm` most visited moves, 8 without
  it; a pair's mean from its child, drawn towards its guess as at the root), solved again when its visits have grown
  by a quarter: the value it passes up makes the sum it has reported its visits times that value. At 400 simulations
  it costs no time. On 21 positions of g60's games the root's mix gave away no less (plain g30 with mode 2: +0.009 ±
  0.016 with 16 visits, +0.032 ± 0.011 with 64; sgoz9s g30: +0.041 ± 0.024 and +0.004 ± 0.010), but that referee
  values each pair by g60's plain search, the means. Off by default.
- 5 (the trainer's matches only; `rm::TableDo`), the one-turn table: no search. Every pair of legal moves is valued by
  the net at the position after it (an ended game by its result), and the table is solved exactly by a double oracle:
  the candidates start as each player's move of highest prior; the candidates' game is solved, each player's best
  reply to the other's mix is looked for among all his moves (which asks for the rows and columns of the mixes' moves),
  and a reply that gains more than 0.01 joins. This is one turn of Shapley's backward induction on the net's values:
  if the net is within e of the true values at every position, a player who plays this mix every turn loses at most
  2e a turn to any opponent. On 21 positions of g60's games it valued 380 pairs a move (1251
  at most), held 3 or 4 candidates a player, and its mix gave away no more than mode 2's after 400 simulations (plain
  g30: -0.016 ± 0.032; sgoz9s g30: -0.081 ± 0.039; g60 the referee).
- 3: the double oracle at the root (McMahan, Gordon, Blum 2003): mode 2, then short rounds that look for a move the
  search visited too little. Seven eighths of the simulations as mode 2, whose matrix game gives each player's
  candidates and mix. Then a round a player (`Search::do_first`, `do_rounds`): at the root the other's move is drawn
  from his mix, and the player searches all his moves (PUCT on that round's statistics; an untried move counts as the
  game's value less the search's first-play reduction, so the round's visits gather on the moves that answer the mix).
  A move outside his candidates joins them on evidence: at least four visits in the round, and a mean value that is
  above the game's value by two standard errors (the values' deviation taken as 0.1 at least). The game is then solved
  again. The first version admitted a move that beat the value by 0.03 on two visits: about one move a search, mostly
  by chance; against plain g30 playing its top move it scored 40% of 144 games at 400 simulations, and its mix gave
  up 0.014 ± 0.008 of value a move (31 positions, g60 the referee), where the solved game without the rounds (way 2)
  gave up nothing. At first half of the simulations went to four rounds: that costs what half of the search costs
  (plain g30 at 200 simulations scores 38.5% of 96 games against itself at 400; the second version with that plan
  scored 50% of 96 against plain g30 at 400, where way 2 scored 62%). On the site (engine/src/search.rs, the PNash
  bots) the rounds come on top of the search, so it keeps all of its simulations: 100 + 100 at the default (Search 400:
  400 + 100; 1600: 1600 + 200), Black's round then White's, each round one leaf at a time, and each stage ending at
  its planned size (12-10; before, the site's batches of 8 to 12 leaves let no round admit a move at 100 simulations).

The nets' agents see the board from their own side (12-11). The rules treat the colors alike, and a net needs no colors:
only its own stones and the other side's. So a bot is shown the board as Black, the colors exchanged when it plays White
(`SGO.swapped`), and its Black move is its move (src/server.js `netMove`). The coach does the same for the user's
color (advice); AI assist searches the board once from each side, half the simulations each (Analyse game: once from each side, at its own simulations), and its value
is the mean of the two sides' own; the count's playouts give each side's move from its own view. A net trained with
colors swapped at random (the trainer's `train.py`) still leans one way or the other by generation: the sum of its
values for a position and for the same position with the colors exchanged, over the openings of g60's self-play, is
-0.21 at g4 of the 9×9 line, +0.24 at g32, +0.44 at g60 (0 would be no leaning), and g60 values the empty board at
+0.28 for Black. Seen from its own side, a bot plays alike with either color whatever its net's leaning:
`node test/frame.node.cjs` checks it with a net of made-up weights (the bot, the coach's advice and analysis, the
count's playouts, on positions and their color exchange).

g60 with mixed play against g60 as it played (the most visited move), 100 simulations each, colors alternating:

| Way | Score |
|---|---|
| 0, five settings | 2 of 24 |
| 1 | 0 of 3 |
| 2 | 10.5 of 16 |

At 100 simulations a pair of moves gets a few visits in modes 0 and 1: their values are noise, and the search loses
depth. Mode 2 keeps the search, and lost nothing. On 9×9 it wins: against the same net playing its most visited move, 96
games each, plain g30 with mode 2 scored 62% at 400 simulations and 64% at 100, and g60 with mode 2 65% at 400.

The site's net bots still play their most visited move. A bot plays mode 2 only when its agent asks for it
(`opp.rm` in `src/server.js`; in a decided game, with |value| > 0.9, it takes the visits as before): the nets trained
with mixed play, marked Nash. The first are on 11×11: every fourth generation from 12 to 40 of sgoz11n, a line from scratch under the
game's rules that trained with regret matching at every node (mode 0, 8 moves a side) from generation 10. They play as
they trained: mode 0, 100 simulations (`src/page/02-agents.js`, `nash`; files `nets/g24-11n.txt`). The trainer has the same modes (`engine/trainer`, `sz_set_rm`; sgoz's
config keys `rm` and `rm_mode`). In modes 2 and 3 its policy targets stay the visit shares; self-play draws the moves
from the mix once the visits' temperature is down to 0.5, so the openings vary as before. In mode 3 the root's visits
hold the first pass's, the mixes' and the best responses': the net learns the mix and the answers to it together. The
trainer's mode 4 is the search as without mixed play, the move drawn from the root's visit shares (temperature 1): the
plain nets' way to mix, for the ladders.

The table's value as the value target (the trainer's `tv`, `sz_set_tv`; sgoz's config keys `tv` and `tv_gens`). The
game's result trains the value of the way self-play plays; at a position that needs a mix that is not the game's value
unless self-play mixes as it should. Shapley's value iteration trains the value itself: the target at a position is
the value of its one-turn table, every pair of moves valued by the net at the position after it (mode 5's double
oracle), whatever chooses the positions. On a finite game with every reachable position visited again and again, a
value trained so converges to the game's value, position by position from the end; and a player who mixes by the
one-turn table on a net within e of it loses at most 2e a turn ([nash.md](nash.md), "A value with a
guarantee"). With `tv`
on, self-play solves the table after each full search (the positions that become samples) and keeps its value with the
sample (`zt`); the search, its policy targets and its moves stay as they were. The training blends: the value target
is the result and the table's value, the table's weight rising from 0 to 1 over `tv_gens` generations (the net's
first values are noise). The cost: about 380 net evaluations a table on 9×9, some 40% more self-play.

A best response (the trainer's mode 2, `sz_set_br`; sgoz's config key `br_opp`): a line whose self-play is a match
against a fixed bot. The learner (A) searches as self-play does (full searches on a share of its moves, with the root's
noise; no mixed play), keeps a sample of each full search and draws its move from its visits at self-play's
temperature; the opponent (B) plays as it was set (its net, its simulations, its mode). What the learner wins in the
end measures how much the fixed bot gives away to an opponent trained to beat it: the step of PSRO (Lanctot et al.
2017) that adds a best response to the population, whose solved table of matches is the next mix.
