import {
	type PointerEvent,
	type RefObject,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import { BoardSquares, squareUnder } from "./Board.tsx";
import { type BoardEdit, editFen, sideOf } from "./boardEdit.ts";
import { ChessPiece } from "./ChessPiece.tsx";

const TRAY = [
	["K", "White king"],
	["Q", "White queen"],
	["R", "White rook"],
	["B", "White bishop"],
	["N", "White knight"],
	["P", "White pawn"],
	["k", "Black king"],
	["q", "Black queen"],
	["r", "Black rook"],
	["b", "Black bishop"],
	["n", "Black knight"],
	["p", "Black pawn"],
] as const;

type Drag = {
	readonly piece: string;
	/** The square it was picked up from, or null when it came from the tray. */
	readonly from: string | null;
	readonly x: number;
	readonly y: number;
};

export type BoardDrag = {
	/** Put on the element holding the squares: a drop inside it lands on a square, outside it is off the board. */
	readonly boardRef: RefObject<HTMLDivElement | null>;
	readonly onPiecePointerDown: (
		square: string,
		piece: string,
		event: PointerEvent<HTMLElement>,
	) => void;
	readonly onTrayPointerDown: (
		piece: string,
		event: PointerEvent<HTMLElement>,
	) => void;
	/** The piece following the pointer while dragging; render it anywhere. */
	readonly ghost: React.ReactNode;
};

/**
 * Dragging pieces around a board, onto it from the tray, or off it. Pointer events rather than HTML drag and
 * drop, so it works with a finger as well as a mouse.
 */
export function useBoardDrag(
	fen: string,
	onChange: (fen: string) => void,
): BoardDrag {
	const boardRef = useRef<HTMLDivElement>(null);
	const [drag, setDrag] = useState<Drag | null>(null);
	// The window listeners outlive renders, so they read the latest drag and FEN through refs.
	const dragRef = useRef<Drag | null>(null);
	const fenRef = useRef(fen);
	fenRef.current = fen;
	const onChangeRef = useRef(onChange);
	onChangeRef.current = onChange;
	const dragging = drag !== null;

	useEffect(() => {
		if (!dragging) return;
		function move(event: globalThis.PointerEvent): void {
			const current = dragRef.current;
			if (current === null) return;
			const next = { ...current, x: event.clientX, y: event.clientY };
			dragRef.current = next;
			setDrag(next);
		}
		function drop(event: globalThis.PointerEvent): void {
			const current = dragRef.current;
			dragRef.current = null;
			setDrag(null);
			if (current === null) return;
			const edit = dropEdit(current, squareUnder(boardRef.current, event));
			if (edit !== null) onChangeRef.current(editFen(fenRef.current, edit));
		}
		function cancel(): void {
			dragRef.current = null;
			setDrag(null);
		}
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", drop);
		window.addEventListener("pointercancel", cancel);
		return () => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", drop);
			window.removeEventListener("pointercancel", cancel);
		};
	}, [dragging]);

	function start(
		piece: string,
		from: string | null,
		event: PointerEvent<HTMLElement>,
	): void {
		if (event.button !== 0) return;
		// Stops the browser selecting text or scrolling under the drag.
		event.preventDefault();
		const next = { piece, from, x: event.clientX, y: event.clientY };
		dragRef.current = next;
		setDrag(next);
	}

	return {
		boardRef,
		onPiecePointerDown: (square, piece, event) => start(piece, square, event),
		onTrayPointerDown: (piece, event) => start(piece, null, event),
		ghost: drag && (
			<div
				className="drag-ghost"
				aria-hidden="true"
				style={{ left: drag.x, top: drag.y }}
			>
				<ChessPiece piece={drag.piece} />
			</div>
		),
	};
}

function dropEdit(drag: Drag, square: string | null): BoardEdit | null {
	if (drag.from === null) {
		return square === null
			? null
			: { kind: "place", square, piece: drag.piece };
	}
	return square === null
		? { kind: "remove", square: drag.from }
		: { kind: "move", from: drag.from, to: square };
}

/** The tray of pieces to drag onto the board, Clear, and the side to move. */
export function EditorControls({
	fen,
	onChange,
	onTrayPointerDown,
}: {
	readonly fen: string;
	readonly onChange: (fen: string) => void;
	readonly onTrayPointerDown: BoardDrag["onTrayPointerDown"];
}) {
	const name = useId();
	const side = sideOf(fen);
	const setSide = (next: "w" | "b") =>
		onChange(editFen(fen, { kind: "side", side: next }));
	return (
		<div className="editor-controls">
			<div className="tray">
				{TRAY.map(([piece, label]) => (
					<span
						key={piece}
						role="img"
						aria-label={label}
						title={label}
						className="tray-piece"
						onPointerDown={(event) => onTrayPointerDown(piece, event)}
					>
						<ChessPiece piece={piece} />
					</span>
				))}
			</div>
			<div className="editor-actions">
				<label>
					<input
						type="radio"
						name={name}
						checked={side === "w"}
						onChange={() => setSide("w")}
					/>
					White to move
				</label>
				<label>
					<input
						type="radio"
						name={name}
						checked={side === "b"}
						onChange={() => setSide("b")}
					/>
					Black to move
				</label>
				<button
					className="link-button"
					type="button"
					onClick={() => onChange(editFen(fen, { kind: "clear" }))}
				>
					Clear
				</button>
			</div>
		</div>
	);
}

/** A board set up by hand: pieces dragged around, onto it from the tray and off it. */
export function BoardEditor({
	fen,
	onChange,
	highlights,
}: {
	readonly fen: string;
	readonly onChange: (fen: string) => void;
	/** Squares to mark, as `BoardSquares` takes them. */
	readonly highlights?: ReadonlyMap<string, string>;
}) {
	const drag = useBoardDrag(fen, onChange);
	return (
		<div className="board-editor">
			<div ref={drag.boardRef}>
				<BoardSquares
					fen={fen}
					onPiecePointerDown={drag.onPiecePointerDown}
					highlights={highlights}
				/>
			</div>
			<EditorControls
				fen={fen}
				onChange={onChange}
				onTrayPointerDown={drag.onTrayPointerDown}
			/>
			{drag.ghost}
		</div>
	);
}
