# Glossary

The words the code, tests, issues and specs in this repo use. When one of these appears in a name or a
comment, it means exactly this.

## Board

**Position**:
A chess position, written as a [FEN](https://en.wikipedia.org/wiki/Forsyth%E2%80%93Edwards_Notation)
string. Positions are passed around as FEN, not as board objects.
_Avoid_: board, state

**Move**:
One legal move from a position, written in SAN.
_Avoid_: action, UCI move

**Side to move**:
White or Black: the side whose turn it is in a position.
_Avoid_: turn, colour, player

**Game status**:
Whether a position is ongoing, checkmate, stalemate or draw. Here "draw" means any draw other than
stalemate: the fifty-move rule or insufficient material.
_Avoid_: result, outcome, game over

## Evaluation

**Evaluation**:
How good a position is: an integer in centipawns, from White's point of view (positive is good for White).
A position's evaluation comes either from the position alone (static evaluation) or from its children's
evaluations.
_Avoid_: score, value

**Static evaluation**:
The evaluation of a position from the position alone, without looking at its children. Material-only for now.
_Avoid_: eval, heuristic

**Mate evaluation**:
The evaluation given to a checkmated position. It is larger in magnitude than any material evaluation,
positive when White has mated and negative when Black has, and is adjusted by the ply of the mate so a
faster mate is better than a slower one.
_Avoid_: mate score

## People

**Editor**:
The person who uses chessalyzer: composes engines, runs them on positions, and maintains suites of
exemplars.
_Avoid_: user, builder, researcher

## Engines and analyzing

**Engine**:
An ordered list of components that an editor builds, then uses to analyze positions, to study how it behaves.
Engines differ by which components they list, and in what order. Every engine analyzes the same way: it
tries its rules on the current node, again and again, until none matches. An editor may change an engine's components; it
stays the same engine, and earlier analyses by it are not kept in step.
_Avoid_: bot, AI, player, algorithm

**Component**:
One entry in an engine's list. For now every component is a rule; other kinds may come later.
_Avoid_: module, plugin, feature

**Rule**:
A component made of one or more prerequisites and one or more analysis actions: when its prerequisites
match the current node, its analysis actions change the analysis. Where several rules match, the first in
the engine's list wins and the rest do nothing. When no rule matches, the analysis is done.
_Avoid_: heuristic, strategy, step

**Prerequisite**:
What a rule matches against one node: something about its position, or about what the analysis holds there
so far. Drawn from a fixed vocabulary, some taking settings: for example, depth is 0.
_Avoid_: condition, trigger, guard

**Analysis action**:
A change a rule makes to the analysis when its prerequisites match, drawn from a fixed vocabulary, some
taking settings: for example, evaluate statically. Some say which node becomes the current node next, so an
engine's rules decide the order it looks at variations in.
_Avoid_: effect, operation, step

**Current node**:
The node an engine's rules are tried on. An analysis starts with the root as its current node; analysis
actions move it.
_Avoid_: cursor, focus, selected node

**Node**:
A position reached while analyzing, by one move from its parent node. In an analysis, a node records its
position, the move that led to it, its depth, its window, its evaluation and whether it was pruned.
_Avoid_: branch, vertex

**Root**:
The node an analysis starts from: the position being analyzed.

**Leaf**:
A node given its static evaluation instead of being expanded.

**Ply**:
A node's distance from the root in half-moves. The root is ply 0.
_Avoid_: level, height

**Depth**:
The number of plies left to look ahead from a node. A node at depth 0 is a leaf.

**Analysis depth**:
The greatest ply of any evaluated node in an analysis: how far the engine looked ahead. Chosen by the
engine, not given to it.
_Avoid_: search depth

**Analyze**:
To run an engine on a position for a given analysis budget, producing an analysis. Deterministic given its
inputs, the clock among them: the same position, engine, budget and clock readings give the same
analysis.
_Avoid_: search

**Analysis budget**:
How long an engine is given to analyze a position, in time. The engine decides how deep to go within it,
and must finish within it. An analysis the budget runs out during is unfinished.
_Avoid_: search budget, time limit, timeout, time control

## Analysis

**Analysis**:
Everything an engine produces when it analyzes a position: the nodes it reached, and the iterations that
reached them, in order. Replayable iteration by iteration in the UI.
_Avoid_: search result, trace, log

**Iteration**:
One time round an engine's loop: its rules are tried on the current node, and the first that matches
changes the analysis. The last iteration of a finished analysis is the one where no rule matches.
_Avoid_: pass, step, analysis step, round

**Chosen move**:
The move an analysis plays from its root, chosen by an analysis action. An analysis has none unless one of
its rules chose one.
_Avoid_: best move, result

**Variation**:
A line of moves in an analysis, from the root down to a node. An analysis's variations branch off one
another where they share a starting sequence. There is not always a single best variation.
_Avoid_: line, branch, path, principal variation, PV

**Assertion**:
A claim about a subject in a specific position, made by one of an engine's components while analyzing,
recorded in the analysis along with the rule that made it. For example, that the bishop on f3 is
bad, or that a transposition table has seen the position before.
_Avoid_: event, finding, note

**Claim**:
What an assertion says about its subject, drawn from a fixed vocabulary: for example, bad.
_Avoid_: tag, label, annotation

**Subject**:
What an assertion is about, within its position: a piece, a square, a move, or the whole position.
_Avoid_: target, object

**Window**:
The alpha/beta bounds at a node, recorded both on entry and on exit. An engine that narrows no window
records none.

**Pruned node**:
A node skipped after a cutoff. It is present in the analysis so the UI can show it, but it was never
expanded or evaluated: it has no evaluation and no children.
_Avoid_: pruned move

**Visited node count**:
The number of nodes in an analysis that are not pruned: how many variations the engine looked at. On a
single exemplar, of two engines that pass the same number of checks, the one with the lower visited node
count is better.

## Exemplars

**Exemplar**:
A position together with the checks an editor has specified for it. An engine passes an exemplar when its
analysis of that position satisfies every check. An engine that overruns its analysis budget fails every
check of its exemplar.
_Avoid_: puzzle, test case, problem, study position

**Exemplar number**:
The number an exemplar is given when it is added to a suite: 1 for the first, then one more than any the
suite has given before. It never changes, and is never given again in that suite, even after its exemplar
is removed.
_Avoid_: index, id, place, position (a position is a board)

**Description**:
Free text an editor may give an exemplar to say why it is in its suite, such as what it tests or what an
engine must see to pass it. Optional, and not part of what an engine is judged on.
_Avoid_: note, name, label, comment

**Check**:
One thing an exemplar requires an engine's analysis of its position to contain or choose. For example, that
the analysis includes the variation Bxf7 Kxf7 d4, that it chooses the move Bxf7, that the evaluation after
Bxf7 Kxf7 d4 is at least +300 or at most -100, that the evaluation after Bxf7 Kxf7 Qh5 is a mate evaluation
for White, or that it asserts the bishop on f3 is bad in a given position. A variation counts as included
only if none of its nodes was pruned; it may continue past the moves the check names. A check about a node's
evaluation fails if that node has no evaluation; it takes the evaluation at face value, even where the engine
only established a bound; a mate evaluation for White is at least any number, and one for Black at most any
number; and a mate evaluation check ignores how many plies away the mate is. Checks only say what must be
there, never what must not. A check looks at the analysis as its last iteration left it.
_Avoid_: test, expectation, criterion

**Suite**:
A named collection of exemplars that an editor maintains, for running engines over and comparing them.
A suite holds a given position at most once. An editor may change an exemplar's position, for example to
correct it; it stays the same exemplar, keeping its description and checks, and keeping them consistent with
the new position is up to the editor.
_Avoid_: study, set, benchmark, collection

**Suite run**:
Running one or more engines over every exemplar in a suite with one analysis budget chosen for the run,
giving each engine's passed checks and visited node count per exemplar. On a single exemplar, the better
engine passes more checks, or the same number with a lower visited node count. Over the suite, the better
engine is the one that is better on more exemplars.
_Avoid_: benchmark, test run
