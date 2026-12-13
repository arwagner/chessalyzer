import { describe, expect, test } from "vitest";
import type { Node } from "../src/analysis.ts";
import { checkKey, checkPasses, parseCheck } from "../src/check.ts";
import {
	EVALUATION_BOUND,
	type Evaluation,
	exact,
	MATE_EVALUATION,
} from "../src/evaluate.ts";
import { parsed, START } from "./fixtures.ts";

const BACK_RANK = parsed("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1");

describe("parseCheck", () => {
	test("reads a variation check, writing its moves as normalized SAN", () => {
		expect(
			parseCheck(START, {
				kind: "variation",
				moves: ["e4", "e5", "Nf3"],
			}),
		).toEqual({
			ok: true,
			check: {
				kind: "variation",
				moves: ["e4", "e5", "Nf3"],
			},
		});
		expect(
			parseCheck(BACK_RANK, {
				kind: "variation",
				moves: ["Ra8"],
			}),
		).toEqual({
			ok: true,
			check: { kind: "variation", moves: ["Ra8#"] },
		});
	});

	test("reads a chosen-move check", () => {
		expect(
			parseCheck(BACK_RANK, {
				kind: "chosen-move",
				move: "Ra8",
			}),
		).toEqual({
			ok: true,
			check: {
				kind: "chosen-move",
				move: "Ra8#",
			},
		});
	});

	test("reads an evaluation check, whose moves may be none to name the root", () => {
		expect(
			parseCheck(BACK_RANK, {
				kind: "evaluation",
				moves: ["Ra8"],
				bound: "at-least",
				centipawns: 400,
			}),
		).toEqual({
			ok: true,
			check: {
				kind: "evaluation",
				moves: ["Ra8#"],
				bound: "at-least",
				centipawns: 400,
			},
		});
		expect(
			parseCheck(START, {
				kind: "evaluation",
				moves: [],
				bound: "at-most",
				centipawns: -50,
			}),
		).toEqual({
			ok: true,
			check: {
				kind: "evaluation",
				moves: [],
				bound: "at-most",
				centipawns: -50,
			},
		});
	});

	test("reads a mate check", () => {
		expect(
			parseCheck(START, { kind: "mate", moves: ["e4"], side: "b" }),
		).toEqual({
			ok: true,
			check: { kind: "mate", moves: ["e4"], side: "b" },
		});
		expect(parseCheck(START, { kind: "mate", moves: [], side: "w" })).toEqual({
			ok: true,
			check: { kind: "mate", moves: [], side: "w" },
		});
	});

	test("checks each move from where the ones before it lead", () => {
		expect(
			parseCheck(START, {
				kind: "variation",
				moves: ["e4", "e4"],
			}),
		).toEqual({ ok: false, error: "move 2: e4 is not a legal move here" });
	});

	test.each<[string, unknown, RegExp]>([
		["not an object", "nope", /object/],
		["an unknown kind", { kind: "eval" }, /kind/],
		["no moves", { kind: "variation", moves: [] }, /at least one/],
		["moves that are not strings", { kind: "variation", moves: [1] }, /moves/],
		["a missing move", { kind: "chosen-move" }, /move must/],
		["an illegal chosen move", { kind: "chosen-move", move: "e5" }, /e5/],
		[
			"an unknown bound",
			{ kind: "evaluation", moves: [], bound: "over", centipawns: 1 },
			/bound/,
		],
		[
			"centipawns that are not a whole number",
			{ kind: "evaluation", moves: [], bound: "at-least", centipawns: 1.5 },
			/centipawns/,
		],
		[
			"centipawns as far out as a mate evaluation",
			{ kind: "evaluation", moves: [], bound: "at-least", centipawns: 50_000 },
			/centipawns/,
		],
		[
			"an evaluation check's illegal move",
			{ kind: "evaluation", moves: ["e5"], bound: "at-least", centipawns: 1 },
			/e5/,
		],
		["an unknown side", { kind: "mate", moves: [], side: "white" }, /side/],
		["a mate check without moves", { kind: "mate", side: "w" }, /moves/],
		[
			"too long a variation",
			{
				kind: "variation",
				moves: Array.from(
					{ length: 41 },
					(_, i) => (i % 4 < 2 ? ["Nf3", "Nf6"] : ["Ng1", "Ng8"])[i % 2],
				),
			},
			/40/,
		],
	])("refuses %s", (_, value, error) => {
		const result = parseCheck(START, value);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error).toMatch(error);
	});
});

test("ignores the iterations checks used to name", () => {
	expect(
		parseCheck(START, { kind: "chosen-move", move: "e4", iterations: "last" }),
	).toEqual({ ok: true, check: { kind: "chosen-move", move: "e4" } });
});

describe("checkKey", () => {
	test("is the same for the same check however its fields were ordered", () => {
		expect(checkKey({ moves: ["e4"], kind: "variation" })).toBe(
			checkKey({ kind: "variation", moves: ["e4"] }),
		);
	});

	test("differs when anything differs", () => {
		const keys = new Set([
			checkKey({ kind: "variation", moves: ["e4"] }),
			checkKey({ kind: "variation", moves: ["e4", "e5"] }),
			checkKey({ kind: "variation", moves: ["d4"] }),
			checkKey({ kind: "chosen-move", move: "e4" }),
			checkKey({
				kind: "evaluation",
				moves: ["e4"],
				bound: "at-least",
				centipawns: 0,
			}),
			checkKey({
				kind: "evaluation",
				moves: ["e4"],
				bound: "at-most",
				centipawns: 0,
			}),
			checkKey({
				kind: "evaluation",
				moves: ["e4"],
				bound: "at-least",
				centipawns: 1,
			}),
			checkKey({
				kind: "evaluation",
				moves: [],
				bound: "at-least",
				centipawns: 0,
			}),
			checkKey({ kind: "mate", moves: ["e4"], side: "w" }),
			checkKey({ kind: "mate", moves: ["e4"], side: "b" }),
			checkKey({ kind: "mate", moves: [], side: "w" }),
		]);
		expect(keys.size).toBe(11);
	});
});

