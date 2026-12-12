import { expect, test } from "vitest";
import { checkText } from "../src/checkText.ts";

test("writes a variation as its moves", () => {
	expect(
		checkText({ kind: "variation", moves: ["Ra8+", "Rf8", "Rxf8#"] }),
	).toBe("Ra8+ Rf8 Rxf8#");
});

test("writes a chosen move as what the engine chooses", () => {
	expect(checkText({ kind: "chosen-move", move: "Ra8#" })).toBe("chooses Ra8#");
});

test("writes an evaluation check as its bound after its moves, signed", () => {
	expect(
		checkText({
			kind: "evaluation",
			moves: ["Rxe7", "Qb1+"],
			bound: "at-least",
			centipawns: 400,
		}),
	).toBe("after Rxe7 Qb1+, evaluation at least +400");
	expect(
		checkText({
			kind: "evaluation",
			moves: [],
			bound: "at-most",
			centipawns: -50,
		}),
	).toBe("evaluation at most -50");
	expect(
		checkText({
			kind: "evaluation",
			moves: [],
			bound: "at-most",
			centipawns: 0,
		}),
	).toBe("evaluation at most 0");
});

test("writes a mate check as the side that mates after its moves", () => {
	expect(checkText({ kind: "mate", moves: ["Rxe7", "Rg8"], side: "w" })).toBe(
		"after Rxe7 Rg8, mate for White",
	);
	expect(checkText({ kind: "mate", moves: [], side: "b" })).toBe(
		"mate for Black",
	);
});
