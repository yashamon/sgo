# Nash bots

The bots marked **Nash** play mixed strategies. On a given turn such a bot does not have one move. It has a mix:
this move so often, that move so often. It draws its move from the mix. This page says why, how the bots search
and learn, and what is measured so far.

## Why mix

In SGo both players move at once. So each turn is a matrix game. The rows are Black's moves, the columns White's, and
an entry is the value of the pair of moves for Black. In a matrix game the best play is often a mix. Rock, paper,
scissors is the plain example: any fixed choice loses to its answer.

Von Neumann's minimax theorem [1] says that every finite two-player zero-sum matrix game has a value, and that each
player has a mixed strategy that secures it. A player who plays such a mix gets at least the value, whatever the
other does. The pair of these mixes is a Nash equilibrium [2].

A bot that always plays one move can be read. An opponent who knows the move answers it. The earlier nets search by
the decoupled PUCT: each player picks his move by his own visits and values, as if he moved alone. This search need
not reach an equilibrium of a simultaneous-move game [3, 4]. We measured it on g60, the 9×9 net. At 14 positions of
three of its games we searched each pair of the 8 top moves of both players (400 simulations at the root, 64 for
each pair) and solved the matrix game. In the middle game (turns 10 to 30, 11 positions), an opponent who knows g60's
move gains on average 0.15 of the value against Black and 0.21 against White, at most 0.5 and 0.62. Values are in
[-1, 1], so the averages are 7.5 and 10.5 points of winning chance. Played as a mix, g60's visit shares give away
0.09 at both colors. In the opening the gaps are near 0.

## The search of a Nash bot

The search is Monte Carlo tree search for simultaneous moves with regret matching at every node [4, 5, 6]. Lisý,
Kovařík, Lanctot and Bošanský proved that such a search converges to an approximate Nash equilibrium when the
selection at each node is ε-Hannan consistent, as regret matching is [4, 6].

At each node:

- **Candidates.** Each player has his 8 moves of highest prior (the net's policy) and the pass.
- **Strategy.** Each player keeps a regret for each candidate. His strategy is his positive regrets, normalized. The
  regrets start at the prior, so the strategy starts at the prior.
- **A simulation.** Each player's move is drawn from his strategy, mixed with the prior at 20% for exploration. The
  pair is played, and the simulation goes on below it.
- **The update.** The value that comes back updates the mean value of that pair of moves. A pair not yet tried gets a
  guess: the node's mean, plus what each of its two moves adds. Then each player's regret for each of his moves grows
  by what that move would have scored against the other's current strategy, minus what his own strategy scored.
  Regrets never fall below 0. This is regret matching [5] in its "+" form [7].
- **The mix.** The node's mix is the average of the strategies played, later visits weighing more (linear averaging
  [7, 8]).

The bot's move is drawn from the mix at the root.

The code: `engine/src/rm.rs` (the node), `engine/src/search.rs` (`rm_mode` 0), `engine/trainer/src/lib.rs` (the
trainer), `src/server.js` (the bots).

## How a Nash net learns

The training follows AlphaZero [9], with KataGo's playout cap randomization [10]. The nets play themselves with the
search above. Two things differ from the earlier nets:

- the policy target is the mix at the root, not the visit shares, so the net learns the mixes;
- each move of self-play is drawn from the mix.

The value target is the result of the game, as before. A search for a position whose policy is trained has 600
simulations; the other moves of self-play, 100 (playout cap randomization [10]).

The first Nash line is 11×11 (sgoz11n). It was trained from scratch under the game's rules, with the decoupled PUCT
to generation 9 and mixed play from generation 10. The site offers every fourth generation from 12 to 40; the latest,
g40 Nash, plays itself in the demo a first visit sees.

Related work: Simultaneous AlphaZero [11] runs regret-matching search with learned values in Markov games. Albatross
[12] learns a smooth best response logit equilibrium for simultaneous games.

## A value with a guarantee (an experiment)

The game's value V at a position is the value of its one-turn table: every pair of moves (Black's, White's), each
worth V of the position after it, an ended game its result. This is Shapley's equation for stochastic games [13]; the
value of a table moves by at most e when its entries move by at most e.

- **Playing.** Let a net's value be within e of V at every position. A player who solves the one-turn table on the net
  and plays its mix loses at most 2e a turn against any opponent: the mix keeps the table's value within e, and the
  true table differs by at most e more. Over a game of T turns, at most 2eT.
- **Learning.** Train the net's value at each position on the value of the position's one-turn table on the net
  itself (value iteration [13]; with learning, minimax-Q [14]). If every position the game can reach is visited again
  and again, the values become exact from the end of the game backwards: the turn limit makes the game finite. With a
  net whose fit misses by at most d, the error is at most dT.
- **What is not guaranteed.** The bound is over all positions, those only an exploiting opponent reaches included. A
  net trained on self-play's positions has no such bound there; the known bounds carry a constant for how far the
  opponent's positions lie from the trained ones [15].

The game's result as the target trains the value of the way self-play plays, not the game's value, unless self-play
mixes as it should. The search's mixes come from averages over visits, where no such bound holds [3, 4].

