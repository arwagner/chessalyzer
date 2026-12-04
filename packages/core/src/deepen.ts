import {
	type Clock,
	type EvaluatedNode,
	finishedIteration,
	type Iteration,
	type Node,
	unfinishedIteration,
} from "./analysis.ts";

/** What one depth-limited pass reached. */
export type PassResult =
	| {
			readonly finished: true;
			readonly root: EvaluatedNode;
			/** Whether any leaf was ongoing and only stopped by depth, so a deeper pass could see more. */
			readonly stoppedByDepth: boolean;
	  }
	| {
			readonly finished: false;
			/** The nodes it reached before the budget ran out; null if it ran out before the root. */
			readonly root: Node | null;
	  };

/** One depth-limited pass from the root, stopping at the first `outOfTime()` that is true. */
export type DepthPass = (depth: number, outOfTime: () => boolean) => PassResult;

/**
 * Iterative deepening: how an engine picks its own analysis depth within an analysis budget. Runs `pass` at
 * depth 0, 1, 2, ... and keeps one iteration per pass, the one the budget cut off included, so the analysis
 * shows all the work the engine did. Stops early once no leaf of a pass was stopped by depth, since deeper
 * passes would find the same tree.
 */
export function deepen(
	budgetMs: number,
	clock: Clock,
	pass: DepthPass,
): Iteration[] {
	const start = clock();
	const outOfTime = () => clock() - start >= budgetMs;
	// Depth 0 is one static evaluation, too cheap to time, so every analysis has a finished iteration.
	let last = pass(0, () => false);
	if (!last.finished) throw new Error("a depth 0 pass cannot run out");
	const iterations: Iteration[] = [finishedIteration(last.root)];
	for (let depth = 1; last.stoppedByDepth; depth++) {
		const next = pass(depth, outOfTime);
		if (!next.finished) {
			if (next.root !== null) iterations.push(unfinishedIteration(next.root));
			break;
		}
		iterations.push(finishedIteration(next.root));
		last = next;
	}
	return iterations;
}
