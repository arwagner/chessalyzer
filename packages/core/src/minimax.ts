import {
	type Analyzer,
	analysisOf,
	type EvaluatedNode,
	type Node,
} from "./analysis.ts";
import { deepen, type PassResult } from "./deepen.ts";
import { staticEvaluationAtPly } from "./evaluate.ts";
import {
	legalMoves,
	type Position,
	play,
	sideToMove,
	status,
} from "./position.ts";

/**
 * A node the budget ran out inside is kept with what it reached, unevaluated; `null` means the budget ran out
 * before the node was reached at all.
 */
type Visit =
	| { readonly done: true; readonly node: EvaluatedNode }
	| { readonly done: false; readonly node: Node | null };

/**
 * Minimax, deepened until the analysis budget runs out: White maximises, Black minimises. Every node every
 * iteration visited is in the analysis, the cut-off iteration's included.
 */
export const minimax: Analyzer = (position, { budgetMs }, { clock }) =>
	analysisOf(
		deepen(budgetMs, clock, (depth, outOfTime) =>
			minimaxPass(position, depth, outOfTime),
		),
	);

function minimaxPass(
	position: Position,
	depth: number,
	outOfTime: () => boolean,
): PassResult {
	// Lives in this call, not the module, so every iteration numbers its nodes from 0.
	let nextId = 0;
	let stoppedByDepth = false;

	function visit(
		fen: Position,
		move: string | null,
		remaining: number,
		ply: number,
	): Visit {
		if (outOfTime()) return { done: false, node: null };
		const id = nextId++;
		const common = { id, fen, move, depth: remaining, entry: null, exit: null };
		const ongoing = status(fen) === "ongoing";
		if (remaining === 0 || !ongoing) {
			if (ongoing) stoppedByDepth = true;
			const evaluation = staticEvaluationAtPly(fen, ply);
			return {
				done: true,
				node: { ...common, evaluation, pruned: false, children: [] },
			};
		}
		const children: Node[] = [];
		const evaluations: number[] = [];
		for (const san of legalMoves(fen)) {
			const child = visit(play(fen, san), san, remaining - 1, ply + 1);
			if (child.node !== null) children.push(child.node);
			if (!child.done) {
				return {
					done: false,
					node: { ...common, evaluation: null, pruned: false, children },
				};
			}
			evaluations.push(child.node.evaluation);
		}
		const evaluation =
			sideToMove(fen) === "w"
				? Math.max(...evaluations)
				: Math.min(...evaluations);
		return {
			done: true,
			node: { ...common, evaluation, pruned: false, children },
		};
	}

	const root = visit(position, null, depth, 0);
	return root.done
		? { finished: true, root: root.node, stoppedByDepth }
		: { finished: false, root: root.node };
}
