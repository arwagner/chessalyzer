import type { BoardMove } from "@chessalyzer/core";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { EditorControls, useBoardDrag } from "./BoardEditor.tsx";
import { boardSquares, emptySquares, glyph, squareName } from "./board.ts";
import { ChessPiece } from "./ChessPiece.tsx";

/**
 * A partial FEN can still preview its piece placement while the editor types. Given `onEdit`, the pieces can
 * be dragged around, onto and off the board, each change handed over as a new FEN.
 */
export function Board({
	fen,
	onEdit,
}: {
	readonly fen: string;
	readonly onEdit?: (fen: string) => void;
}) {
	const drag = useBoardDrag(fen, onEdit ?? (() => {}));
	const side = boardSquares(fen) && fen.trim().split(/\s+/)[1];
	return (
		<figure
			id="position"
			className="panel board-panel"
			aria-label="Board"
			data-fen={fen}
		>
			<figcaption className="panel-heading">
				<h2>Position</h2>
				{(side === "w" || side === "b") && (
					<span className="side">
						<i className={side === "w" ? "white-disc" : "black-disc"} />
						{side === "w" ? "White" : "Black"} to move
					</span>
				)}
			</figcaption>
			<div className="board-frame">
				<div className="ranks coordinates" aria-hidden="true">
					{[8, 7, 6, 5, 4, 3, 2, 1].map((rank) => (
						<span key={rank}>{rank}</span>
					))}
				</div>
				<div className="squares-holder" ref={drag.boardRef}>
					<BoardSquares
						fen={fen}
						onPiecePointerDown={onEdit && drag.onPiecePointerDown}
					/>
				</div>
				<div className="files coordinates" aria-hidden="true">
					{Array.from("abcdefgh", (file) => (
						<span key={file}>{file}</span>
					))}
				</div>
			</div>
			{onEdit && (
				<EditorControls
					fen={fen}
					onChange={onEdit}
					onTrayPointerDown={drag.onTrayPointerDown}
				/>
			)}
			{drag.ghost}
			<div className="fen-caption">
				<span>Displayed FEN</span>
				<code>{fen}</code>
			</div>
		</figure>
	);
}

export type BoardPlay = {
	/** The legal moves from the position shown, as core's `boardMoves` gives them. */
	readonly moves: readonly BoardMove[];
	readonly onMove: (san: string) => void;
};

const PROMOTIONS = [
	["q", "Queen"],
	["r", "Rook"],
	["b", "Bishop"],
	["n", "Knight"],
] as const;

/**
 * Just the 64 squares and their pieces, without coordinates or captions: the board, or a thumbnail of it.
 * Given `play`, the editor moves a piece by clicking it, then one of the squares it can go to, or by dragging
 * it there.
 */
