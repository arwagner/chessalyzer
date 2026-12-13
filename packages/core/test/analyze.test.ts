import { describe, expect, test } from "vitest";
import {
	type Analysis,
	analysisDepth,
	findNode,
	stateAfter,
	visitedNodeCount,
} from "../src/analysis.ts";
import { analyze, createStepper, MAX_ITERATIONS } from "../src/analyze.ts";
import type { Engine, Rule } from "../src/engine.ts";
import { EVALUATION_BOUND, exact, MATE_EVALUATION } from "../src/evaluate.ts";
import { MINIMAX, PARADISE } from "../src/named.ts";
import { parsed, STALEMATE, START, ticking } from "./fixtures.ts";

// White mates with Ra8#.
const MATE_IN_ONE = parsed("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1");
// Few enough moves that minimax at depth 3 stays small: kings and a white rook.
const ROOK_ENDING = parsed("7k/8/6K1/8/8/8/8/R7 w - - 0 1");

const never = { clock: () => 0 };

function rule(
	prerequisites: Rule["prerequisites"],
	actions: Rule["actions"],
): Rule {
	return { kind: "rule", prerequisites, actions };
}

/** An engine of these rules alone. */
function rules(list: readonly Rule[]): Engine {
	return { rules: list, patterns: [], knowledgeSources: [] };
}

function run(
	engine: Engine | readonly Rule[],
	position = MATE_IN_ONE,
): Analysis {
	const e = Array.isArray(engine) ? rules(engine) : (engine as Engine);
	return analyze(position, e, 1000, never);
}

describe("analyze", () => {
	test("an engine with no rules matches nothing, so its analysis is the root and one iteration", () => {
		const analysis = run([]);
		expect(analysis.iterations).toEqual([{ node: 0, rule: null, changes: [] }]);
		expect(analysis).toMatchObject({
			finished: true,
			chosenMove: null,
			evaluation: null,
			root: { id: 0, fen: MATE_IN_ONE, move: null, depth: null, children: [] },
		});
	});

	test("where several rules match, only the first in the list acts", () => {
		const analysis = run([
			rule([{ kind: "depth-unset" }], [{ kind: "set-depth", depth: 2 }]),
			rule(
				[{ kind: "is-root" }, { kind: "depth-unset" }],
				[{ kind: "set-depth", depth: 9 }],
			),
		]);
		expect(analysis.root.depth).toBe(2);
		expect(analysis.iterations.map((i) => i.rule)).toEqual([0, null]);
	});

	test("a rule's actions run in order, each on the current node as the one before left it", () => {
		const analysis = run([
			rule(
				[{ kind: "no-children" }, { kind: "is-root" }],
				[
					{ kind: "set-depth", depth: 1 },
					{ kind: "expand" },
					{ kind: "go-to-first-unevaluated-child" },
					{ kind: "evaluate-statically" },
				],
			),
		]);
		const [first, last] = analysis.iterations;
		const child = analysis.root.children[0];
		expect(first).toEqual({
			node: 0,
			rule: 0,
			changes: [
				{ kind: "depth", node: 0, depth: 1 },
				{
					kind: "expanded",
					node: 0,
					children: analysis.root.children.map((c) => c.id),
					depth: 0,
					following: null,
				},
				{ kind: "evaluation", node: child?.id, evaluation: child?.evaluation },
			],
		});
		expect(child?.depth).toBe(0);
		// The current node is now the child, which matches nothing.
		expect(last).toEqual({ node: child?.id, rule: null, changes: [] });
	});

	test("minimax finds the mate, choosing its move and taking its evaluation", () => {
		const analysis = run(MINIMAX);
		expect(analysis.finished).toBe(true);
		expect(analysis.chosenMove).toBe("Ra8#");
		expect(analysis.evaluation).toEqual(exact(MATE_EVALUATION - 1));
		expect(analysis.root.depth).toBe(3);
		expect(analysisDepth(analysis.root)).toBe(3);
	});

	test("minimax evaluates a root with no moves, and stops", () => {
		const analysis = run(MINIMAX, STALEMATE);
		expect(analysis.finished).toBe(true);
		expect(analysis.evaluation).toEqual(exact(0));
		expect(analysis.chosenMove).toBeNull();
		expect(analysis.iterations.at(-1)?.rule).toBeNull();
	});

	test("a rule that changes nothing matches again until the budget runs out, leaving the analysis unfinished", () => {
		const analysis = analyze(
			MATE_IN_ONE,
			rules([rule([{ kind: "is-root" }], [{ kind: "go-to-parent" }])]),
			50,
			ticking(),
		);
		expect(analysis.finished).toBe(false);
		// The clock is read once at the start and once before each iteration.
		expect(analysis.iterations).toHaveLength(49);
	});

	test("an engine that never stops is cut off after a bounded number of iterations", () => {
		const analysis = run([
			rule([{ kind: "is-root" }], [{ kind: "go-to-parent" }]),
		]);
		expect(analysis.finished).toBe(false);
		expect(analysis.iterations).toHaveLength(MAX_ITERATIONS);
	});

	test("expanding a node with children, or with the game over, changes nothing", () => {
		const analysis = run(
			[
				rule(
					[{ kind: "is-root" }, { kind: "depth-unset" }],
					[
						{ kind: "expand" },
						{ kind: "expand" },
						{ kind: "set-depth", depth: 0 },
					],
				),
			],
			STALEMATE,
		);
		expect(analysis.iterations[0]?.changes).toEqual([
			{ kind: "depth", node: 0, depth: 0 },
		]);
	});

	test("evaluating from children counts a child not yet evaluated as unbounded once every move has one", () => {
		// Expand the root, evaluate only its first child, and back up.
		const analysis = run([
			rule(
				[{ kind: "is-root" }, { kind: "no-children" }],
				[
					{ kind: "expand" },
					{ kind: "go-to-first-unevaluated-child" },
					{ kind: "evaluate-statically" },
					{ kind: "go-to-parent" },
					{ kind: "evaluate-from-children" },
				],
			),
		]);
		// White to move: the evaluated child proves its lower bound, the others could still be anything.
		const first = analysis.root.children[0]?.evaluation;
		expect(analysis.evaluation).toEqual({
			lower: first?.lower,
			upper: EVALUATION_BOUND,
		});
	});

	test("refuses a budget that is not a positive number", () => {
		expect(() => analyze(MATE_IN_ONE, rules([]), 0, never)).toThrow(RangeError);
	});
});

