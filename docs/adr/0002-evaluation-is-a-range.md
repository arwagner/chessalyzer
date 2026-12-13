# A node's evaluation is a range, not a number

A node's evaluation is a lower and an upper bound, not a single number, so that pattern-based engines that
search best-first, like PARADISE, can record what they have proven about a node separately from what they
still hope for, and decide where to look next by comparing bounds. Minimax and static evaluation set both
bounds to the same number, so those engines are unchanged.

## Considered Options

- **A number, with optional bounds beside it**: rejected, since it gives a node two places for its value,
  and they can disagree.
- **A number only, ranking by threat value**: rejected, since it leaves no way to stop once the best move's
  lower bound is at least every other move's upper bound, which is how PARADISE's search ends.

## Consequences

- Checks read bounds, not a single number. A check that the evaluation is at least N passes only on a lower
  bound of at least N, and one that it is at most N passes only on an upper bound of at most N. A bound the
  engine never established no longer counts as if it had.
- A range is not the same thing as a window. A window is the alpha/beta bounds a search passes down to a
  node; a range is what the analysis knows about the node's evaluation.