export function BoardSquares({
	fen,
	play,
	onPiecePointerDown,
	highlights,
}: {
	readonly fen: string;
	readonly play?: BoardPlay;
	/** Squares to mark, each with a short label, such as the pattern variable that stands for it. */
	readonly highlights?: ReadonlyMap<string, string>;
	/** Makes the pieces draggable, for a board the editor sets up by hand. */
	readonly onPiecePointerDown?: (
		square: string,
		piece: string,
		event: PointerEvent<HTMLElement>,
	) => void;
}) {
	const squares = boardSquares(fen) ?? emptySquares();
	const [selected, setSelected] = useState<string | null>(null);
	// The promotions a click landed on, waiting for the editor to pick a piece.
	const [promoting, setPromoting] = useState<readonly BoardMove[] | null>(null);
	const moves = play?.moves ?? [];
	const targets = new Set(
		moves.filter((m) => m.from === selected).map((m) => m.to),
	);
	const squaresRef = useRef<HTMLDivElement>(null);
	const [dragging, setDragging] = useState<{
		readonly from: string;
		readonly piece: string;
		readonly x: number;
		readonly y: number;
	} | null>(null);
	const dragRef = useRef<typeof dragging>(null);
	// The window listeners outlive renders, so they read the latest move and handler through a ref.
	const land = useRef((_from: string, _to: string) => {});
	land.current = (from, to) => {
		const landing = moves.filter((m) => m.from === from && m.to === to);
		const [only] = landing;
		if (only === undefined) return;
		if (landing.length === 1) choose(only);
		else {
			setSelected(from);
			setPromoting(landing);
		}
	};
	const isDragging = dragging !== null;

	useEffect(() => {
		if (!isDragging) return;
		function move(event: globalThis.PointerEvent): void {
			const current = dragRef.current;
			if (current === null) return;
			dragRef.current = { ...current, x: event.clientX, y: event.clientY };
			setDragging(dragRef.current);
		}
		function drop(event: globalThis.PointerEvent): void {
			const current = dragRef.current;
			dragRef.current = null;
			setDragging(null);
			// A drop back on its own square is a click, left to the click handler to select the piece.
			const to = squareUnder(squaresRef.current, event);
			if (current !== null && to !== null && to !== current.from) {
				land.current(current.from, to);
			}
		}
		function cancel(): void {
			dragRef.current = null;
			setDragging(null);
		}
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", drop);
		window.addEventListener("pointercancel", cancel);
		return () => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", drop);
			window.removeEventListener("pointercancel", cancel);
		};
	}, [isDragging]);

	function choose(move: BoardMove): void {
		setSelected(null);
		setPromoting(null);
		play?.onMove(move.san);
	}

	function click(name: string): void {
		if (selected !== null && targets.has(name)) {
			land.current(selected, name);
			return;
		}
		const movable = moves.some((m) => m.from === name);
		setSelected(movable && name !== selected ? name : null);
	}

	return (
		<div className="squares" ref={squaresRef}>
			{squares.flatMap((rank, row) =>
				rank.map((piece, col) => {
					const name = squareName(row, col);
					const className =
						(row + col) % 2 === 0 ? "square light" : "square dark";
					const mark = highlights?.get(name);
					const contents = (
						<>
							{piece && <ChessPiece piece={piece} />}
							{mark !== undefined && (
								<span className="square-mark" aria-hidden="true">
									{mark}
								</span>
							)}
							<span className="sr-only">
								{piece ? `${name} ${glyph(piece)}` : name}
								{mark !== undefined && `, marked ${mark}`}
							</span>
						</>
					);
					return play === undefined ? (
						<div
							className={
								piece && onPiecePointerDown
									? `${className} draggable`
									: className
							}
							key={name}
							title={name}
							data-square={name}
							data-highlight={mark === undefined ? undefined : "true"}
							onPointerDown={
								piece && onPiecePointerDown
									? (event) => onPiecePointerDown(name, piece, event)
									: undefined
							}
						>
							{(piece || mark !== undefined) && contents}
						</div>
					) : (
						<button
							type="button"
							className={className}
							key={name}
							data-square={name}
							data-highlight={mark === undefined ? undefined : "true"}
							aria-pressed={name === selected}
							data-target={targets.has(name) ? "true" : undefined}
							data-lifted={dragging?.from === name ? "true" : undefined}
							onClick={() => click(name)}
							onPointerDown={(event) => {
								if (event.button !== 0 || piece === null) return;
								if (!moves.some((m) => m.from === name)) return;
								// Stops the browser selecting text or dragging an image instead.
								event.preventDefault();
								dragRef.current = {
									from: name,
									piece,
									x: event.clientX,
									y: event.clientY,
								};
								setDragging(dragRef.current);
							}}
						>
							{contents}
						</button>
					);
				}),
			)}
			{promoting !== null && (
				<fieldset className="promotion">
					<legend className="sr-only">Promote to</legend>
					{PROMOTIONS.map(([letter, label]) => {
						const move = promoting.find((m) => m.promotion === letter);
						return (
							move && (
								<button key={letter} type="button" onClick={() => choose(move)}>
									{label}
								</button>
							)
						);
					})}
					<button
						type="button"
						className="link-button"
						aria-label="Cancel promotion"
						onClick={() => {
							setPromoting(null);
							setSelected(null);
						}}
					>
						Cancel
					</button>
				</fieldset>
			)}
			{dragging && (
				<div
					className="drag-ghost"
					aria-hidden="true"
					style={{ left: dragging.x, top: dragging.y }}
				>
					<ChessPiece piece={dragging.piece} />
				</div>
			)}
		</div>
	);
}

/** The square under the pointer on this board, or null when it is off it. */
export function squareUnder(
	board: HTMLElement | null,
	event: { readonly clientX: number; readonly clientY: number },
): string | null {
	const under = document.elementFromPoint(event.clientX, event.clientY);
	const square = under?.closest<HTMLElement>("[data-square]");
	return square && board?.contains(square)
		? (square.dataset.square ?? null)
		: null;
}
