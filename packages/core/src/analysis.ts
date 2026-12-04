import type { Position } from "./position.ts";

export type Algorithm = "random" | "minimax" | "alphabeta";

export type AnalyzeOptions = {
	readonly algorithm: Algorithm;
	/**
	 * The analysis budget in milliseconds of the clock the engine is given. The engine picks its own
	 * analysis depth within it.
	 */
	readonly budgetMs: number;
	/** Seeds the PRNG of algorithms that choose at random, so the same seed replays the same analysis. */
	readonly seed: number;
};

/**
 * Milliseconds since some fixed origin, never decreasing. Analyzing reads time only through this, so with a
 * fake clock it is deterministic and can be replayed exactly.
 */
export type Clock = () => number;

export type AnalyzeDeps = {
	readonly clock: Clock;
};

/** Alpha/beta bounds. Finite (see `EVALUATION_BOUND`) so an analysis survives JSON. */
export type Window = {
	readonly alpha: number;
	readonly beta: number;
};

export type Node = {
	/** Unique within its iteration, assigned in the order the engine visited nodes. */
	readonly id: number;
	readonly fen: Position;
	/** SAN of the move that led here; null at the root. */
	readonly move: string | null;
	/** Plies left to look ahead from this node. */
	readonly depth: number;
	/** null for algorithms without a window, such as minimax. */
	readonly entry: Window | null;
	readonly exit: Window | null;
	/**
	 * From White's point of view. null when pruned, since a pruned node was never evaluated, and when the
	 * budget ran out before the node was finished.
	 */
	readonly evaluation: number | null;
	readonly pruned: boolean;
	/** In move order (`legalMoves` order). */
	readonly children: readonly Node[];
};

export type EvaluatedNode = Node & { readonly evaluation: number };

export type FinishedIteration = {
	readonly finished: true;
	/** Its depth is the depth this iteration looked ahead to. */
	readonly root: Node;
	/** null when the root is not expanded: the game is already over, or the iteration is at depth 0. */
	readonly chosenMove: string | null;
	/** The root's evaluation, from White's point of view. */
	readonly evaluation: number;
};

/**
 * Cut off by the analysis budget. It keeps the nodes it reached, so the work is shown and counted, but its
 * root has no evaluation, so it has no chosen move either.
 */
export type UnfinishedIteration = {
	readonly finished: false;
	readonly root: Node;
};

export type Iteration = FinishedIteration | UnfinishedIteration;

export type Analysis = {
	/** In the order the engine made them; only the last can be unfinished. */
	readonly iterations: readonly Iteration[];
	/** The deepest finished iteration's chosen move: the move the engine would play. */
	readonly chosenMove: string | null;
	/** The deepest finished iteration's evaluation. */
	readonly evaluation: number;
};

/** One algorithm. `analyze` validates the options before calling it. */
export type Analyzer = (
	position: Position,
	options: AnalyzeOptions,
	deps: AnalyzeDeps,
) => Analysis;

export function finishedIteration(root: EvaluatedNode): FinishedIteration {
	return {
		finished: true,
		root,
		chosenMove: chosenChild(root)?.move ?? null,
		evaluation: root.evaluation,
	};
}

export function unfinishedIteration(root: Node): UnfinishedIteration {
	return { finished: false, root };
}

/** The one place an analysis is put together, so its chosen move and evaluation always agree with its iterations. */
export function analysisOf(iterations: readonly Iteration[]): Analysis {
	const { chosenMove, evaluation } = deepestFinished({ iterations });
	return { iterations, chosenMove, evaluation };
}

/** Throws on an analysis with no finished iteration: every engine finishes at least depth 0. */
export function deepestFinished(analysis: {
	readonly iterations: readonly Iteration[];
}): FinishedIteration {
	const finished = analysis.iterations.findLast(
		(i): i is FinishedIteration => i.finished,
	);
	if (finished === undefined) {
		throw new Error("an analysis has at least one finished iteration");
	}
	return finished;
}

/**
 * The child a node's evaluation came from: the first in move order, not pruned, whose evaluation equals the
 * node's. One rule for the engine's chosen move and for anything reading an iteration afterwards, since the
 * iteration records evaluations and not the pick itself.
 */
export function chosenChild(node: Node): Node | undefined {
	if (node.evaluation === null) return undefined;
	return node.children.find(
		(c) => !c.pruned && c.evaluation === node.evaluation,
	);
}
