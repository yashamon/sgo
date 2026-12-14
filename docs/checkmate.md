# Checkmate in SGo

Rule 6.4 of the rules of SGo says:

> Call one player the attacker and the other the defender. Suppose the attacker passes on every turn from now on, and
> the defender plays on alone, in any way. When the defender stops, his stones that the attacker, playing alone, could
> capture come off, and the areas are counted as in 6.2. The defender is checkmated when the attacker's area is then
> the larger, however the defender played. The game then ends at once, and the attacker wins.

Both players play by the rules: neither plays a suicide (1.5), the attacker's captures included. This is what Lean
proves (`SgoScoreB.mate_safe_ban`: the end `endAppB`, the stones taken off `SafeB`; for the rules before the ban on
suicide, `SgoScore.mate_safe`). It is a test, not an
ending of the game: a game that ends by passing (6.3) is counted as it stands. This page explains
how the game tests it, and why the test never calls a false checkmate. The rule numbers below are those of the rules
sheet in the game (the **Rules** button).

## Terms

**Attacker.** The player who would win the test of 6.4, passing on every turn from now on. The count below is made for him.

**Defender.** The other player. He is checkmated when the attacker's count wins.

**Moving alone.** Playing every turn while the other player passes.

**Hole.** A hole of a set of a player's stones is a set of points outside it such that

- it holds empty points and stones of the other player only,
- at least one of its points is empty, and
- every neighbor of its points lies in the hole or in the set.

A hole is an eye in a wide sense: it may be large, and it may hold stones of the other player.

**Alive set.** A set of a player's groups is alive when each of its groups has two holes, every empty point of which
is next to that group, and every group of the other player in a hole has a liberty. A q-stone may belong to the set when
its neighbors that are q-stones or stones of the player are in the set, and it is next to a stone of the set or has two
holes, every empty point of which is next to it. (This is Benson's condition, 1976. Before the ban on suicide every point
of the hole had to be next to the group: the other player could fill a hole with a suicide, then rebuild it.)

The other player, moving alone, can never capture a stone of an alive set: he could fill a hole only up to its last
empty point, and a stone there would be a suicide. Conversely, in a position where every group has a liberty, a stone
in no alive set is captured by the other player alone.

**Zone.** The points that are not the attacker's stones in his largest alive set fall into zones: two such points are
in the same zone when a path of such points joins them. So a q-stone of the set lies in a zone.

**Clean zone.** A zone that holds no q-stone, and no stone whose group has no liberty.

**Inner point** of a zone. A point all of whose neighbors are in the zone.

**Open zone.** A zone the defender could make his own: see step 3 of the count.

**Seki.** Stones of the defender in a zone of the attacker that share a liberty with stones of the attacker there
that are not in his alive set.

Groups, liberties, red stones (q-stones below) and areas are as in the rules sheet (1.2, 3.1, 1.4 and 6.2).

## The idea

Suppose the attacker passes from now on, and the defender plays alone for as long as he likes. When he stops, his
stones that the attacker, moving alone, could capture come off as dead (6.4).

The attacker's alive stones can never be captured in this way. They cut the rest of the board into zones. Take one
zone. Either the defender can make a group there that is alive in its turn, or he cannot.

- If he can, the count gives him the whole zone, the attacker's stones in it included.
- If he cannot, the stones he has or places there are dead, with two exceptions (step 5), and the zone is the
  attacker's.

The test plays nothing out to decide this. It tries the best the defender could hope for: the zone full of his
stones, but for some inner points left empty, his eyes. The points left empty are never his stones now: playing alone,
under the ban, he never loses a stone. If no such filling holds an alive stone, no play of the defender reaches one. For
a group made alive by play would show such a filling: keep one empty point of each of its holes empty and fill the rest
of the zone (every piece of a hole away from that point touches the group, so it joins it).

So the count gives the defender at least what any play of his would. If the attacker's area is still the larger, the
defender has lost.

## The count

After every turn the game makes the count twice, once with each player as the attacker.

1. **The attacker's stones that stay.** His largest alive set.

2. **The zones.** The points other than his stones in that set, joined by paths, as defined above.