describe("stateAfter", () => {
	const analysis = run(MINIMAX, ROOK_ENDING);

	test("after every iteration it is the analysis itself", () => {
		const state = stateAfter(analysis, analysis.iterations.length);
		expect(state.root).toEqual(analysis.root);
		expect(state.chosenMove).toBe(analysis.chosenMove);
	});

	test("before any iteration it is the root alone, about to have the rules tried on it", () => {
		expect(stateAfter(analysis, 0)).toEqual({
			root: {
				...analysis.root,
				depth: null,
				evaluation: null,
				children: [],
				assertions: [],
				plans: [],
				following: null,
				knowledgeSources: [],
			},
			chosenMove: null,
			current: 0,
		});
	});

	test("part way through, it has only what the iterations so far did", () => {
		// Set the depth, then expand the root.
		const state = stateAfter(analysis, 2);
		expect(state.root.depth).toBe(3);
		expect(state.root.children.map((c) => c.move)).toEqual(
			analysis.root.children.map((c) => c.move),
		);
		expect(state.root.children.every((c) => c.children.length === 0)).toBe(
			true,
		);
		expect(state.root.children[0]?.depth).toBe(2);
		expect(state.current).toBe(analysis.iterations[2]?.node);
	});
});

describe("counting", () => {
	test("visited nodes are every node not pruned, and the depth is that of the deepest evaluated node", () => {
		const analysis = run(MINIMAX, ROOK_ENDING);
		let count = 0;
		const visit = (id: number) => {
			const n = findNode(analysis.root, id);
			if (n === undefined) return;
			count++;
			for (const c of n.children) visit(c.id);
		};
		visit(0);
		expect(visitedNodeCount(analysis.root)).toBe(count);
		expect(analysisDepth(analysis.root)).toBe(3);
		expect(analysisDepth(run([]).root)).toBeNull();
	});
});

describe("createStepper", () => {
	test("stepping until done gives the analysis analyze gives", () => {
		const stepper = createStepper(ROOK_ENDING, MINIMAX);
		while (stepper.step() !== null) {
			// Each step is one iteration.
		}
		expect(stepper.analysis()).toEqual(run(MINIMAX, ROOK_ENDING));
	});

	test("peek names the rule the next step acts by, and steps one iteration at a time", () => {
		const stepper = createStepper(MATE_IN_ONE, MINIMAX);
		expect(stepper.peek()).toBe(0);
		expect(stepper.step()).toEqual({
			node: 0,
			rule: 0,
			changes: [{ kind: "depth", node: 0, depth: 3 }],
		});
		expect(stepper.count()).toBe(1);
		// Not evaluated and no children: expand.
		expect(stepper.peek()).toBe(3);
		expect(stepper.analysis().finished).toBe(false);
	});

	test("once done it takes no more steps", () => {
		const stepper = createStepper(MATE_IN_ONE, rules([]));
		expect(stepper.peek()).toBeNull();
		expect(stepper.step()).toEqual({ node: 0, rule: null, changes: [] });
		expect(stepper.done()).toBe(true);
		expect(stepper.step()).toBeNull();
		expect(stepper.count()).toBe(1);
	});
});

