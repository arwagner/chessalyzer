import { describe, expect, test } from "vitest";
import {
	type Analysis,
	type AnalyzeOptions,
	deepestFinished,
	type Node,
} from "../src/analysis.ts";
import { analyze, IMPLEMENTED_ALGORITHMS } from "../src/analyze.ts";
import { MATE_EVALUATION } from "../src/evaluate.ts";
import { parsed, START, ticking } from "./fixtures.ts";

function* walk(node: Node): Generator<Node> {
	yield node;
	for (const child of node.children) yield* walk(child);
}

function minimax(budgetMs: number): AnalyzeOptions {
	return { algorithm: "minimax", budgetMs, seed: 0 };
}

/** The tree the engine's answer comes from. */
const deepest = (analysis: Analysis): Node => deepestFinished(analysis).root;

/** The root alone, as depth 0 leaves it. */
const START_NODE: Node = {
	id: 0,
	fen: START,
	move: null,
	depth: 0,
	entry: null,
	exit: null,
	evaluation: 0,
	pruned: false,
	children: [],
};

// Back-rank mates: Ra8# for White, Ra1# for Black.
const WHITE_MATES_IN_ONE = parsed("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1");
const BLACK_MATES_IN_ONE = parsed("r5k1/8/8/8/8/8/5PPP/6K1 b - - 0 1");

// With the ticking clock, these budgets let minimax finish iterations to depth 1 and to depth 3 from the
// mate-in-one positions: about 20 nodes at depth 1, a few thousand at depth 3.
const SHALLOW = 100;
const DEEP = 3000;

describe("analyze with minimax", () => {
	for (const [budgetMs, depth] of [
		[SHALLOW, 1],
		[DEEP, 3],
	] as const) {
		test(`finds White's mate in 1 at analysis depth ${depth}`, () => {
			const analysis = analyze(
				WHITE_MATES_IN_ONE,
				minimax(budgetMs),
				ticking(),
			);
			expect(deepest(analysis).depth).toBe(depth);
			expect(analysis.chosenMove).toBe("Ra8#");
			expect(analysis.evaluation).toBe(MATE_EVALUATION - 1);
		});

		test(`finds Black's mate in 1 at analysis depth ${depth}`, () => {
			const analysis = analyze(
				BLACK_MATES_IN_ONE,
				minimax(budgetMs),
				ticking(),
			);
			expect(deepest(analysis).depth).toBe(depth);
			expect(analysis.chosenMove).toBe("Ra1#");
			expect(analysis.evaluation).toBe(-(MATE_EVALUATION - 1));
		});
	}

	test("prefers a mate in 1 over a slower mate", () => {
		// Qg7# mates at once; quiet queen moves lead to slower mates once the engine looks deep enough.
		const analysis = analyze(
			parsed("7k/8/5K2/8/8/8/8/6Q1 w - - 0 1"),
			minimax(DEEP),
			ticking(),
		);
		expect(deepest(analysis).depth).toBeGreaterThanOrEqual(3);
		expect(analysis.chosenMove).toBe("Qg7#");
		expect(analysis.evaluation).toBe(MATE_EVALUATION - 1);
		const slowerMate = deepest(analysis).children.find(
			(c) => c.evaluation === MATE_EVALUATION - 3,
		);
		expect(slowerMate).toBeDefined();
	});

	test("Black minimises: it takes the free queen", () => {
		const analysis = analyze(
			parsed("4k3/8/8/3q4/8/8/3Q4/4K3 b - - 0 1"),
			minimax(SHALLOW),
			ticking(),
		);
		expect(deepest(analysis).depth).toBe(1);
		expect(analysis.chosenMove).toBe("Qxd2+");
		expect(analysis.evaluation).toBe(-900);
	});

	test("at analysis depth 1 the start position's root has 20 children", () => {
		const root = deepest(analyze(START, minimax(30), ticking()));
		expect(root.depth).toBe(1);
		expect(root.children).toHaveLength(20);
		expect(root.move).toBeNull();
		expect(root.fen).toBe(START);
		for (const child of root.children) {
			expect(child.depth).toBe(0);
			expect(child.children).toEqual([]);
			expect(child.evaluation).toBe(0);
		}
	});

	test("children are in move order and the root takes the chosen child's evaluation", () => {
		const analysis = analyze(START, minimax(500), ticking());
		const moves = deepest(analysis).children.map((c) => c.move ?? "");
		expect(moves).toEqual([...moves].sort());
		expect(analysis.evaluation).toBe(deepest(analysis).evaluation);
	});

	test("ids are unique within each iteration and assigned in visit order", () => {
		const { iterations } = analyze(START, minimax(500), ticking());
		for (const { root } of iterations) {
			const ids = [...walk(root)].map((n) => n.id);
			expect(ids).toEqual(ids.map((_, i) => i));
		}
		// 20 replies to each of White's 20 first moves, plus the root.
		const depth2 = iterations.find((i) => i.finished && i.root.depth === 2);
		expect([...walk(depth2?.root ?? START_NODE)]).toHaveLength(1 + 20 + 400);
	});

	test("no node is pruned and none has a window", () => {
		const { iterations } = analyze(
			WHITE_MATES_IN_ONE,
			minimax(DEEP),
			ticking(),
		);
		for (const { root } of iterations) {
			for (const node of walk(root)) {
				expect(node.pruned).toBe(false);
				expect(node.entry).toBeNull();
				expect(node.exit).toBeNull();
			}
		}
	});

	test("every node of a finished iteration is evaluated", () => {
		const { iterations } = analyze(
			WHITE_MATES_IN_ONE,
			minimax(DEEP),
			ticking(),
		);
		for (const { root } of iterations.filter((i) => i.finished)) {
			for (const node of walk(root)) expect(node.evaluation).not.toBeNull();
		}
	});

	test("a game-over root is a leaf at analysis depth 0 and has no chosen move", () => {
		const mated = parsed("R5k1/5ppp/8/8/8/8/8/6K1 b - - 1 1");
		const analysis = analyze(mated, minimax(DEEP), ticking());
		expect(analysis.chosenMove).toBeNull();
		expect(analysis.evaluation).toBe(MATE_EVALUATION);
		expect(deepest(analysis).depth).toBe(0);
		expect(deepest(analysis).children).toEqual([]);
	});

	test("analyzing again on the same clock readings gives a deep-equal analysis", () => {
		expect(analyze(WHITE_MATES_IN_ONE, minimax(DEEP), ticking())).toEqual(
			analyze(WHITE_MATES_IN_ONE, minimax(DEEP), ticking()),
		);
	});

	test("the analysis survives a JSON round trip", () => {
		const analysis = analyze(BLACK_MATES_IN_ONE, minimax(DEEP), ticking());
		expect(JSON.parse(JSON.stringify(analysis))).toStrictEqual(analysis);
	});
});

