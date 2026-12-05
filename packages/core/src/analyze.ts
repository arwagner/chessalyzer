import type {
	Analysis,
	AnalyzeDeps,
	Change,
	Iteration,
	Node,
} from "./analysis.ts";
import type { AnalysisAction, Engine, Prerequisite } from "./engine.ts";
import { staticEvaluationAtPly } from "./evaluate.ts";
import {
	legalMoves,
	type Position,
	play,
	sideToMove,
	status,
} from "./position.ts";

/**
 * Past this many iterations an analysis is cut off as if its budget had run out. An engine stuck matching
 * the same rule would otherwise fill memory, and the response, with iterations that change nothing.
 */
export const MAX_ITERATIONS = 200_000;

type Working = {
	readonly id: number;
	readonly fen: Position;
	readonly move: string | null;
	readonly ply: number;
	readonly parent: Working | null;
	depth: number | null;
	evaluation: number | null;
	children: Working[];
};

/**
 * Runs the engine's loop: try the rules on the current node, the first that matches changing the analysis,
 * until none matches or the budget runs out. The clock comes in through `deps` so that analyzing stays
 * deterministic given its inputs: the same position, engine, budget and clock readings give the same
 * analysis. A bad budget is a caller bug (the server validates the editor's input first), so it throws.
 */
export function analyze(
	position: Position,
	engine: Engine,
	budgetMs: number,
	deps: AnalyzeDeps,
): Analysis {
	if (!Number.isFinite(budgetMs) || budgetMs <= 0) {
		throw new RangeError(`budgetMs must be a positive number, got ${budgetMs}`);
	}
	const start = deps.clock();
	let nextId = 0;
	const node = (
		fen: Position,
		move: string | null,
		parent: Working | null,
	): Working => ({
		id: nextId++,
		fen,
		move,
		ply: parent === null ? 0 : parent.ply + 1,
		parent,
		depth: parent?.depth == null ? null : parent.depth - 1,
		evaluation: null,
		children: [],
	});
	const root = node(position, null, null);
	let current = root;
	let chosenMove: string | null = null;
	const iterations: Iteration[] = [];
	let finished = false;

	const matches = (p: Prerequisite): boolean => {
		switch (p.kind) {
			case "is-root":
				return current.parent === null;
			case "depth-unset":
				return current.depth === null;
			case "depth-is":
				return current.depth === p.depth;
			case "depth-more-than":
				return current.depth !== null && current.depth > p.depth;
			case "game-ongoing":
				return status(current.fen) === "ongoing";
			case "game-over":
				return status(current.fen) !== "ongoing";
			case "no-children":
				return current.children.length === 0;
			case "has-children":
				return current.children.length > 0;
			case "evaluated":
				return current.evaluation !== null;
			case "not-evaluated":
				return current.evaluation === null;
			case "every-child-evaluated":
				return (
					current.children.length > 0 &&
					current.children.every((c) => c.evaluation !== null)
				);
			case "some-child-not-evaluated":
				return current.children.some((c) => c.evaluation === null);
			case "side-to-move":
				return sideToMove(current.fen) === p.side;
			case "chosen-move-set":
				return chosenMove !== null;
			case "chosen-move-not-set":
				return chosenMove === null;
		}
	};

	// Each action that changes nothing records nothing, so an iteration's changes are exactly what it did.
	const act = (a: AnalysisAction, changes: Change[]): void => {
		switch (a.kind) {
			case "set-depth":
				current.depth = a.depth;
				changes.push({ kind: "depth", node: current.id, depth: a.depth });
				return;
			case "expand": {
				if (current.children.length > 0) return;
				if (status(current.fen) !== "ongoing") return;
				const parent = current;
				parent.children = legalMoves(parent.fen).map((san) =>
					node(play(parent.fen, san), san, parent),
				);
				changes.push({
					kind: "expanded",
					node: parent.id,
					depth: parent.depth === null ? null : parent.depth - 1,
				});
				return;
			}
			case "evaluate-statically":
				evaluate(staticEvaluationAtPly(current.fen, current.ply), changes);
				return;
			case "evaluate-from-children": {
				const best = bestChild(current);
				if (best?.evaluation != null) evaluate(best.evaluation, changes);
				return;
			}
			case "go-to-first-unevaluated-child": {
				const next = current.children.find((c) => c.evaluation === null);
				if (next) current = next;
				return;
			}
			case "go-to-parent":
				if (current.parent) current = current.parent;
				return;
			case "choose-best-child": {
				if (current.parent !== null) return;
				const best = bestChild(current);
				if (best?.move == null) return;
				chosenMove = best.move;
				changes.push({ kind: "chosen-move", move: best.move });
				return;
			}
		}
	};

	const evaluate = (evaluation: number, changes: Change[]): void => {
		current.evaluation = evaluation;
		changes.push({ kind: "evaluation", node: current.id, evaluation });
	};

	for (;;) {
		if (
			iterations.length >= MAX_ITERATIONS ||
			deps.clock() - start >= budgetMs
		) {
			break;
		}
		const tried = current;
		const rule = engine.findIndex((r) => r.prerequisites.every(matches));
		const changes: Change[] = [];
		const found = engine[rule];
		if (found === undefined) {
			iterations.push({ node: tried.id, rule: null, changes });
			finished = true;
			break;
		}
		for (const a of found.actions) act(a, changes);
		iterations.push({ node: tried.id, rule, changes });
	}

	return {
		root: freeze(root),
		iterations,
		finished,
		chosenMove,
		evaluation: root.evaluation,
	};
}

/** The evaluated child best for the side to move; the first in move order on a tie. */
function bestChild(n: Working): Working | undefined {
	const white = sideToMove(n.fen) === "w";
	let best: Working | undefined;
	for (const c of n.children) {
		if (c.evaluation === null) continue;
		if (
			best?.evaluation == null ||
			(white ? c.evaluation > best.evaluation : c.evaluation < best.evaluation)
		) {
			best = c;
		}
	}
	return best;
}

function freeze(n: Working): Node {
	return {
		id: n.id,
		fen: n.fen,
		move: n.move,
		depth: n.depth,
		evaluation: n.evaluation,
		pruned: false,
		children: n.children.map(freeze),
	};
}
