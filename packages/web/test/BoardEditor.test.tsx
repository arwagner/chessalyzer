// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { BoardEditor } from "../src/BoardEditor.tsx";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const original = document.elementFromPoint;
afterEach(() => {
	cleanup();
	document.elementFromPoint = original;
});

function editor(fen = START): string[] {
	const changes: string[] = [];
	render(<BoardEditor fen={fen} onChange={(next) => changes.push(next)} />);
	return changes;
}

function square(name: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(`[data-square="${name}"]`);
	if (found === null) throw new Error(`no square ${name}`);
	return found;
}

/** Drags from `source` and lets go over `target`: what the browser reports under the pointer at the drop. */
function drag(source: Element, target: Element): void {
	document.elementFromPoint = () => target;
	fireEvent.pointerDown(source, { button: 0, clientX: 1, clientY: 1 });
	fireEvent.pointerMove(window, { clientX: 2, clientY: 2 });
	fireEvent.pointerUp(window, { clientX: 2, clientY: 2 });
}

describe("BoardEditor", () => {
	test("dragging a piece to another square moves it there", () => {
		const changes = editor();
		drag(square("g1"), square("f3"));
		expect(changes).toEqual([
			"rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 0 1",
		]);
	});

	test("dragging a piece off the board removes it", () => {
		const changes = editor();
		drag(square("d8"), document.body);
		expect(changes).toEqual([
			"rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
		]);
	});

	test("dragging from the tray places a copy, and the tray keeps its piece", () => {
		const changes = editor();
		const queen = screen.getByRole("img", { name: "White queen" });
		drag(queen, square("e4"));
		drag(queen, square("d5"));
		expect(changes).toEqual([
			"rnbqkbnr/pppppppp/8/8/4Q3/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
			"rnbqkbnr/pppppppp/8/3Q4/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
		]);
	});

	test("dropping a tray piece off the board changes nothing", () => {
		const changes = editor();
		drag(screen.getByRole("img", { name: "Black knight" }), document.body);
		expect(changes).toEqual([]);
	});

	test("the tray has one piece of each type and color", () => {
		editor();
		expect(
			screen
				.getAllByRole("img")
				.map((piece) => piece.getAttribute("aria-label")),
		).toEqual([
			"White king",
			"White queen",
			"White rook",
			"White bishop",
			"White knight",
			"White pawn",
			"Black king",
			"Black queen",
			"Black rook",
			"Black bishop",
			"Black knight",
			"Black pawn",
		]);
	});

	test("an empty square is not a drag source", () => {
		const changes = editor();
		drag(square("e4"), square("e5"));
		expect(changes).toEqual([]);
	});

	test("Clear empties the board", () => {
		const changes = editor();
		fireEvent.click(screen.getByRole("button", { name: "Clear" }));
		expect(changes).toEqual(["8/8/8/8/8/8/8/8 w - - 0 1"]);
	});

	test("the side to move can be switched", () => {
		const changes = editor();
		expect(screen.getByRole("radio", { name: "White to move" })).toHaveProperty(
			"checked",
			true,
		);
		fireEvent.click(screen.getByRole("radio", { name: "Black to move" }));
		expect(changes).toEqual([
			"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1",
		]);
	});
});
