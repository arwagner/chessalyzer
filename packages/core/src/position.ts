// The only module in core that touches chess.js, so the rest of core depends on this small
// interface and the board library can be swapped (or replaced by our own move generation) in one place.
import { Chess, validateFen } from "chess.js";

declare const validated: unique symbol;

/**
 * A FEN that `parsePosition` has accepted. Still a plain string, so it is JSON-safe and can go straight
 * into an analysis; the brand only stops unchecked strings reaching functions that assume a valid board.
 */
export type Position = string & { readonly [validated]: true };

export type ParseResult =
	| { readonly ok: true; readonly position: Position }
	| { readonly ok: false; readonly error: string };

export type Side = "w" | "b";

/** `draw` is any draw other than stalemate: fifty-move rule or insufficient material. */
export type Status = "ongoing" | "checkmate" | "stalemate" | "draw";

/** Bad input is an expected outcome here (the server passes the editor's FENs straight in), so it never throws. */
export function parsePosition(fen: string): ParseResult {
	const check = validateFen(fen);
	if (!check.ok) {
		return {
			ok: false,
			error: `invalid FEN: ${check.error ?? "unrecognised"}`,
		};
	}
	// validateFen does not catch everything the constructor rejects (e.g. a missing king).
	try {
		return { ok: true, position: new Chess(fen).fen() as Position };
	} catch (e) {
		return {
			ok: false,
			error: `invalid FEN: ${e instanceof Error ? e.message : String(e)}`,
		};
	}
}

export function sideToMove(position: Position): Side {
	return board(position).turn();
}

/**
 * Legal moves in SAN, sorted by UTF-16 code unit. Sorting ourselves rather than relying on chess.js's
 * generation order keeps analyses reproducible across library versions; a plain sort (not localeCompare)
 * keeps them identical across machines.
 */
export function legalMoves(position: Position): string[] {
	return board(position).moves().sort();
}

/** A legal move with the squares it goes between, for a board the editor moves pieces on. */
export type BoardMove = {
	readonly san: string;
	/** Square names such as `e2`. */
	readonly from: string;
	readonly to: string;
	/** The piece a pawn becomes, lowercase; null unless promoting. */
	readonly promotion: "q" | "r" | "b" | "n" | null;
};

/** Sorted by SAN, as `legalMoves` is. */
export function boardMoves(position: Position): BoardMove[] {
	return board(position)
		.moves({ verbose: true })
		.map((m) => ({
			san: m.san,
			from: m.from,
			to: m.to,
			promotion: (m.promotion ?? null) as BoardMove["promotion"],
		}))
		.sort((a, b) => (a.san < b.san ? -1 : a.san > b.san ? 1 : 0));
}

export type ReadMoveResult =
	| { readonly ok: true; readonly san: string; readonly position: Position }
	| { readonly ok: false; readonly error: string };

/**
 * Reads a move the editor wrote, leniently as to check and mate marks, and gives it back as the SAN this
 * code writes, so "Ra8" and "Ra8#" are the same move. Editor input, so a bad move is a value, not a throw.
 */
export function readMove(position: Position, move: string): ReadMoveResult {
	const chess = board(position);
	try {
		const played = chess.move(move);
		return { ok: true, san: played.san, position: chess.fen() as Position };
	} catch {
		return { ok: false, error: `${move} is not a legal move here` };
	}
}

/** `san` must be one of `legalMoves(position)`; anything else is a caller bug, so it throws. */
export function play(position: Position, san: string): Position {
	const chess = board(position);
	try {
		chess.move(san);
	} catch {
		throw new Error(`illegal move ${san} in ${position}`);
	}
	return chess.fen() as Position;
}

export function status(position: Position): Status {
	const chess = board(position);
	if (chess.isCheckmate()) return "checkmate";
	if (chess.isStalemate()) return "stalemate";
	// A lone FEN has no history, so threefold repetition cannot arise here.
	if (chess.isDraw()) return "draw";
	return "ongoing";
}

function board(position: Position): Chess {
	return new Chess(position);
}
