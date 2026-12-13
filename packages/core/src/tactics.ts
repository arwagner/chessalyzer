import { PIECE_VALUES } from "./evaluate.ts";
import {
	attackersOf,
	coordinates,
	moveBetween,
	type Piece,
	type Position,
	pieces,
	relocate,
	type Side,
	type Square,
	squareAt,
	withSideToMove,
} from "./position.ts";

/**
 * What patterns ask of one position: board relations, answered from the rules of chess alone. Built once per
 * position a knowledge source runs on, and caching what it works out, since a pattern asks the same thing of
 * many pieces and squares.
 */
export type Tactics = {
	readonly position: Position;
	readonly pieces: readonly Piece[];
	readonly pieceAt: (square: Square) => Piece | undefined;
	/** Whether the piece attacks the square (or defends it, when its own piece stands there). */
	readonly attacks: (piece: Square, square: Square) => boolean;
	/** The SAN of the piece's legal move to the square, as if its side were to move; null when it has none. */
	readonly moveTo: (piece: Square, square: Square) => string | null;
	/** Whether the piece could stand on the square without the other side winning material by capturing it. */
	readonly safeFor: (piece: Square, square: Square) => boolean;
	/** Whether the other side wins material by capturing the piece. */
	readonly enPrise: (piece: Square) => boolean;
	/**
	 * Whether the piece pins `pinned` to `behind`: it attacks `pinned` along a line, and `behind`, of the same
	 * side as `pinned` and worth more or a king, is next on that line.
	 */
	readonly pins: (piece: Square, pinned: Square, behind: Square) => boolean;
	/**
	 * What the side wins by capturing on the square first, then both sides capturing back while it pays them;
	 * 0 when it has nothing to capture there with.
	 */
	readonly exchange: (square: Square, side: Side) => number;
};

export function tactics(position: Position): Tactics {
	const all = pieces(position);
	const at = new Map(all.map((p) => [p.square, p]));
	const memo = new Map<string, unknown>();
	const cached = <T>(key: string, work: () => T): T => {
		if (memo.has(key)) return memo.get(key) as T;
		const value = work();
		memo.set(key, value);
		return value;
	};

	const moveTo = (piece: Square, square: Square): string | null =>
		cached(`move ${piece} ${square}`, () => {
			const p = at.get(piece);
			if (p === undefined) return null;
			return moveBetween(withSideToMove(position, p.side), piece, square);
		});

	return {
		position,
		pieces: all,
		pieceAt: (square) => at.get(square),
		attacks: (piece, square) =>
			cached(`attacks ${piece} ${square}`, () => {
				const p = at.get(piece);
				return (
					p !== undefined &&
					piece !== square &&
					attackersOf(position, square, p.side).includes(piece)
				);
			}),
		moveTo,
		safeFor: (piece, square) =>
			cached(`safe ${piece} ${square}`, () => {
				const p = at.get(piece);
				if (p === undefined) return false;
				if (at.get(square)?.side === p.side && piece !== square) return false;
				const moved =
					piece === square ? position : relocate(position, piece, square);
				return captureGain(moved, square, other(p.side)) <= 0;
			}),
		enPrise: (piece) =>
			cached(`en prise ${piece}`, () => {
				const p = at.get(piece);
				return (
					p !== undefined && captureGain(position, piece, other(p.side)) > 0
				);
			}),
		pins: (piece, pinned, behind) =>
			cached(`pins ${piece} ${pinned} ${behind}`, () =>
				pinsAlong(at, piece, pinned, behind),
			),
		exchange: (square, side) =>
			cached(`exchange ${square} ${side}`, () =>
				captureGain(position, square, side),
			),
	};
}

export function other(side: Side): Side {
	return side === "w" ? "b" : "w";
}

export function pieceValue(type: Piece["type"]): number {
	return PIECE_VALUES[type];
}

/**
 * Static exchange: the side captures on the square with its least valuable attacker, then the other side
 * may capture back, and so on, each stopping when going on would lose. The first capture is forced, so the
 * result can be negative; it is 0 when there is nothing to capture or nothing to capture with. A king only
 * captures where the other side no longer attacks.
 */
function captureGain(position: Position, square: Square, side: Side): number {
	const all = pieces(position);
	const target = all.find((p) => p.square === square);
	if (target === undefined || target.side === side || target.type === "k") {
		return 0;
	}
	const attacker = leastValuableAttacker(position, all, square, side);
	if (attacker === undefined) return 0;
	const after = relocate(position, attacker.square, square);
	return (
		pieceValue(target.type) -
		Math.max(0, captureGain(after, square, other(side)))
	);
}

function leastValuableAttacker(
	position: Position,
	all: readonly Piece[],
	square: Square,
	side: Side,
): Piece | undefined {
	const attackers = attackersOf(position, square, side)
		.map((s) => all.find((p) => p.square === s))
		.filter((p): p is Piece => p !== undefined)
		.filter(
			(p) =>
				p.type !== "k" ||
				attackersOf(position, square, other(side)).length === 0,
		);
	// The king last: it has no material value, but is the one piece that must never be given up.
	const order = (p: Piece) => (p.type === "k" ? 10_000 : pieceValue(p.type));
	return attackers.sort((a, b) => order(a) - order(b))[0];
}

const ROOK_LINES = [
	[1, 0],
	[-1, 0],
	[0, 1],
	[0, -1],
] as const;
const BISHOP_LINES = [
	[1, 1],
	[1, -1],
	[-1, 1],
	[-1, -1],
] as const;

function pinsAlong(
	at: ReadonlyMap<Square, Piece>,
	piece: Square,
	pinned: Square,
	behind: Square,
): boolean {
	const p = at.get(piece);
	const x = at.get(pinned);
	const b = at.get(behind);
	if (p === undefined || x === undefined || b === undefined) return false;
	if (x.side === p.side || b.side !== x.side) return false;
	if (b.type !== "k" && pieceValue(b.type) <= pieceValue(x.type)) return false;
	const lines =
		p.type === "r"
			? ROOK_LINES
			: p.type === "b"
				? BISHOP_LINES
				: p.type === "q"
					? [...ROOK_LINES, ...BISHOP_LINES]
					: [];
	const start = coordinates(piece);
	for (const [df, dr] of lines) {
		const met: Square[] = [];
		for (let i = 1; met.length < 2; i++) {
			const square = squareAt(start.file + df * i, start.rank + dr * i);
			if (square === null) break;
			if (at.has(square)) met.push(square);
		}
		if (met[0] === pinned && met[1] === behind) return true;
	}
	return false;
}