3. **Which zones are open.** A zone is open when the defender could fill it with his stones, leaving empty at least
   two inner points that are not his stones now, so that a stone of his there is alive.

   In the filling his stones replace everything in the zone, the attacker's stones too. The defender need not be able
   to reach the filling by play: the count errs his way.

   Two kinds of zone count as open without this test:

   - a zone with more than twelve inner points that are not the defender's stones: there not every filling is tried;
   - a zone that is not clean: it holds a q-stone, or a stone whose group has no liberty. There a stone can be safe
     without being alive, and the count does not judge it. Two exceptions: a frozen zone, and the clusters of a zone
     (below).

4. **Open zones go to the defender**, whole.

   **Frozen zones count as they stand.** A zone is frozen when it holds no empty point, no group in it can be captured,
   with any turn read as this turn (4.1, 4.2 and 4.3), and no q-group in it can
   decohere. Each stone there counts for its owner; a q-stone counts for neither. Such a zone arises when a player has
   filled his own area, and his stones stand only by the trapped stones and q-stones among them. The defender cannot
   play there, and nothing there can change: the rules read the zone, the points next to it, and whether the groups
   there have a liberty, and the attacker's alive stones around it always keep one.

   **Clusters count as they stand**, in a zone that is neither clean nor frozen. A cluster is a connected set of stones
   whose groups and q-groups have no liberty, such that:

   - every point next to it is an alive stone of the attacker or a stone of one group of the defender; that group has a
     liberty;
   - every q-stone of the cluster touches that group, and every q-group of it touches an alive stone of the attacker;
   - every group of the attacker in it touches a q-stone of it;
   - no group in it can be captured, as in a frozen zone.

   While the defender plays alone, the attacker's stones there stay his, and its q-stones stay or turn to the attacker.
   Should the defender capture his own group, every q-stone of the cluster turns the attacker's color and joins the
   attacker's stones there to his alive stones: surrounding them again captures nothing.
   So each stone of the cluster counts for its owner and a q-stone for neither; the rest of the zone goes to the
   defender. The simplest cluster is one q-stone between an alive stone of the attacker and a group of the defender
   with a liberty.

   (The count looks for frozen zones and clusters only when the attacker has an alive stone.)

5. **Every other zone goes to the attacker.** The defender's stones there come off. (Such a zone is clean, so no
   q-stone is in it or next to it.) Two kinds of his stones stay:

   - stones that the attacker could not capture moving alone;
   - stones in seki.

6. **The areas** are counted as in 6.2. If the attacker's area is the larger, the defender is checkmated. Equal areas
   are not enough.

No position has been found where both players are checkmated at once (a sweep of 431,000 positions at level 10, each
count compared with the count of the position with the colors swapped); no theorem says it cannot happen. If both
counts won, the engine (`mate_check`) would call Black's.

## Why it never calls a false checkmate

The test is deterministic: a fixed computation on the board, with no playouts, no chance and no judgement. The same
board always gives the same answer.

It is stricter than the idea. It can miss a checkmate, but it is built never to call a false one. This is verified in
Lean, for a board of any size, q-stones included. The theorems are listed below.

**The theorem.** Let the defender play alone for as long as he likes. Every stone of his that the attacker, playing
alone, could then never capture lies in a zone that the count gives him. So the count takes from the defender nothing
that he could keep.

**The areas.** When the defender stops, his stones that the attacker could capture come off. Then his area is at most
the count's, and the attacker's at least the count's. So a checkmate takes no win that he could still secure.

**Safe and alive.** A stone can be safe without being alive only where a q-stone, or a group without a liberty,
blocks a capture. The count gives every zone holding one of these to the defender (step 3), except a frozen zone or
a cluster (step 4): there nothing turns to the defender, and it counts as it stands. In the other zones play is plain
Go, sealed off by the attacker's alive stones. There safe and alive are the same.

## In Lean