describe("checkPasses", () => {
	const fen = START;
	const leaf = (id: number, move: string, pruned = false): Node => ({
		id,
		fen,
		move,
		depth: null,
		evaluation: null,
		pruned,
		children: [],
		assertions: [],
		plans: [],
		following: null,
		knowledgeSources: [],
	});
	const root: Node = {
		...leaf(0, "", false),
		move: null,
		children: [
			{ ...leaf(1, "e4"), children: [leaf(2, "e5"), leaf(3, "c5", true)] },
			leaf(4, "d4"),
		],
	};
	const analysis = { root, chosenMove: "e4" };

	test("a variation passes when its moves are in the tree from the root, and may stop short of a leaf", () => {
		expect(
			checkPasses({ kind: "variation", moves: ["e4", "e5"] }, analysis),
		).toBe(true);
		expect(checkPasses({ kind: "variation", moves: ["e4"] }, analysis)).toBe(
			true,
		);
	});

	test("a variation fails when a move is missing or its node was pruned", () => {
		expect(
			checkPasses({ kind: "variation", moves: ["d4", "d5"] }, analysis),
		).toBe(false);
		expect(
			checkPasses({ kind: "variation", moves: ["e4", "c5"] }, analysis),
		).toBe(false);
		expect(checkPasses({ kind: "variation", moves: ["Nf3"] }, analysis)).toBe(
			false,
		);
	});

	test("a chosen move passes when it is the analysis's chosen move", () => {
		expect(checkPasses({ kind: "chosen-move", move: "e4" }, analysis)).toBe(
			true,
		);
		expect(checkPasses({ kind: "chosen-move", move: "d4" }, analysis)).toBe(
			false,
		);
		expect(
			checkPasses(
				{ kind: "chosen-move", move: "e4" },
				{ root, chosenMove: null },
			),
		).toBe(false);
	});

	describe("about evaluations", () => {
		const evaluated = (
			id: number,
			move: string | null,
			evaluation: number | Evaluation | null,
			children: Node[] = [],
		): Node => ({
			...leaf(id, move ?? ""),
			move,
			evaluation:
				typeof evaluation === "number" ? exact(evaluation) : evaluation,
			children,
		});
		const tree = {
			root: evaluated(0, null, 300, [
				evaluated(1, "e4", 300, [
					evaluated(2, "e5", MATE_EVALUATION - 3),
					evaluated(3, "c5", -MATE_EVALUATION + 5),
					evaluated(4, "d5", null),
					evaluated(6, "Nf6", { lower: -100, upper: 200 }),
					evaluated(7, "d6", {
						lower: MATE_EVALUATION - 9,
						upper: EVALUATION_BOUND,
					}),
					evaluated(8, "g6", { lower: -EVALUATION_BOUND, upper: 0 }),
				]),
				{ ...evaluated(5, "d4", null), pruned: true },
			]),
			chosenMove: null,
		};
		const atLeast = (moves: string[], centipawns: number) =>
			checkPasses(
				{ kind: "evaluation", moves, bound: "at-least", centipawns },
				tree,
			);
		const atMost = (moves: string[], centipawns: number) =>
			checkPasses(
				{ kind: "evaluation", moves, bound: "at-most", centipawns },
				tree,
			);
		const mate = (moves: string[], side: "w" | "b") =>
			checkPasses({ kind: "mate", moves, side }, tree);

		test("a bound includes its own value, and no moves name the root", () => {
			expect(atLeast([], 300)).toBe(true);
			expect(atLeast([], 301)).toBe(false);
			expect(atMost(["e4"], 300)).toBe(true);
			expect(atMost(["e4"], 299)).toBe(false);
		});

		test("at least reads the lower bound and at most the upper: only what the engine has shown counts", () => {
			expect(atLeast(["e4", "Nf6"], -100)).toBe(true);
			expect(atLeast(["e4", "Nf6"], 0)).toBe(false);
			expect(atMost(["e4", "Nf6"], 200)).toBe(true);
			expect(atMost(["e4", "Nf6"], 100)).toBe(false);
		});

		test("a mate for White reads the lower bound, a mate for Black the upper", () => {
			expect(mate(["e4", "d6"], "w")).toBe(true);
			expect(mate(["e4", "g6"], "b")).toBe(false);
			expect(mate(["e4", "g6"], "w")).toBe(false);
		});

		test("a mate evaluation is beyond every bound", () => {
			expect(atLeast(["e4", "e5"], 49_999)).toBe(true);
			expect(atMost(["e4", "e5"], 49_999)).toBe(false);
			expect(atMost(["e4", "c5"], -49_999)).toBe(true);
			expect(atLeast(["e4", "c5"], -49_999)).toBe(false);
		});

		test("a mate check passes on a mate evaluation for its side, whatever the ply", () => {
			expect(mate(["e4", "e5"], "w")).toBe(true);
			expect(mate(["e4", "e5"], "b")).toBe(false);
			expect(mate(["e4", "c5"], "b")).toBe(true);
			expect(mate(["e4"], "w")).toBe(false);
		});

		test("fails where the node is missing, pruned or not evaluated", () => {
			for (const moves of [["Nf3"], ["d4"], ["e4", "d5"]]) {
				expect(atLeast(moves, -49_999)).toBe(false);
				expect(atMost(moves, 49_999)).toBe(false);
				expect(mate(moves, "w")).toBe(false);
				expect(mate(moves, "b")).toBe(false);
			}
		});
	});
});
