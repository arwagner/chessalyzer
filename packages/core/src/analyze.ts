import type {
	Analysis,
	AnalyzeDeps,
	Change,
	Iteration,
	Node,
	ProposedPlan,
} from "./analysis.ts";
import type { AnalysisAction, Engine, Prerequisite } from "./engine.ts";
import {
	betterFor,
	type Evaluation,
	exact,
	hoped,
	proven,
	staticEvaluationAtPly,
	unbounded,
} from "./evaluate.ts";
import {
	type Assertion,
	type Plan,
	type PlanStep,
	runKnowledgeSource,
} from "./pattern.ts";
import {
	legalMoves,
	moveBetween,
	type Position,
	play,
	type Square,
	sideToMove,
	status,
} from "./position.ts";

/**
 * Past this many iterations an analysis is cut off as if its budget had run out. An engine stuck matching
 * the same rule would otherwise fill memory, and the response, with iterations that change nothing.
 */
export const MAX_ITERATIONS = 200_000;

/**
 * How many goals in a row a plan step may elaborate before the step is taken as failed: a goal whose
 * knowledge source proposes plans that start with goals could otherwise elaborate for ever.
 */
export const MAX_ELABORATIONS = 8;

type Working = {
	readonly id: number;
	readonly fen: Position;
	readonly move: string | null;
	readonly ply: number;
	readonly parent: Working | null;
	depth: number | null;
	evaluation: Evaluation | null;
	children: Working[];
	/** True once every legal move has a child, so a child not yet evaluated could still be anything. */
	fullyExpanded: boolean;
	assertions: Assertion[];
	plans: ProposedPlan[];
	following: Plan | null;
	knowledgeSources: string[];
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
 * time, so stepping through an engine and analyzing with it always agree. The engine must already be read
 * (`parseEngine`), so every knowledge source and pattern its rules name is there.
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
		fullyExpanded: false,
		assertions: [],
		plans: [],
		following: null,
		knowledgeSources: [],
	});
	const root = node(position, null, null);
	let current = root;
	let chosenMove: string | null = null;
	const iterations: Iteration[] = [];
	let finished = false;

	const following = (n: Working) => n.following;
	const planSideToMove = (n: Working) =>
		n.following !== null && n.following.side === sideToMove(n.fen);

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
			case "knowledge-source-run":
				return current.knowledgeSources.includes(p.knowledgeSource);
			case "knowledge-source-not-run":
				return !current.knowledgeSources.includes(p.knowledgeSource);
			case "has-assertion":
				return current.assertions.some((a) => a.claim === p.claim);
			case "has-untried-plan":
				return current.plans.some((plan) => !plan.tried);
			case "no-untried-plan":
				return current.plans.every((plan) => plan.tried);
			case "following-plan":
				return following(current) !== null;
			case "not-following-plan":
				return following(current) === null;
			case "plan-side-to-move":
				return planSideToMove(current);
			case "other-side-to-move":
				return following(current) !== null && !planSideToMove(current);
			case "plan-step-left":
				return (following(current)?.steps.length ?? 0) > 0;
			case "no-plan-step-left":
				return following(current)?.steps.length === 0;
			case "best-child-separated":
				return separated(current);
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
				if (current.fullyExpanded) return;
				if (status(current.fen) !== "ongoing") return;
				const parent = current;
				const had = new Set(parent.children.map((c) => c.move));
				// The defense's replies to a plan go on following it; the plan's own side chooses its next move.
				const inherited = planSideToMove(parent) ? null : parent.following;
				const added = legalMoves(parent.fen)
					.filter((san) => !had.has(san))
					.map((san) => {
						const child = node(play(parent.fen, san), san, parent);
						child.following = inherited;
						return child;
					});
				parent.children = [...parent.children, ...added];
				parent.fullyExpanded = true;
				if (added.length === 0) return;
				changes.push({
					kind: "expanded",
					node: parent.id,
					children: added.map((c) => c.id),
					depth: parent.depth === null ? null : parent.depth - 1,
					following: inherited,
				});
				return;
			}
			case "evaluate-statically":
				evaluate(exact(staticAt(current)), changes);
				return;
			case "evaluate-from-children": {
				const backed = fromChildren(current);
				if (backed !== null) evaluate(backed, changes);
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
			case "run-knowledge-source": {
				const source = engine.knowledgeSources.find(
					(s) => s.name === a.knowledgeSource,
				);
				if (source === undefined) return;
				const run = runKnowledgeSource(current.fen, source, engine.patterns);
				current.assertions.push(...run.matches.flatMap((m) => m.assertions));
				current.knowledgeSources.push(source.name);
				current.plans.push(...run.plans.map((p) => ({ ...p, tried: false })));
				current.plans.sort((x, y) => y.threat - x.threat);
				changes.push({
					kind: "knowledge-source",
					node: current.id,
					knowledgeSource: source.name,
					arguments: [],
					matches: run.matches,
					proposed: run.plans,
				});
				return;
			}
			case "follow-best-untried-plan": {
				const index = current.plans.findIndex((p) => !p.tried);
				const plan = current.plans[index];
				if (plan === undefined) return;
				current.plans[index] = { ...plan, tried: true };
				changes.push({ kind: "plan-tried", node: current.id, plan: index });
				const { tried: _, ...rest } = plan;
				takeStep(rest, changes);
				return;
			}
			case "take-plan-step": {
				const plan = current.following;
				if (plan === null || plan.steps.length === 0) return;
				if (!planSideToMove(current)) return;
				if (!takeStep(plan, changes)) setFollowing(current, null, changes);
				return;
			}
			case "evaluate-with-threats": {
				const s = staticAt(current);
				const best = current.plans.find((p) => !p.tried);
				if (best === undefined) {
					evaluate(exact(s), changes);
				} else if (best.side === "w") {
					evaluate({ lower: s, upper: s + best.threat }, changes);
				} else {
					evaluate({ lower: s - best.threat, upper: s }, changes);
				}
				return;
			}
			case "go-to-root":
				current = root;
				return;
			case "go-to-most-promising-child":
			case "go-to-second-most-promising-child": {
				const ranked = byPromise(current);
				const next =
					a.kind === "go-to-most-promising-child" ? ranked[0] : ranked[1];
				if (next) current = next;
				return;
			}
			case "back-up-to-root": {
				for (let n: Working | null = current; n !== null; n = n.parent) {
					const backed = fromChildren(n);
					if (backed === null || sameEvaluation(backed, n.evaluation)) continue;
					n.evaluation = backed;
					changes.push({ kind: "evaluation", node: n.id, evaluation: backed });
				}
				current = root;
				return;
			}
		}
	};

	const evaluate = (evaluation: Evaluation, changes: Change[]): void => {
		current.evaluation = evaluation;
		changes.push({ kind: "evaluation", node: current.id, evaluation });
	};

	const setFollowing = (
		n: Working,
		plan: Plan | null,
		changes: Change[],
	): void => {
		n.following = plan;
		changes.push({ kind: "following", node: n.id, following: plan });
	};

	/**
	 * Takes the plan's first step from the current node: any goals at its head are elaborated by running their
	 * knowledge sources here and putting the best plan's steps in their place; then its move is played, as a
	 * child that follows the rest of the plan, and that child becomes the current node. False, with the
	 * current node unchanged, when the step cannot be taken: a goal proposes nothing, or the move is illegal.
	 */
	const takeStep = (plan: Plan, changes: Change[]): boolean => {
		let steps = [...plan.steps];
		for (let i = 0; steps[0]?.kind === "goal"; i++) {
			if (i >= MAX_ELABORATIONS) return false;
			const goal = steps[0];
			const source = engine.knowledgeSources.find(
				(s) => s.name === goal.knowledgeSource,
			);
			if (source === undefined) return false;
			const run = runKnowledgeSource(
				current.fen,
				source,
				engine.patterns,
				goal.arguments,
			);
			current.assertions.push(...run.matches.flatMap((m) => m.assertions));
			changes.push({
				kind: "knowledge-source",
				node: current.id,
				knowledgeSource: source.name,
				arguments: goal.arguments,
				matches: run.matches,
				proposed: [],
			});
			const best = run.plans[0];
			if (best === undefined) return false;
			steps = [...best.steps, ...steps.slice(1)];
		}
		const step = steps[0];
		if (step?.kind !== "move") return false;
		const san = moveBetween(current.fen, step.from, step.to);
		if (san === null) return false;
		const rest = {
			...plan,
			steps: steps.slice(1).map(moved(step.from, step.to)),
		};
		let child = current.children.find((c) => c.move === san);
		if (child === undefined) {
			child = node(play(current.fen, san), san, current);
			current.children = [...current.children, child];
			changes.push({
				kind: "added",
				node: current.id,
				child: child.id,
				depth: child.depth,
			});
		}
		setFollowing(child, rest, changes);
		current = child;
		return true;
	};

	const matching = (): number =>
		engine.rules.findIndex((r) => r.prerequisites.every(matches));

	return {
		step() {
			if (finished) return null;
			const tried = current;
			const rule = matching();
			const changes: Change[] = [];
			const found = engine.rules[rule];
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

function staticAt(n: Working): number {
	return staticEvaluationAtPly(n.fen, n.ply);
}

function sameEvaluation(a: Evaluation, b: Evaluation | null): boolean {
	return b !== null && a.lower === b.lower && a.upper === b.upper;
}

/** Once a piece has moved, the plan's later steps find it where it went. */
function moved(from: Square, to: Square): (step: PlanStep) => PlanStep {
	const at = (square: Square) => (square === from ? to : square);
	return (step) =>
		step.kind === "move"
			? { ...step, from: at(step.from) }
			: {
					...step,
					arguments: step.arguments.map((a) => ({
						...a,
						square: at(a.square),
					})),
				};
}

/**
 * The evaluated child whose evaluation is proven best for the side to move; the first in move order on a
 * tie. With exact evaluations this is minimax's choice.
 */
function bestChild(n: Working): Working | undefined {
	const side = sideToMove(n.fen);
	let best: Working | undefined;
	for (const c of n.children) {
		if (c.evaluation === null) continue;
		if (
			best?.evaluation == null ||
			betterFor(side, proven(c.evaluation, side), proven(best.evaluation, side))
		) {
			best = c;
		}
	}
	return best;
}

/** Evaluated children, the one that could still turn out best for the side to move first; stable on ties. */
function byPromise(n: Working): Working[] {
	const side = sideToMove(n.fen);
	return n.children
		.filter((c) => c.evaluation !== null)
		.sort((a, b) => {
			const x = hoped(a.evaluation as Evaluation, side);
			const y = hoped(b.evaluation as Evaluation, side);
			return betterFor(side, x, y) ? -1 : betterFor(side, y, x) ? 1 : 0;
		});
}

/**
 * Whether the child proven best is proven at least as good as anything else here could still turn out:
 * every other child, evaluated, and every untried plan, at the node's static evaluation plus its threat.
 */
function separated(n: Working): boolean {
	const best = bestChild(n);
	if (best?.evaluation == null) return false;
	const side = sideToMove(n.fen);
	const floor = proven(best.evaluation, side);
	for (const c of n.children) {
		if (c === best) continue;
		if (c.evaluation === null) return false;
		if (betterFor(side, hoped(c.evaluation, side), floor)) return false;
	}
	const s = staticAt(n);
	for (const plan of n.plans) {
		if (plan.tried) continue;
		const hope = plan.side === "w" ? s + plan.threat : s - plan.threat;
		if (betterFor(side, hope, floor)) return false;
	}
	return true;
}

/**
 * A node's evaluation from its children's: the side to move gets the best of them, so each bound is the best
 * of the children's for that side. A child not yet evaluated could be anything once every move has a child,
 * so it counts as unbounded; a move with no child is one the engine chose not to look at, and counts for
 * nothing. Null when no child is evaluated.
 */
function fromChildren(n: Working): Evaluation | null {
	if (!n.children.some((c) => c.evaluation !== null)) return null;
	const pick = sideToMove(n.fen) === "w" ? Math.max : Math.min;
	const counted = n.children.flatMap((c) =>
		c.evaluation !== null
			? [c.evaluation]
			: n.fullyExpanded
				? [unbounded()]
				: [],
	);
	return {
		lower: pick(...counted.map((e) => e.lower)),
		upper: pick(...counted.map((e) => e.upper)),
	};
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
		assertions: [...n.assertions],
		plans: [...n.plans],
		following: n.following,
		knowledgeSources: [...n.knowledgeSources],
	};
}
