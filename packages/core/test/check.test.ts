import { describe, expect, test } from "vitest";
import { checkKey, parseCheck } from "../src/check.ts";
import { parsed, START } from "./fixtures.ts";

const BACK_RANK = parsed("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1");

describe("parseCheck", () => {
	test("reads a variation check, writing its moves as normalized SAN", () => {
		expect(
			parseCheck(START, {
				kind: "variation",
				moves: ["e4", "e5", "Nf3"],
				iterations: "every",
			}),
		).toEqual({
			ok: true,
			check: {
				kind: "variation",
				moves: ["e4", "e5", "Nf3"],
				iterations: "every",
			},
		});
		expect(
			parseCheck(BACK_RANK, {
				kind: "variation",
				moves: ["Ra8"],
				iterations: { depth: 3 },
			}),
		).toEqual({
			ok: true,
			check: { kind: "variation", moves: ["Ra8#"], iterations: { depth: 3 } },
		});
	});

	test("reads a chosen-move check", () => {
		expect(
			parseCheck(BACK_RANK, {
				kind: "chosen-move",
				move: "Ra8",
				iterations: "deepest-finished",
			}),
		).toEqual({
			ok: true,
			check: {
				kind: "chosen-move",
				move: "Ra8#",
				iterations: "deepest-finished",
			},
		});
	});

	test("checks each move from where the ones before it lead", () => {
		expect(
			parseCheck(START, {
				kind: "variation",
				moves: ["e4", "e4"],
				iterations: "last",
			}),
		).toEqual({ ok: false, error: "move 2: e4 is not a legal move here" });
	});

	test.each<[string, unknown, RegExp]>([
		["not an object", "nope", /object/],
		["an unknown kind", { kind: "eval", iterations: "every" }, /kind/],
		[
			"no moves",
			{ kind: "variation", moves: [], iterations: "every" },
			/at least one/,
		],
		[
			"moves that are not strings",
			{ kind: "variation", moves: [1], iterations: "every" },
			/moves/,
		],
		[
			"a missing move",
			{ kind: "chosen-move", iterations: "every" },
			/move must/,
		],
		[
			"an illegal chosen move",
			{ kind: "chosen-move", move: "e5", iterations: "every" },
			/e5/,
		],
		[
			"unknown iterations",
			{ kind: "chosen-move", move: "e4", iterations: "first" },
			/iterations/,
		],
		[
			"a negative depth",
			{ kind: "chosen-move", move: "e4", iterations: { depth: -1 } },
			/depth/,
		],
		[
			"a fractional depth",
			{ kind: "chosen-move", move: "e4", iterations: { depth: 1.5 } },
			/depth/,
		],
		[
			"too deep a depth",
			{ kind: "chosen-move", move: "e4", iterations: { depth: 100 } },
			/depth/,
		],
		[
			"too long a variation",
			{
				kind: "variation",
				moves: Array.from(
					{ length: 41 },
					(_, i) => (i % 4 < 2 ? ["Nf3", "Nf6"] : ["Ng1", "Ng8"])[i % 2],
				),
				iterations: "every",
			},
			/40/,
		],
	])("refuses %s", (_, value, error) => {
		const result = parseCheck(START, value);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error).toMatch(error);
	});
});

describe("checkKey", () => {
	test("is the same for the same check however its fields were ordered", () => {
		expect(
			checkKey({ iterations: { depth: 2 }, moves: ["e4"], kind: "variation" }),
		).toBe(
			checkKey({ kind: "variation", moves: ["e4"], iterations: { depth: 2 } }),
		);
	});

	test("differs when anything differs", () => {
		const keys = new Set([
			checkKey({ kind: "variation", moves: ["e4"], iterations: "every" }),
			checkKey({ kind: "variation", moves: ["e4"], iterations: "last" }),
			checkKey({ kind: "variation", moves: ["e4"], iterations: { depth: 1 } }),
			checkKey({ kind: "chosen-move", move: "e4", iterations: "every" }),
		]);
		expect(keys.size).toBe(4);
	});
});
