import type { Evaluation } from "./evaluate.ts";
import type { Assertion, Match, Plan } from "./pattern.ts";
import type { Position, Square } from "./position.ts";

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
	/** Null until a rule evaluates it. */
	readonly evaluation: Evaluation | null;
	readonly pruned: boolean;
	/** In the order they were added; a node expanded all at once has them in move order (`legalMoves` order). */
	readonly children: readonly Node[];
	/** Made here by the patterns of knowledge sources run here, in the order they were made. */
	readonly assertions: readonly Assertion[];
	/** Proposed here by knowledge sources rules ran here, best threat first. */
	readonly plans: readonly ProposedPlan[];
	/** The rest of the plan this node is following; null when it follows none. */
	readonly following: Plan | null;
	/** The knowledge sources rules have run here, in order. */
	readonly knowledgeSources: readonly string[];
};

export type ProposedPlan = Plan & {
	/** True once a rule has followed it. */
	readonly tried: boolean;
};

/** One way an iteration changed the analysis. Replaying them in order rebuilds it. */
export type Change =
	| { readonly kind: "depth"; readonly node: number; readonly depth: number }
	/** Children were added to the node for the moves it had none for, each at `depth`, following `following`. */
	| {
			readonly kind: "expanded";
			readonly node: number;
			readonly children: readonly number[];
			readonly depth: number | null;
			readonly following: Plan | null;
	  }
	/** One child was added to the node, at `depth`, for a plan's step. */
	| {
			readonly kind: "added";
			readonly node: number;
			readonly child: number;
			readonly depth: number | null;
	  }
	/** A knowledge source ran on the node, with its parameters given `arguments`. */
	| {
			readonly kind: "knowledge-source";
			readonly node: number;
			readonly knowledgeSource: string;
			readonly arguments: readonly {
				readonly parameter: string;
				readonly square: Square;
			}[];
			readonly matches: readonly Match[];
			/** The plans it proposed to the node, best first: none when a goal ran it, as the goal takes them. */
			readonly proposed: readonly Plan[];
	  }
	/** The node's plan, by its place in the node's plans, was followed. */
	| {
			readonly kind: "plan-tried";
			readonly node: number;
			readonly plan: number;
	  }
	/** The node follows the rest of a plan from now on; null when its plan failed or it follows none. */
	| {
			readonly kind: "following";
			readonly node: number;
			readonly following: Plan | null;
	  }
	| {
			readonly kind: "evaluation";
			readonly node: number;
			readonly evaluation: Evaluation;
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
	readonly evaluation: Evaluation | null;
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
	const evaluations = new Map<number, Evaluation>();
	const assertions = new Map<number, Assertion[]>();
	const plans = new Map<number, ProposedPlan[]>();
	const following = new Map<number, Plan | null>();
	const sources = new Map<number, string[]>();
	let chosenMove: string | null = null;
	const final = new Map<number, Node>();
	walk(analysis.root, (n) => final.set(n.id, n));
	const listAt = <T>(map: Map<number, T[]>, id: number): T[] => {
		const list = map.get(id) ?? [];
		map.set(id, list);
		return list;
	};
	const taken = analysis.iterations.slice(0, Math.max(0, count));
	for (const iteration of taken) {
		for (const change of iteration.changes) {
			switch (change.kind) {
				case "depth":
					depths.set(change.node, change.depth);
					break;
				case "expanded":
					for (const child of change.children) {
						added.add(child);
						if (change.depth !== null) depths.set(child, change.depth);
						following.set(child, change.following);
					}
					break;
				case "added":
					added.add(change.child);
					if (change.depth !== null) depths.set(change.child, change.depth);
					break;
				case "evaluation":
					evaluations.set(change.node, change.evaluation);
					break;
				case "chosen-move":
					chosenMove = change.move;
					break;
				case "knowledge-source": {
					listAt(assertions, change.node).push(
						...change.matches.flatMap((m) => m.assertions),
					);
					if (change.arguments.length === 0) {
						listAt(sources, change.node).push(change.knowledgeSource);
					}
					const at = listAt(plans, change.node);
					at.push(...change.proposed.map((p) => ({ ...p, tried: false })));
					at.sort((a, b) => b.threat - a.threat);
					break;
				}
				case "plan-tried": {
					const at = listAt(plans, change.node);
					const plan = at[change.plan];
					if (plan !== undefined) at[change.plan] = { ...plan, tried: true };
					break;
				}
				case "following":
					following.set(change.node, change.following);
					break;
			}
		}
	}
	function build(n: Node): Node {
		return {
			...n,
			depth: depths.get(n.id) ?? null,
			evaluation: evaluations.get(n.id) ?? null,
			assertions: assertions.get(n.id) ?? [],
			plans: plans.get(n.id) ?? [],
			following: following.get(n.id) ?? null,
			knowledgeSources: sources.get(n.id) ?? [],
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
