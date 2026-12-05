import { describe, expect, test } from "vitest";
import {
	type Analysis,
	analysisDepth,
	findNode,
	stateAfter,
	visitedNodeCount,
} from "../src/analysis.ts";
import { analyze, createStepper, MAX_ITERATIONS } from "../src/analyze.ts";
import { type Engine, MINIMAX, type Rule } from "../src/engine.ts";
import { MATE_EVALUATION } from "../src/evaluate.ts";
import { parsed, STALEMATE, ticking } from "./fixtures.ts";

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

function run(engine: Engine, position = MATE_IN_ONE): Analysis {
	return analyze(position, engine, 1000, never);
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
				{ kind: "expanded", node: 0, depth: 0 },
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
		expect(analysis.evaluation).toBe(MATE_EVALUATION - 1);
		expect(analysis.root.depth).toBe(3);
		expect(analysisDepth(analysis.root)).toBe(3);
	});

	test("minimax evaluates a root with no moves, and stops", () => {
		const analysis = run(MINIMAX, STALEMATE);
		expect(analysis.finished).toBe(true);
		expect(analysis.evaluation).toBe(0);
		expect(analysis.chosenMove).toBeNull();
		expect(analysis.iterations.at(-1)?.rule).toBeNull();
	});

	test("a rule that changes nothing matches again until the budget runs out, leaving the analysis unfinished", () => {
		const analysis = analyze(
			MATE_IN_ONE,
			[rule([{ kind: "is-root" }], [{ kind: "go-to-parent" }])],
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

	test("refuses a budget that is not a positive number", () => {
		expect(() => analyze(MATE_IN_ONE, [], 0, never)).toThrow(RangeError);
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
			root: { ...analysis.root, depth: null, evaluation: null, children: [] },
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
		const stepper = createStepper(MATE_IN_ONE, []);
		expect(stepper.peek()).toBeNull();
		expect(stepper.step()).toEqual({ node: 0, rule: null, changes: [] });
		expect(stepper.done()).toBe(true);
		expect(stepper.step()).toBeNull();
		expect(stepper.count()).toBe(1);
	});
});
