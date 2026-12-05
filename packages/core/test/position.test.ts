import { describe, expect, test } from "vitest";
import {
	boardMoves,
	legalMoves,
	parsePosition,
	play,
	readMove,
	sideToMove,
	status,
} from "../src/position.ts";

import { parsed, SCHOLARS_MATE, STALEMATE, START } from "./fixtures.ts";

// King against king: a draw that is neither mate nor stalemate.
const BARE_KINGS = "8/8/4k3/8/8/4K3/8/8 w - - 0 1";

describe("parsePosition", () => {
	test("accepts a valid FEN", () => {
		const result = parsePosition(START);
		expect(result).toEqual({ ok: true, position: START });
	});

	test.each([
		["garbage", "not a fen"],
		["empty", ""],
		["too few ranks", "8/8/8/8/8/8/8 w - - 0 1"],
		["no kings", "8/8/8/8/8/8/8/8 w - - 0 1"],
		[
			"bad side to move",
			"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR x KQkq - 0 1",
		],
	])(
		"returns an error result for an invalid FEN (%s) instead of throwing",
		(_, fen) => {
			const result = parsePosition(fen);
			expect(result.ok).toBe(false);
			if (!result.ok) expect(result.error).toMatch(/invalid FEN/);
		},
	);
});

describe("sideToMove", () => {
	test("reads the side to move", () => {
		expect(sideToMove(parsed(START))).toBe("w");
		expect(sideToMove(parsed(SCHOLARS_MATE))).toBe("b");
	});
});

describe("legalMoves", () => {
	test("lists the 20 opening moves sorted by SAN", () => {
		const moves = legalMoves(parsed(START));
		expect(moves).toHaveLength(20);
		expect(moves).toEqual([...moves].sort());
		expect(moves.slice(0, 3)).toEqual(["Na3", "Nc3", "Nf3"]);
	});

	test("comes back in the same order on repeated calls", () => {
		const fen =
			"r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1";
		const first = legalMoves(parsed(fen));
		for (let i = 0; i < 5; i++) {
			expect(legalMoves(parsed(fen))).toEqual(first);
		}
		expect(first).toHaveLength(48);
	});

	test("is empty at checkmate and stalemate", () => {
		expect(legalMoves(parsed(SCHOLARS_MATE))).toEqual([]);
		expect(legalMoves(parsed(STALEMATE))).toEqual([]);
	});
});

describe("play", () => {
	test("returns the position after the move", () => {
		expect(play(parsed(START), "e4")).toBe(
			"rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
		);
	});

	test("leaves the original position unchanged", () => {
		const start = parsed(START);
		play(start, "e4");
		expect(legalMoves(start)).toHaveLength(20);
	});

	test("rejects an illegal move", () => {
		expect(() => play(parsed(START), "e5")).toThrow(/illegal move/);
	});
});

describe("status", () => {
	test.each([
		["ongoing", START],
		["checkmate", SCHOLARS_MATE],
		["stalemate", STALEMATE],
		["draw", BARE_KINGS],
	])("reports %s", (expected, fen) => {
		expect(status(parsed(fen))).toBe(expected);
	});
});

describe("boardMoves", () => {
	test("gives each legal move's squares alongside its SAN", () => {
		const moves = boardMoves(START);
		expect(moves).toHaveLength(20);
		expect(moves).toContainEqual({
			san: "Nf3",
			from: "g1",
			to: "f3",
			promotion: null,
		});
	});

	test("a promotion is one move per piece, on the same squares", () => {
		const promoting = parsed("8/P6k/8/8/8/8/8/K7 w - - 0 1");
		expect(boardMoves(promoting).filter((m) => m.from === "a7")).toEqual([
			{ san: "a8=B", from: "a7", to: "a8", promotion: "b" },
			{ san: "a8=N", from: "a7", to: "a8", promotion: "n" },
			{ san: "a8=Q", from: "a7", to: "a8", promotion: "q" },
			{ san: "a8=R", from: "a7", to: "a8", promotion: "r" },
		]);
	});
});

describe("readMove", () => {
	test("reads a move as SAN normalized, with the position it leads to", () => {
		const backRank = parsed("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1");
		expect(readMove(backRank, "Ra8")).toEqual({
			ok: true,
			san: "Ra8#",
			position: play(backRank, "Ra8#"),
		});
	});

	test("an illegal or unreadable move is an error naming it", () => {
		expect(readMove(START, "e5")).toEqual({
			ok: false,
			error: "e5 is not a legal move here",
		});
		expect(readMove(START, "zz")).toEqual({
			ok: false,
			error: "zz is not a legal move here",
		});
	});
});