describe("minimax within an analysis budget", () => {
	test("makes one iteration per depth, the last cut off by the budget", () => {
		const { iterations } = analyze(START, minimax(500), ticking());
		expect(iterations.map((i) => [i.root.depth, i.finished])).toEqual([
			[0, true],
			[1, true],
			[2, true],
			[3, false],
		]);
	});

	test("the cut-off iteration keeps the nodes it reached; only the unfinished ones lack an evaluation", () => {
		// Depth 1 uses readings 1 to 21, so depth 2 visits 78 nodes before reading 100: the root, three of
		// White's first moves with all 20 replies each, and the fourth with 13 of its replies.
		const last = analyze(START, minimax(100), ticking()).iterations.at(-1);
		if (last === undefined || last.finished)
			throw new Error("expected a cut-off");
		expect(last).not.toHaveProperty("chosenMove");
		expect(last).not.toHaveProperty("evaluation");
		const { root } = last;
		expect(root.depth).toBe(2);
		expect(root.evaluation).toBeNull();
		const children = root.children;
		expect(children.map((c) => c.children.length)).toEqual([20, 20, 20, 13]);
		expect(children.map((c) => c.evaluation === null)).toEqual([
			false,
			false,
			false,
			true,
		]);
		for (const grandchild of children.flatMap((c) => c.children)) {
			expect(grandchild.evaluation).not.toBeNull();
		}
	});

	test("the analysis answers from the deepest finished iteration, not the cut-off one", () => {
		const analysis = analyze(WHITE_MATES_IN_ONE, minimax(SHALLOW), ticking());
		expect(analysis.iterations.at(-1)?.finished).toBe(false);
		expect(deepestFinished(analysis).root.depth).toBe(1);
		expect(analysis.chosenMove).toBe(deepestFinished(analysis).chosenMove);
		expect(analysis.evaluation).toBe(deepestFinished(analysis).evaluation);
	});

	test("a bigger budget buys a deeper analysis", () => {
		const depths = [30, 500].map(
			(budgetMs) => deepest(analyze(START, minimax(budgetMs), ticking())).depth,
		);
		expect(depths).toEqual([1, 2]);
	});

	test("stops reading the clock once the budget is spent", () => {
		const readings: number[] = [];
		const { clock } = ticking();
		analyze(START, minimax(500), {
			clock: () => {
				const now = clock();
				readings.push(now);
				return now;
			},
		});
		const spent = Math.max(...readings) - Math.min(...readings);
		expect(spent).toBe(500);
	});

	test("a budget too small for depth 1 leaves only the root, evaluated", () => {
		expect(analyze(START, minimax(1), ticking())).toEqual({
			chosenMove: null,
			evaluation: 0,
			iterations: [
				{
					finished: true,
					chosenMove: null,
					evaluation: 0,
					root: START_NODE,
				},
			],
		});
	});

	test("stops deepening once an iteration reaches the end of every variation", () => {
		// White's only move, Kxb2, leaves bare kings: a draw, so depth 1 already sees the whole tree.
		const onlyMoveDraws = parsed("k7/8/8/8/8/8/1r6/K7 w - - 0 1");
		const analysis = analyze(onlyMoveDraws, minimax(1e9), ticking());
		expect(analysis.iterations.map((i) => i.root.depth)).toEqual([0, 1]);
		expect(analysis.chosenMove).toBe("Kxb2");
		expect(analysis.evaluation).toBe(0);
	});

	test("looks as deep as the clock allows, not as fast as the machine runs", () => {
		// A clock that jumps the whole budget on its second reading ends the analysis before depth 1 starts.
		const readings = [0, 1000];
		const analysis = analyze(START, minimax(1000), {
			clock: () => readings.shift() ?? 1000,
		});
		expect(deepest(analysis).depth).toBe(0);
	});
});

describe("analyze", () => {
	test.each([
		["a zero", 0],
		["a negative", -1],
		["a NaN", Number.NaN],
		["an infinite", Number.POSITIVE_INFINITY],
	])("rejects %s budget", (_, budgetMs) => {
		expect(() => analyze(START, minimax(budgetMs), ticking())).toThrow(
			RangeError,
		);
	});

	test("lists exactly the algorithms it can run", () => {
		expect(IMPLEMENTED_ALGORITHMS).toEqual(["random", "minimax"]);
	});

	test("rejects an algorithm that has no implementation yet", () => {
		expect(() =>
			analyze(
				START,
				{ algorithm: "alphabeta", budgetMs: 100, seed: 0 },
				ticking(),
			),
		).toThrow(/alphabeta/);
	});
});