The proofs below are for the game's rules now (level 10: the ban on suicide of 1.5, the simplified captures of rule 4,
the single stage, the plain capture leaving out the capturer's stone placed this turn, red stones blocking the plain
and the suicidal capture only by the Ko clause, and the capture at a conflict, which never fires while one player
moves alone; the sheet's 4.1, 4.2 and 4.3), in the second table. The first table is the same chain without the ban: suicide allowed, the
suicide clause at a conflict, the thin alive sets (every point of a hole next to the group). Both are stated for the
single stage. Games recorded at level 9 replay without the capture at a conflict, and their count rests on the same
chains for that rule: sgolean's tag `level9`. Games recorded at level 8 replay with the suicidal capture read on groups
of trappers and every trapped red stone blocking the plain capture, and their count rests on the same chains for that
rule: sgolean's tag `level8`. Games recorded at level 7 replay with the plain capture blocked by the capturer's stone of
this turn as well, and their count rests on the same chains for that rule: sgolean's tag `level7`. Games recorded at
level 6 replay with the suicidal capture read on groups and red groups apart, and their count rests on the same chains
for that rule: sgolean's tag `level6`. Games recorded at levels 4 and 5 replay with the later stages, and their count rests on the same chains
for those turns: sgolean's tag `level5`. Games recorded at
levels 1 to 3, before the simplified captures, still replay with the paper's Condition 2, and their count rests on the proofs of releases
1.7 and 1.8 (tag v1.8), which were made for that rule.

