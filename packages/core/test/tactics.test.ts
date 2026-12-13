import { describe, expect, test } from "vitest";
import { tactics } from "../src/tactics.ts";
import { parsed } from "./fixtures.ts";

// The black pawn on e5 attacks the white queen on d4, and nothing defends either.
const HANGING_QUEEN = parsed("4k3/8/8/4p3/3Q4/8/8/4K3 w - - 0 1");
// The same, with the pawn on e5 defended by the pawn on d6.
const DEFENDED_PAWN = parsed("4k3/8/3p4/4p3/3Q4/8/8/4K3 w - - 0 1");
// The rook on e1 pins the knight on e5 to the king on e8.
const PIN = parsed("4k3/8/8/4n3/8/8/8/4R2K w - - 0 1");

describe("tactics", () => {
	test("a piece is en prise when the other side wins material capturing it", () => {
		expect(tactics(HANGING_QUEEN).enPrise("d4")).toBe(true);
		expect(tactics(HANGING_QUEEN).enPrise("e5")).toBe(true);
		expect(tactics(DEFENDED_PAWN).enPrise("e5")).toBe(false);
	});

	test("an exchange counts the captures back, and the first capture is forced", () => {
		expect(tactics(HANGING_QUEEN).exchange("e5", "w")).toBe(100);
		expect(tactics(HANGING_QUEEN).exchange("d4", "b")).toBe(900);
		expect(tactics(DEFENDED_PAWN).exchange("e5", "w")).toBe(-800);
		// Nothing to capture with, or nothing to capture.
		expect(tactics(DEFENDED_PAWN).exchange("e5", "b")).toBe(0);
		expect(tactics(PIN).exchange("a1", "w")).toBe(0);
	});

	test("a square is safe for a piece when the other side would not win material capturing it there", () => {
		const t = tactics(DEFENDED_PAWN);
		expect(t.safeFor("d4", "e5")).toBe(false);
		expect(t.safeFor("d4", "c5")).toBe(false);
		expect(t.safeFor("d4", "a4")).toBe(true);
		// Its own piece's square is never safe to move to, but standing still is judged where it stands.
		expect(t.safeFor("e1", "e1")).toBe(true);
	});

	test("attacks and defends count only pieces that reach the square", () => {
		const t = tactics(DEFENDED_PAWN);
		expect(t.attacks("d6", "e5")).toBe(true);
		expect(t.attacks("d4", "e5")).toBe(true);
		expect(t.attacks("d4", "h8")).toBe(false);
		expect(t.attacks("d4", "d4")).toBe(false);
	});

	test("a move is the piece's legal move there, as if its side were to move", () => {
		const t = tactics(PIN);
		expect(t.moveTo("e1", "e5")).toBe("Rxe5+");
		expect(t.moveTo("e1", "e8")).toBeNull();
		// Black's pinned knight may not move, though White is to move here.
		expect(t.moveTo("e5", "c4")).toBeNull();
		expect(t.moveTo("e8", "d8")).toBe("Kd8");
	});

	test("a pin needs a line piece, the pinned piece next on the line, and something worth more behind it", () => {
		const t = tactics(PIN);
		expect(t.pins("e1", "e5", "e8")).toBe(true);
		expect(t.pins("e1", "e8", "e5")).toBe(false);
		expect(t.pins("h1", "e5", "e8")).toBe(false);
	});
});
