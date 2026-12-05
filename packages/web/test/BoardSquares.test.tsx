// @vitest-environment jsdom
import { boardMoves, parsePosition } from "@chessalyzer/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { BoardSquares } from "../src/Board.tsx";

const original = document.elementFromPoint;
afterEach(() => {
	cleanup();
	document.elementFromPoint = original;
});

/** Picks up the piece on `from` and lets go over `to`. */
function drag(from: string, to: Element): void {
	document.elementFromPoint = () => to;
	fireEvent.pointerDown(square(from), { button: 0 });
	fireEvent.pointerUp(window);
}

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const PROMOTING = "8/P6k/8/8/8/8/8/K7 w - - 0 1";

function movesOf(fen: string) {
	const parsed = parsePosition(fen);
	if (!parsed.ok) throw new Error(parsed.error);
	return boardMoves(parsed.position);
}

function playable(fen: string): string[] {
	const played: string[] = [];
	render(
		<BoardSquares
			fen={fen}
			play={{ moves: movesOf(fen), onMove: (san) => played.push(san) }}
		/>,
	);
	return played;
}

function square(name: string): HTMLElement {
	return screen.getByRole("button", { name: new RegExp(`^${name}\\b`) });
}

describe("BoardSquares", () => {
	test("is not clickable unless given moves to play", () => {
		render(<BoardSquares fen={START} />);
		expect(screen.queryAllByRole("button")).toEqual([]);
	});

	test("clicking a piece shows where it can go, and clicking there plays the move", () => {
		const played = playable(START);

		fireEvent.click(square("g1"));
		expect(square("g1").getAttribute("aria-pressed")).toBe("true");
		expect(square("f3").dataset.target).toBe("true");
		expect(square("h3").dataset.target).toBe("true");
		expect(square("e2").dataset.target).toBeUndefined();
		fireEvent.click(square("f3"));

		expect(played).toEqual(["Nf3"]);
		expect(square("g1").getAttribute("aria-pressed")).toBe("false");
	});

	test("clicking a square with no move from it, or the selected piece again, selects nothing", () => {
		const played = playable(START);

		fireEvent.click(square("e7"));
		expect(square("e7").getAttribute("aria-pressed")).toBe("false");
		fireEvent.click(square("e2"));
		fireEvent.click(square("e2"));
		expect(square("e2").getAttribute("aria-pressed")).toBe("false");
		fireEvent.click(square("e4"));
		expect(played).toEqual([]);
	});

	test("clicking another of the side's pieces moves the selection to it", () => {
		const played = playable(START);

		fireEvent.click(square("e2"));
		fireEvent.click(square("d2"));
		fireEvent.click(square("d4"));
		expect(played).toEqual(["d4"]);
	});

	test("a promotion asks which piece", () => {
		const played = playable(PROMOTING);

		fireEvent.click(square("a7"));
		fireEvent.click(square("a8"));
		expect(played).toEqual([]);
		fireEvent.click(screen.getByRole("button", { name: "Knight" }));
		expect(played).toEqual(["a8=N"]);
		expect(screen.queryByRole("button", { name: "Queen" })).toBeNull();
	});

	test("the promotion choice can be backed out of", () => {
		const played = playable(PROMOTING);

		fireEvent.click(square("a7"));
		fireEvent.click(square("a8"));
		fireEvent.click(screen.getByRole("button", { name: "Cancel promotion" }));
		expect(screen.queryByRole("button", { name: "Queen" })).toBeNull();
		expect(played).toEqual([]);
	});

	test("dragging a piece to a square it can go to plays the move", () => {
		const played = playable("3k4/r6R/8/8/8/8/3K4/8 w - - 0 1");
		drag("h7", square("a7"));
		expect(played).toEqual(["Rxa7"]);
	});

	test("dropping a piece where it cannot go, or off the board, plays nothing", () => {
		const played = playable(START);
		drag("g1", square("g3"));
		drag("g1", document.body);
		drag("e7", square("e5"));
		expect(played).toEqual([]);
	});

	test("dragging a pawn to promote asks which piece", () => {
		const played = playable(PROMOTING);
		drag("a7", square("a8"));
		fireEvent.click(screen.getByRole("button", { name: "Rook" }));
		expect(played).toEqual(["a8=R"]);
	});
});