The proofs are part of sgolean, the Lean 4 formalization of SGo, from its release 1.7 (frozen zones and clusters,
`SgoFrozen.lean` and `SgoCluster.lean`: release 1.8; the count runnable, `SgoCount.lean`, and the game's capture rule
of rule 4, `SgoSimp.lean`: release 1.9, which has the rules to level 9; level 10 is in sgolean's tag `level10`, not
yet in a release)
([its page](https://yashamon.github.io/web2/papers/sgoleanformalization/); its section
[The game's rules: checkmate](https://yashamon.github.io/web2/papers/sgoleanformalization/#the-games-rules-checkmate)
maps every file). They use only Lean's standard axioms
(`propext`, `Classical.choice`, `Quot.sound`); `Audit.lean` prints them for every theorem below. In the files, White
is the attacker and Black the defender. The theorems speak of the game's turn of level 10, with a single stage
(`SgoSimp.resolveTurnS1`, `SgoSite.resolveTurnSite1`); those for the later stages of levels 1 to 5 are in sgolean's
tag `level5`.

| What | Theorem | File |
|---|---|---|
| An alive set survives the other player moving alone | `SgoLife.alive_white_run` | `SgoLife.lean` |
| The same, with decoherence (rule 5.1) | `SgoDeco.alive_white_run_app` | `SgoDeco.lean` |
| Safe is alive, in a legal position without q-stones | `SgoSolo.safe_iff_alive` | `SgoSolo.lean` |
| Safe is alive, in a clean zone sealed by the attacker's alive stones | `SgoSafeZ.zsafe_alive`, `SgoDeco.zsafe_alive_app` | `SgoSafeZ.lean`, `SgoDeco.lean` |
| **The theorem**: a stone the defender could keep lies in an open zone | `SgoDeco.noRobZ_app`, on `SgoMateZ.noRobZ` and `SgoMate.noRobQ_run` | `SgoDeco.lean`, `SgoMateZ.lean`, `SgoMateQ.lean` |
| **The areas**: the count bounds both areas; a checkmate takes no win the defender could secure | `SgoScore.score_app`, `SgoScore.mate_safe` | `SgoScore.lean` |
| The game's capture rule (rule 4): it treats both colors alike, its rounds end, and without q-stones, in a turn with one move, it is the paper's (with two moves it is not: a mutual annihilation, rule 4.1a) | `SgoSimp.resolveTurnS_swapD`, `SgoSimp.capFixS_fix`, `SgoSimp.resolveTurnS1_classical` | `SgoSimp.lean` |
| The game's turn, runnable: the suicide clause and decoherence | `SgoSite.resolveTurnSite`, `SgoSite.siteBlackRun_eq`, `SgoSite.siteWhiteRun_eq` | `SgoSite.lean` |
| The largest alive set, computed as the engine computes it | `SgoAliveG.aliveG_max`, `SgoAliveG.aliveG_alive` | `SgoAliveG.lean` |
| Frozen zones: such a zone never changes while the defender plays alone; with them the count still bounds both areas | `SgoFrozen.frozen_run`, `SgoFrozen.score_frz`, `SgoFrozen.mate_safe_frz` | `SgoFrozen.lean` |
| Clusters: while the defender plays alone, the attacker's stones there stay and its q-stones turn only to him; with them the count still bounds both areas | `SgoCluster.cluster_run`, `SgoCluster.score_clu`, `SgoCluster.mate_safe_clu` | `SgoCluster.lean` |
| The count, runnable (without frozen zones and clusters): where it says checkmate, it is one | `SgoCount.mateB`, `SgoCount.mate_cert` | `SgoCount.lean` |

Under the ban on suicide (levels 5 to 10: the game's rules now):

| What | Theorem | File |
|---|---|---|
| The ban: under it the suicide clause never acts, and the game's turn is the paper's placement with the game's captures | `SgoBan.BanOK`, `SgoBan.resolveTurnSite_ban`, with a single stage `SgoBan.resolveTurnSite1_ban` | `SgoBan.lean` |
| An alive set by Benson's condition survives the other player moving alone under the ban | `SgoAliveB.aliveB_white_run` | `SgoAliveB.lean` |
| Benson's theorem, its converse: in a position, a stone in no Benson set is captured by the other player alone, by legal moves | `SgoBenson.back_benson`, `SgoBenson.ban_converse` | `SgoBenson.lean` |
| The same in a zone sealed by the attacker's alive stones; a Benson set is alive, its holes in the zone | `SgoBensonZ.ban_converse_z`, `SgoBensonZ.bensonSet_aliveB` | `SgoBensonZ.lean` |
| Safe is alive, in a clean zone, for the game's turns | `SgoBanApp.zsafe_aliveB_app` | `SgoBanApp.lean` |
| The sharper open test; **the theorem**: a stone the defender could keep lies in a zone open under the ban | `SgoMateB.OpenB`, `SgoMateB.noRobB`, `SgoBanRun.noRobZ_ban` | `SgoMateB.lean`, `SgoBanRun.lean` |
| **The areas** | `SgoScoreB.score_ban`, `SgoScoreB.mate_safe_ban` | `SgoScoreB.lean` |
| Frozen zones and clusters | `SgoFrozenB.mate_safe_frzB`, `SgoClusterB.mate_safe_cluB` | `SgoFrozenB.lean`, `SgoClusterB.lean` |
| The attacker's alive set, computed as the engine computes it | `SgoAliveGB.aliveGB_alive`, `SgoAliveGB.aliveGB_wlib` | `SgoAliveGB.lean` |
| The count, runnable: where it says checkmate, it is one | `SgoCountB.mateBan`, `SgoCountB.mate_certB` | `SgoCountB.lean` |

What Lean does not cover:

- **The engine's code.** It is tested against Lean, not proved equal to it. `TestSite1.lean` replays 748 games of the
  engine at level 10 (22,395 turns) with `SgoSite.resolveTurnSite1`, and `TestSite.lean` 748 games of the staged turn with the
  suicide clause (32,399 turns) with `SgoSite.resolveTurnSite`. `TestAlive.lean` checks the engine's alive sets against `SgoAliveG.aliveG` on
  222 positions. `TestMate.lean` checks the engine's checkmates against Lean's count: on 105 positions where the
  engine's count (without frozen zones and clusters) calls a checkmate, `SgoCount.mateB` calls it too, so each is one.
  `TestMateB.lean` does the same at level 5 (the ban on suicide): on 114 positions where the engine's level-5 count
  calls a checkmate, `SgoCountB.mateBan` calls it too, so by `mate_certB` each is one under the ban (the sheet:
  `engine/tests/data/mate_sheet_ban.txt`, made by `make_mate_sheet_ban`). All five are checked by `native_decide`.
- **Frozen zones and clusters in the runnable count.** They are proved (`SgoFrozen`, `SgoCluster`), but Lean's
  runnable count does not have them yet; a checkmate that needs them is tested only through the count without them.
- **The turn cap.** The game ends after turn 1000 (rule 6.3), and the trainer's games stop at a cap of their own (200
  turns on 9×9); both are counted as they stand there. The count does not know the cap, so in the last turns before it a
  checkmate can be called where the defender, by playing on to the cap, would have kept stones the attacker had no turns
  left to capture. (Found by a reviewer on 5×5: a checkmate by 5 that seven more turns would have made a draw.)
- **An attacker with no alive stone.** `SgoScore.mate_safe` assumes one, and Lean's count asks for one
  (`SgoCountB.mateWB`). Without it the one zone is the whole board, and the engine's count never reads it as closed
  (`mate_count`): it goes to the defender, so no checkmate is called.
