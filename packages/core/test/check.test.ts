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
