import { type Position, type Side, sideToMove, status } from "./position.ts";

/** Centipawns. The king has no material value: both sides always have exactly one. */
export const PIECE_VALUES = {
	p: 100,
	n: 320,
	b: 330,
	r: 500,
	q: 900,
	k: 0,
} as const;

/**
 * The magnitude of the mate evaluation: `staticEvaluation` gives +MATE_EVALUATION when White has mated and
 * -MATE_EVALUATION when Black has. Far beyond any material total, so that once an engine adjusts it by the
 * ply of the mate, every mate still ranks above any material.
 */
export const MATE_EVALUATION = 100_000;

/**
 * Halfway to the mate evaluation: beyond any material total, and short of any mate evaluation however far an
 * engine has adjusted it by ply. So an evaluation past it is a mate evaluation.
 */
const MATE_THRESHOLD = MATE_EVALUATION / 2;

/** The largest magnitude a centipawn bound may have, so a bound never reaches into mate evaluations. */
export const MAX_BOUND = MATE_THRESHOLD - 1;

/** The side the evaluation says has mated or will mate, or null when it is not a mate evaluation. */
export function mateFor(evaluation: number): Side | null {
	if (evaluation > MATE_THRESHOLD) return "w";
	if (evaluation < -MATE_THRESHOLD) return "b";
	return null;
}

/**
 * What an analysis knows of a node's evaluation, from White's point of view: it has shown the position is
 * worth at least `lower`, and it may be worth as much as `upper`. Exact where they are the same. An end not
 * yet bounded is `EVALUATION_BOUND` (or its negation), never `Infinity`, so an analysis stays JSON-safe.
 */
export type Evaluation = { readonly lower: number; readonly upper: number };

export function exact(centipawns: number): Evaluation {
	return { lower: centipawns, upper: centipawns };
}

/** An evaluation nothing is known of yet. */
export function unbounded(): Evaluation {
	return { lower: -EVALUATION_BOUND, upper: EVALUATION_BOUND };
}

/** The end of the evaluation the side has shown it can get: for White the lower bound, for Black the upper. */
export function proven(evaluation: Evaluation, side: Side): number {
	return side === "w" ? evaluation.lower : evaluation.upper;
}

/** The end of the evaluation the side may still hope for: for White the upper bound, for Black the lower. */
export function hoped(evaluation: Evaluation, side: Side): number {
	return side === "w" ? evaluation.upper : evaluation.lower;
}

/** Whether `a` is strictly better than `b` for the side, as centipawns from White's point of view. */
export function betterFor(side: Side, a: number, b: number): boolean {
	return side === "w" ? a > b : a < b;
}

/**
 * Stands in for infinity in alpha/beta windows and in evaluations with an end not yet bounded. `Infinity` serialises to `null` in JSON, which would
 * corrupt analyses sent to the UI; this finite bound is larger than any evaluation an engine can give.
 */
export const EVALUATION_BOUND = 1_000_000;

/** Material-only, in centipawns from White's point of view. */
export function staticEvaluation(position: Position): number {
	switch (status(position)) {
		case "checkmate":
			return sideToMove(position) === "w" ? -MATE_EVALUATION : MATE_EVALUATION;
		case "stalemate":
		case "draw":
			return 0;
		case "ongoing":
			return material(position);
	}
}

// Reads the FEN's placement field directly: a validated FEN's piece letters are exactly the pieces on the
// board, so there is no need to go through the board library.
function material(position: Position): number {
	let total = 0;
	for (const ch of position.slice(0, position.indexOf(" "))) {
		const piece = ch.toLowerCase();
		if (!(piece in PIECE_VALUES)) continue;
		const value = PIECE_VALUES[piece as keyof typeof PIECE_VALUES];
		total += ch === piece ? -value : value;
	}
	return total;
}

/**
 * `staticEvaluation` for a node `ply` half-moves below the root. Mate evaluations are pulled toward zero by
 * the ply of the mate, so an engine prefers the faster of two mates (and, when being mated, the slower one).
 */
export function staticEvaluationAtPly(position: Position, ply: number): number {
	const evaluation = staticEvaluation(position);
	if (evaluation === MATE_EVALUATION) return evaluation - ply;
	if (evaluation === -MATE_EVALUATION) return evaluation + ply;
	return evaluation;
}
