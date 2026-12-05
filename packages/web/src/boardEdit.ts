import {
	boardSquares,
	emptySquares,
	type Square,
	type Squares,
} from "./board.ts";

/** One change an editor makes to a board by hand, as opposed to playing a move. */
export type BoardEdit =
	| { readonly kind: "place"; readonly square: string; readonly piece: string }
	| { readonly kind: "move"; readonly from: string; readonly to: string }
	| { readonly kind: "remove"; readonly square: string }
	| { readonly kind: "clear" }
	| { readonly kind: "side"; readonly side: "w" | "b" };

/** Castling rights, each with the squares its king and rook must still stand on. */
const CASTLING = [
	["K", "e1", "K", "h1", "R"],
	["Q", "e1", "K", "a1", "R"],
	["k", "e8", "k", "h8", "r"],
	["q", "e8", "k", "a8", "r"],
] as const;

/**
 * The FEN after an edit. Pieces may go anywhere, so the result need not be a legal position: whoever saves
 * it checks that. What the edit makes meaningless goes: a castling right whose king or rook is no longer home,
 * and any en passant square. The clocks stay.
 */
export function editFen(fen: string, edit: BoardEdit): string {
	if (edit.kind === "move" && edit.from === edit.to) return fen;
	const fields = fen.trim().split(/\s+/);
	const squares = (boardSquares(fen) ?? emptySquares()).map((rank) => [
		...rank,
	]);
	const set = (name: string, piece: Square) => {
		const [row, col] = coordinates(name);
		const rank = squares[row];
		if (rank !== undefined) rank[col] = piece;
	};
	const at = (name: string): Square => {
		const [row, col] = coordinates(name);
		return squares[row]?.[col] ?? null;
	};
	let side = fields[1] === "b" ? "b" : "w";
	switch (edit.kind) {
		case "place":
			set(edit.square, edit.piece);
			break;
		case "move":
			set(edit.to, at(edit.from));
			set(edit.from, null);
			break;
		case "remove":
			set(edit.square, null);
			break;
		case "clear":
			for (const rank of squares) rank.fill(null);
			break;
		case "side":
			side = edit.side;
			break;
	}
	const rights = fields[2] ?? "-";
	const castling = CASTLING.filter(
		([right, kingSquare, king, rookSquare, rook]) =>
			rights.includes(right) &&
			at(kingSquare) === king &&
			at(rookSquare) === rook,
	)
		.map(([right]) => right)
		.join("");
	return [
		placement(squares),
		side,
		castling === "" ? "-" : castling,
		"-",
		fields[4] ?? "0",
		fields[5] ?? "1",
	].join(" ");
}

/** White unless the FEN says Black. */
export function sideOf(fen: string): "w" | "b" {
	return fen.trim().split(/\s+/)[1] === "b" ? "b" : "w";
}

/** Row and column as `boardSquares` lays them out, from a name such as `e4`. */
function coordinates(name: string): [number, number] {
	return [8 - Number(name[1]), "abcdefgh".indexOf(name[0] ?? "")];
}

function placement(squares: Squares): string {
	return squares
		.map((rank) => {
			let written = "";
			let empty = 0;
			for (const piece of rank) {
				if (piece === null) {
					empty++;
					continue;
				}
				if (empty > 0) written += String(empty);
				empty = 0;
				written += piece;
			}
			return empty > 0 ? written + String(empty) : written;
		})
		.join("/");
}
