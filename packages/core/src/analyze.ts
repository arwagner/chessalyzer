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
	const stepper = createStepper(position, engine);
	while (
		!stepper.done() &&
		stepper.count() < MAX_ITERATIONS &&
		deps.clock() - start < budgetMs
	) {
		stepper.step();
	}
	return stepper.analysis();
}

/** The engine's loop, one iteration at a time, for an editor to step through. */
export type Stepper = {
	/** Runs the next iteration and gives it back; null once the analysis is done. */
	readonly step: () => Iteration | null;
	/** The rule the next iteration would act by, by its place in the engine; null when none matches. */
	readonly peek: () => number | null;
	/** True once an iteration found no rule matching. */
	readonly done: () => boolean;
	readonly count: () => number;
	/** The analysis so far: finished once done. */
	readonly analysis: () => Analysis;
};

/**
 * The loop with no budget: the caller decides when to step. Analyzing is this, stepped until done or out of
 * time, so stepping through an engine and analyzing with it always agree.
 */
export function createStepper(position: Position, engine: Engine): Stepper {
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

	const matching = (): number =>
		engine.findIndex((r) => r.prerequisites.every(matches));

	return {
		step() {
			if (finished) return null;
			const tried = current;
			const rule = matching();
			const changes: Change[] = [];
			const found = engine[rule];
			if (found === undefined) {
				finished = true;
			} else {
				for (const a of found.actions) act(a, changes);
			}
			const iteration = {
				node: tried.id,
				rule: found === undefined ? null : rule,
				changes,
			};
			iterations.push(iteration);
			return iteration;
		},
		peek() {
			if (finished) return null;
			const rule = matching();
			return rule < 0 ? null : rule;
		},
		done: () => finished,
		count: () => iterations.length,
		analysis: () => ({
			root: freeze(root),
			iterations: [...iterations],
			finished,
			chosenMove,
			evaluation: root.evaluation,
		}),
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
