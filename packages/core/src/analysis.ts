import type { Position } from "./position.ts";

/**
 * Milliseconds since some fixed origin, never decreasing. Analyzing reads time only through this, so with a
 * fake clock it is deterministic and can be replayed exactly.
 */
export type Clock = () => number;

export type AnalyzeDeps = {
	readonly clock: Clock;
};

export type Node = {
	/** Unique within its analysis, given in the order the nodes were added. The root is 0. */
	readonly id: number;
	readonly fen: Position;
	/** SAN of the move that led here; null at the root. */
	readonly move: string | null;
	/** Plies left to look ahead; null until a rule sets it, or its parent's when it was expanded. */
	readonly depth: number | null;
	/** From White's point of view; null until a rule evaluates it. */
	readonly evaluation: number | null;
	readonly pruned: boolean;
	/** In move order (`legalMoves` order). */
	readonly children: readonly Node[];
};

/** One way an iteration changed the analysis. Replaying them in order rebuilds it. */
export type Change =
	| { readonly kind: "depth"; readonly node: number; readonly depth: number }
	/** The node's children were added, the ones it has in the analysis's final tree, each at `depth`. */
	| {
			readonly kind: "expanded";
			readonly node: number;
			readonly depth: number | null;
	  }
	| {
			readonly kind: "evaluation";
			readonly node: number;
			readonly evaluation: number;
	  }
	| { readonly kind: "chosen-move"; readonly move: string };

export type Iteration = {
	/** The node the rules were tried on: the current node. */
	readonly node: number;
	/** Index into the engine's components of the rule that matched; null when none did. */
	readonly rule: number | null;
	readonly changes: readonly Change[];
};

export type Analysis = {
	/** The tree as the last iteration left it. */
	readonly root: Node;
	/** In order. In a finished analysis the last is the one no rule matched. */
	readonly iterations: readonly Iteration[];
	/** False when the analysis budget ran out first. */
	readonly finished: boolean;
	/** Null unless a rule chose one. */
	readonly chosenMove: string | null;
	/** The root's evaluation as the last iteration left it. */
	readonly evaluation: number | null;
};

/** The analysis as it stood after its first `count` iterations: the tree, and the chosen move by then. */
export type AnalysisState = {
	readonly root: Node;
	readonly chosenMove: string | null;
	/** The node the next iteration tries the rules on; the last one tried once every iteration is in. */
	readonly current: number;
};

/** Rebuilds the tree from the root alone by replaying iterations, so the UI can step through an analysis. */
export function stateAfter(analysis: Analysis, count: number): AnalysisState {
	const added = new Set<number>([analysis.root.id]);
	const depths = new Map<number, number>();
	const evaluations = new Map<number, number>();
	let chosenMove: string | null = null;
	const final = new Map<number, Node>();
	walk(analysis.root, (n) => final.set(n.id, n));
	const taken = analysis.iterations.slice(0, Math.max(0, count));
	for (const iteration of taken) {
		for (const change of iteration.changes) {
			switch (change.kind) {
				case "depth":
					depths.set(change.node, change.depth);
					break;
				case "expanded":
					for (const child of final.get(change.node)?.children ?? []) {
						added.add(child.id);
						if (change.depth !== null) depths.set(child.id, change.depth);
					}
					break;
				case "evaluation":
					evaluations.set(change.node, change.evaluation);
					break;
				case "chosen-move":
					chosenMove = change.move;
					break;
			}
		}
	}
	function build(n: Node): Node {
		return {
			...n,
			depth: depths.get(n.id) ?? null,
			evaluation: evaluations.get(n.id) ?? null,
			children: n.children.filter((c) => added.has(c.id)).map(build),
		};
	}
	const next = analysis.iterations[taken.length];
	const current =
		next?.node ?? analysis.iterations.at(-1)?.node ?? analysis.root.id;
	return { root: build(analysis.root), chosenMove, current };
}

/** The greatest ply of any evaluated node: how far the engine looked ahead. Null when nothing was evaluated. */
export function analysisDepth(root: Node): number | null {
	let deepest: number | null = null;
	function visit(n: Node, ply: number): void {
		if (n.evaluation !== null && (deepest === null || ply > deepest)) {
			deepest = ply;
		}
		for (const c of n.children) visit(c, ply + 1);
	}
	visit(root, 0);
	return deepest;
}

/** Nodes that are not pruned. */
export function visitedNodeCount(root: Node): number {
	let count = 0;
	walk(root, (n) => {
		if (!n.pruned) count++;
	});
	return count;
}

export function findNode(root: Node, id: number): Node | undefined {
	if (root.id === id) return root;
	for (const c of root.children) {
		const hit = findNode(c, id);
		if (hit) return hit;
	}
	return undefined;
}

function walk(n: Node, visit: (n: Node) => void): void {
	visit(n);
	for (const c of n.children) walk(c, visit);
}