describe("analyzing with patterns and plans", () => {
	// White to move: the black queen on d5 hangs to the knight on c3 and the rook on d1.
	const HANGING_QUEEN = parsed("4k3/8/8/3q4/8/2N5/8/3RK3 w - - 0 1");
	// White to move: the rook on a1 attacks the black knight on a8, which has no safe square.
	const TRAPPED_KNIGHT = parsed("n3k3/8/8/2P1B3/8/8/8/R3K3 w - - 0 1");

	test("paradise follows the mate in one its threats propose, and chooses it", () => {
		const analysis = run(PARADISE, MATE_IN_ONE);
		expect(analysis.finished).toBe(true);
		expect(analysis.chosenMove).toBe("Ra8#");
		expect(analysis.root.assertions).toContainEqual({
			claim: "threatens-mate",
			subject: { kind: "position" },
			pattern: "mate in one",
		});
	});

	test("paradise stops once nothing left could beat the move it has proven: the second capture of the queen is never tried", () => {
		const analysis = run(PARADISE, HANGING_QUEEN);
		expect(analysis.chosenMove).toBe("Rxd5");
		expect(analysis.root.children.map((c) => c.move)).toEqual(["Rxd5"]);
		expect(analysis.root.plans.map((p) => p.tried)).toEqual([true, false]);
		// Every reply to Rxd5 was looked at, each following what was left of the plan: nothing.
		const after = analysis.root.children[0];
		expect(after?.following?.steps).toEqual([]);
		expect(after?.children.length).toBeGreaterThan(0);
		expect(after?.children.every((c) => c.following?.steps.length === 0)).toBe(
			true,
		);
	});

	test("a goal is elaborated by running its knowledge source with the match's pieces and squares", () => {
		// Threats of the trapped piece alone, whose plan is a goal: en prise would otherwise capture it first.
		const trappedOnly: Engine = {
			...PARADISE,
			knowledgeSources: PARADISE.knowledgeSources.map((s) =>
				s.name === "threats" ? { ...s, patterns: ["trapped piece"] } : s,
			),
		};
		const analysis = run(trappedOnly, TRAPPED_KNIGHT);
		expect(analysis.chosenMove).toBe("Rxa8+");
		expect(stateAfter(analysis, analysis.iterations.length).root).toEqual(
			analysis.root,
		);
		const changes = analysis.iterations.flatMap((i) => i.changes);
		expect(changes).toContainEqual(
			expect.objectContaining({
				kind: "knowledge-source",
				knowledgeSource: "safe capture of",
				arguments: [{ parameter: "X", square: "a8" }],
				proposed: [],
			}),
		);
	});

	test("paradise with no plan looks one move ahead", () => {
		const analysis = run(PARADISE, START);
		expect(analysis.finished).toBe(true);
		expect(analysis.chosenMove).not.toBeNull();
		expect(analysis.root.plans).toEqual([]);
	});

	test("replaying every iteration rebuilds the analysis, assertions, plans and all", () => {
		for (const position of [HANGING_QUEEN, TRAPPED_KNIGHT, MATE_IN_ONE]) {
			const analysis = run(PARADISE, position);
			expect(stateAfter(analysis, analysis.iterations.length).root).toEqual(
				analysis.root,
			);
		}
	});

	test("backing up to the root re-evaluates every node on the way from its children, then goes to the root", () => {
		const analysis = run(
			rules([
				rule(
					[{ kind: "is-root" }, { kind: "no-children" }],
					[
						{ kind: "set-depth", depth: 2 },
						{ kind: "expand" },
						{ kind: "go-to-first-unevaluated-child" },
						{ kind: "expand" },
						{ kind: "go-to-first-unevaluated-child" },
						{ kind: "evaluate-statically" },
						{ kind: "back-up-to-root" },
					],
				),
			]),
		);
		const child = analysis.root.children[0];
		const grandchild = child?.children[0];
		// Black to move at the child: an evaluated reply is an upper bound on it, the rest unbounded below.
		expect(child?.evaluation).toEqual({
			lower: -EVALUATION_BOUND,
			upper: grandchild?.evaluation?.upper,
		});
		expect(analysis.root.evaluation).toEqual({
			lower: -EVALUATION_BOUND,
			upper: EVALUATION_BOUND,
		});
		expect(analysis.iterations.at(-1)?.node).toBe(0);
	});

	test("the most promising child is the one whose evaluation could still turn out best for the side to move", () => {
		const analysis = run(
			rules([
				rule(
					[{ kind: "is-root" }, { kind: "no-children" }],
					[
						{ kind: "expand" },
						{ kind: "go-to-first-unevaluated-child" },
						{ kind: "evaluate-statically" },
						{ kind: "go-to-parent" },
						{ kind: "go-to-first-unevaluated-child" },
						{ kind: "evaluate-with-threats" },
						{ kind: "go-to-root" },
						{ kind: "go-to-most-promising-child" },
						{ kind: "set-depth", depth: 7 },
					],
				),
			]),
		);
		// Both are exact and equal: the first wins the tie.
		expect(analysis.root.children[0]?.depth).toBe(7);
	});
});
