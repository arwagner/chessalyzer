import { describe, expect, test } from "vitest";
import { editFen, sideOf } from "../src/boardEdit.ts";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const AFTER_E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";

describe("editFen", () => {
	test("places a piece, replacing whatever was on the square", () => {
		expect(editFen(START, { kind: "place", square: "e4", piece: "Q" })).toBe(
			"rnbqkbnr/pppppppp/8/8/4Q3/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
		);
		expect(editFen(START, { kind: "place", square: "a8", piece: "N" })).toBe(
			"Nnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQk - 0 1",
		);
	});

	test("moves a piece, taking whatever was on the square it lands on", () => {
		expect(editFen(START, { kind: "move", from: "g1", to: "f3" })).toBe(
			"rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 0 1",
		);
		expect(editFen(START, { kind: "move", from: "d1", to: "d7" })).toBe(
			"rnbqkbnr/pppQpppp/8/8/8/8/PPPPPPPP/RNB1KBNR w KQkq - 0 1",
		);
	});

	test("moving a piece onto its own square changes nothing", () => {
		expect(editFen(AFTER_E4, { kind: "move", from: "e4", to: "e4" })).toBe(
			AFTER_E4,
		);
	});

	test("removes a piece", () => {
		expect(editFen(START, { kind: "remove", square: "d8" })).toBe(
			"rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
		);
	});

	test("clears the board, and with it every castling right", () => {
		expect(editFen(START, { kind: "clear" })).toBe("8/8/8/8/8/8/8/8 w - - 0 1");
	});

	test("switches the side to move", () => {
		expect(editFen(START, { kind: "side", side: "b" })).toBe(
			"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1",
		);
	});

	test("drops each castling right whose king or rook has left its home square", () => {
		expect(editFen(START, { kind: "remove", square: "h1" })).toBe(
			"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBN1 w Qkq - 0 1",
		);
		expect(editFen(START, { kind: "move", from: "e8", to: "e6" })).toBe(
			"rnbq1bnr/pppppppp/4k3/8/8/8/PPPPPPPP/RNBQKBNR w KQ - 0 1",
		);
	});

	test("clears en passant, and keeps the clocks", () => {
		const later = AFTER_E4.replace("0 1", "3 12");
		expect(editFen(later, { kind: "remove", square: "a2" })).toBe(
			"rnbqkbnr/pppppppp/8/8/4P3/8/1PPP1PPP/RNBQKBNR b KQkq - 3 12",
		);
	});

	test("fills in what a partial FEN leaves out, and starts from an empty board if it cannot read the pieces", () => {
		expect(
			editFen("8/8/8/8/8/8/8/8", { kind: "place", square: "e1", piece: "K" }),
		).toBe("8/8/8/8/8/8/8/4K3 w - - 0 1");
		expect(editFen("rnbq", { kind: "place", square: "a1", piece: "k" })).toBe(
			"8/8/8/8/8/8/8/k7 w - - 0 1",
		);
	});
});

describe("sideOf", () => {
	test("reads the side to move, White if the FEN does not say", () => {
		expect(sideOf(AFTER_E4)).toBe("b");
		expect(sideOf(START)).toBe("w");
		expect(sideOf("8/8/8/8/8/8/8/8")).toBe("w");
	});
});
