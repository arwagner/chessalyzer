import { describe, expect, test } from "vitest";
import type { Node } from "../src/analysis.ts";
import { checkKey, checkPasses, parseCheck } from "../src/check.ts";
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
		]);
		expect(keys.size).toBe(4);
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
});