The experiment: the line sgoz9t plays as sgoz9s (the search, the root's solved mix), and after each search whose
position becomes a sample it solves the one-turn table on the net, exactly, by a double oracle (each player's best
reply to the other's mix looked for among all his moves). The value target is the table's value, blended with the
result at first. The one-turn table also plays, as a bot without search.

## How a Nash bot plays

- 100 simulations a move, on the GPU when the browser has one.
- The move is drawn from the root's mix. Shares under 5% are dropped first: at 100 simulations they are noise. The
  pass, always a candidate, would otherwise keep about half a percent of the mix, a pass every few games for nothing.
- In a decided game (value beyond ±0.9) the move comes from the visits, as for the other bots.

So a Nash bot may play different moves in the same position. That is by design.

## What is measured, and what is not

- **The ladder.** The Nash nets and the nets of the old 11×11 line played in one ladder (each pair of neighbours 96
  games, of second neighbours 32; the Nash nets mixed, the old ones their most visited move; Elo above the Monte Carlo
  agent mc26). Nash: g12 1900, g16 2117, g20 2216, g24 2327, g28 2412, g32 2438, g36 2476, g40 2549. The old line at
  the same generations: 2180, 2294, 2375, 2424, 2514, 2480, 2557, 2686. So at equal generations the Nash nets are the
  weaker ones so far, and they gain faster: 650 Elo from g12 to g40 against 506. g40 Nash scored 7.5 of 32 against the
  old line's g60. (In the training loop's own matches g12 v g4 and g16 v g8 are no measure: there g4 and g8, trained
  with the decoupled PUCT, were made to play mixed.)
- **Regret matching on a net trained the old way.** With g60, at 100 simulations, regret matching at every node won 2
  of 24 games against g60 playing its most visited move. At 100 simulations a pair of moves gets few visits: its value
  is noise, and the search goes less deep.
- **Not measured yet.** How exploitable the Nash nets are.
- **A mix is an estimate.** At 100 simulations the mix estimates the equilibrium of the node's game. It is not the
  equilibrium.

## References

1. J. von Neumann, *Zur Theorie der Gesellschaftsspiele*, Mathematische Annalen 100 (1928), 295–320.
2. J. Nash, *Non-cooperative games*, Annals of Mathematics 54 (1951), 286–295.
3. M. Shafiei, N. Sturtevant, J. Schaeffer, *Comparing UCT versus CFR in simultaneous games*, IJCAI Workshop on
   General Game Playing (GIGA), 2009. [pdf](https://webdocs.cs.ualberta.ca/~nathanst/papers/uctcfr.pdf)
4. V. Lisý, V. Kovařík, M. Lanctot, B. Bošanský, *Convergence of Monte Carlo tree search in simultaneous move games*,
   NeurIPS 2013. [arXiv:1310.8613](https://arxiv.org/abs/1310.8613)
5. S. Hart, A. Mas-Colell, *A simple adaptive procedure leading to correlated equilibrium*, Econometrica 68 (2000),
   1127–1150. [abstract](https://math.huji.ac.il/~hart/abs/adapt.html)
6. M. Lanctot, V. Lisý, M. H. M. Winands, *Monte Carlo tree search in simultaneous move games with applications to
   Goofspiel*, Computer Games Workshop at IJCAI 2013.
7. O. Tammelin, *Solving large imperfect information games using CFR+*, 2014.
   [arXiv:1407.5042](https://arxiv.org/abs/1407.5042)
8. N. Brown, T. Sandholm, *Solving imperfect-information games via discounted regret minimization*, AAAI 2019.
   [arXiv:1809.04040](https://arxiv.org/abs/1809.04040)
9. D. Silver et al., *A general reinforcement learning algorithm that masters chess, shogi, and Go through self-play*,
   Science 362 (2018), 1140–1144.
10. D. J. Wu, *Accelerating self-play learning in Go*, 2019. [arXiv:1902.10565](https://arxiv.org/abs/1902.10565)
11. T. Becker, Z. Sunberg, *Simultaneous AlphaZero: extending tree search to Markov games*, 2025.
    [arXiv:2512.12486](https://arxiv.org/abs/2512.12486)
12. Y. Mahlau, F. Schubert, B. Rosenhahn, *Mastering zero-shot interactions in cooperative and competitive
    simultaneous games*, ICML 2024. [arXiv:2402.03136](https://arxiv.org/abs/2402.03136)

13. L. S. Shapley, *Stochastic games*, Proceedings of the National Academy of Sciences 39 (1953), 1095–1100.
14. M. L. Littman, *Markov games as a framework for multi-agent reinforcement learning*, ICML 1994.
15. J. Pérolat, B. Scherrer, B. Piot, O. Pietquin, *Approximate dynamic programming for two-player zero-sum Markov
    games*, ICML 2015. [proceedings](https://proceedings.mlr.press/v37/perolat15.html)

For the game itself: [*Simultaneous Go via objective quantum reduction*](https://yashamon.github.io/web2/papers/sgo.pdf).
