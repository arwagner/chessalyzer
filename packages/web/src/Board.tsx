import type { BoardMove } from "@chessalyzer/core";
import { useState } from "react";
import { boardSquares, emptySquares, glyph, squareName } from "./board.ts";
import { ChessPiece } from "./ChessPiece.tsx";

/** A partial FEN can still preview its piece placement while the editor types. */
export function Board({ fen }: { readonly fen: string }) {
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
				<BoardSquares fen={fen} />
				<div className="files coordinates" aria-hidden="true">
					{Array.from("abcdefgh", (file) => (
						<span key={file}>{file}</span>
					))}
				</div>
			</div>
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
 * Given `play`, the editor moves pieces by clicking a piece, then one of the squares it can go to.
 */
export function BoardSquares({
	fen,
	play,
}: {
	readonly fen: string;
	readonly play?: BoardPlay;
}) {
	const squares = boardSquares(fen) ?? emptySquares();
	const [selected, setSelected] = useState<string | null>(null);
	// The promotions a click landed on, waiting for the editor to pick a piece.
	const [promoting, setPromoting] = useState<readonly BoardMove[] | null>(null);
	const moves = play?.moves ?? [];
	const targets = new Set(
		moves.filter((m) => m.from === selected).map((m) => m.to),
	);

	function choose(move: BoardMove): void {
		setSelected(null);
		setPromoting(null);
		play?.onMove(move.san);
	}

	function click(name: string): void {
		if (selected !== null && targets.has(name)) {
			const landing = moves.filter((m) => m.from === selected && m.to === name);
			const [only] = landing;
			if (landing.length === 1 && only !== undefined) choose(only);
			else setPromoting(landing);
			return;
		}
		const movable = moves.some((m) => m.from === name);
		setSelected(movable && name !== selected ? name : null);
	}

	return (
		<div className="squares">
			{squares.flatMap((rank, row) =>
				rank.map((piece, col) => {
					const name = squareName(row, col);
					const className =
						(row + col) % 2 === 0 ? "square light" : "square dark";
					const contents = (
						<>
							{piece && <ChessPiece piece={piece} />}
							<span className="sr-only">
								{piece ? `${name} ${glyph(piece)}` : name}
							</span>
						</>
					);
					return play === undefined ? (
						<div className={className} key={name} title={name}>
							{piece && contents}
						</div>
					) : (
						<button
							type="button"
							className={className}
							key={name}
							aria-pressed={name === selected}
							data-target={targets.has(name) ? "true" : undefined}
							onClick={() => click(name)}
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
		</div>
	);
}
