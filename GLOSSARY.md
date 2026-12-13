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
How good a node's position is, as far as the analysis knows: a range from a lower bound to an upper bound,
in centipawns, from White's point of view (positive is good for White). The lower bound is what the
analysis has shown the position is at least worth, the upper bound what it might still be worth. Where both
are the same, the evaluation is exact. A node's evaluation comes from its position alone (static evaluation,
always exact), from its children's evaluations, or from analysis actions that set a bound.
_Avoid_: score, value, value range

**Lower bound**, **Upper bound**:
The two ends of an evaluation.
_Avoid_: alpha, beta (those are a window's), optimistic value, pessimistic value

**Static evaluation**:
The exact evaluation of a position from the position alone, without looking at its children. Material-only for now.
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
The components an editor builds, then uses to analyze positions, to study how it behaves: its rules in
order, and the patterns and knowledge sources its rules use. Engines differ by which components they have,
and by the order of their rules. Every engine analyzes the same way: it tries its rules on the current node,
again and again, until none matches. An editor may change an engine's components; it
stays the same engine, and earlier analyses by it are not kept in step.
_Avoid_: bot, AI, player, algorithm

**Component**:
One entry in an engine's list: a rule, a pattern or a knowledge source. Components belong to their engine;
two engines never share one, so changing one engine never changes another.
_Avoid_: module, plugin, feature

**Rule**:
A component made of one or more prerequisites and one or more analysis actions: when its prerequisites
match the current node, its analysis actions change the analysis. Where several rules match, the first in
the engine's list wins and the rest do nothing. When no rule matches, the analysis is done.
_Avoid_: heuristic, strategy, step

**Pattern**:
A component that matches relationships between pieces and squares in a node's position, such as a piece
attacked more often than it is defended, and makes assertions about what it matched, and may propose a
plan for each match. It is made of pattern
variables and board relations over them, every one of which must hold, or must not where it is negated.
Patterns are not tried on the current node the way rules are: they run only as part of a knowledge source.
_Avoid_: template, matcher, production

**Pattern variable**:
A named placeholder in a pattern that stands for a piece or a square, limited to its domain. Each match of
the pattern gives every pattern variable one value.
_Avoid_: binding, slot, parameter

**Domain**:
What a pattern variable may stand for: for example, any piece of the side to move, any piece of the other
side, the other side's king, or any square.
_Avoid_: type, range

**Board relation**:
One fact about pieces and squares in a position that a pattern requires, over its pattern variables, drawn
from a fixed vocabulary: for example, that a piece attacks a square, that a square is safe for a piece, or
that a capture wins at least some material.
_Avoid_: primitive, condition, predicate, clause

**Named pattern**:
A pattern chessalyzer comes with, such as en prise or pin, that an editor can add to an engine. The engine
gets its own copy, which the editor may then change.
_Avoid_: built-in pattern, library pattern

**Knowledge source**:
A named component that groups some of its engine's patterns, run on a node by an analysis action so that all
of its patterns are matched there together. A pattern may be in several knowledge sources of its engine. A
knowledge source with parameters is run only by goals, never directly by a rule.

**Parameter**:
A pattern variable a knowledge source declares, with its domain, that a goal must give a piece or square
for. While that goal runs the knowledge source, any of its patterns with a pattern variable of that name
matches only that piece or square.
_Avoid_: argument, input
_Avoid_: KS, module, pattern set

**Plan**:
What a pattern proposes the side to move at a node should try, from one of its matches: a sequence of plan
steps for that side, with a threat value. The other side's replies come between the steps, and the plan goes
on whatever they are. A plan fails when its next step cannot be taken. A plan is untried until a rule follows
it; as it is followed, the nodes it leads to carry the rest of it.
_Avoid_: strategy, idea, line, variation

**Plan step**:
One thing a plan has its side do next: a move made from the match's pattern variables, such as the rook to
d7, or a goal.
_Avoid_: action, step, plan move

**Goal**:
A plan step that names one of its engine's knowledge sources and gives each of its parameters a piece or
square from the match, for example a safe move of the rook to d7. Reaching it runs that knowledge source, whose plans fill it in with
concrete steps. The goal cannot be taken when that knowledge source proposes no plan.
_Avoid_: subgoal, target, objective

**Threat value**:
How much a plan expects to win if it works, in centipawns for the side that would follow it. Plans are
ranked by it.
_Avoid_: plan score, priority, gain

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
records none. Not the node's evaluation: a window is what the search passes down, an evaluation is what it
knows.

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
evaluation fails if that node has no evaluation; one that the evaluation is at least a number reads its
lower bound, and one that it is at most a number reads its upper bound; a mate evaluation check for White
reads the lower bound, and for Black the upper bound; a mate evaluation for White is at least any number, and
one for Black at most any number; and a mate evaluation check ignores how many plies away the mate is. Checks only say what must be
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
