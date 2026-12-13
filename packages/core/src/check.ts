import type { Node } from "./analysis.ts";
import { MAX_BOUND, mateFor } from "./evaluate.ts";
import { type Position, readMove, type Side } from "./position.ts";

export type Check =
	| {
			readonly kind: "variation";
			/** From the root, in SAN. */
			readonly moves: readonly string[];
	  }
	| {
			readonly kind: "chosen-move";
			readonly move: string;
	  }
	| {
			readonly kind: "evaluation";
			/** From the root, in SAN, to the node whose evaluation is bounded; none for the root itself. */
			readonly moves: readonly string[];
			readonly bound: Bound;
			/** From White's point of view, inclusive. */
			readonly centipawns: number;
	  }
	| {
			readonly kind: "mate";
			/** From the root, in SAN, to the node that must have a mate evaluation; none for the root itself. */
			readonly moves: readonly string[];
			/** The side that mates. */
			readonly side: Side;
	  };

export type Bound = "at-least" | "at-most";

// A bound on editor input, well past any variation an engine could look at within its budget.
export const MAX_VARIATION_LENGTH = 40;

export type CheckResult =
	| { readonly ok: true; readonly check: Check }
	| { readonly ok: false; readonly error: string };

/**
 * Reads a check written for `position`, from parsed JSON. Its moves must be legal in turn from the position,
 * and come back as normalized SAN, so the same check is always written the same way. Anything else in the
 * object is ignored, such as the iterations checks used to name.
 */
export function parseCheck(position: Position, value: unknown): CheckResult {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return fail("a check must be an object");
	}
	const { kind, moves, move, bound, centipawns, side } = value as Record<
		string,
		unknown
	>;
	if (kind === "variation") {
		const read = readLine(position, moves);
		if (!read.ok) return read;
		if (read.moves.length === 0)
			return fail("a variation needs at least one move");
		return { ok: true, check: { kind, moves: read.moves } };
	}
	if (kind === "chosen-move") {
		if (typeof move !== "string") return fail("move must be a move in SAN");
		const read = readMove(position, move);
		if (!read.ok) return fail(read.error);
		return { ok: true, check: { kind, move: read.san } };
	}
	if (kind === "evaluation") {
		if (bound !== "at-least" && bound !== "at-most") {
			return fail('bound must be "at-least" or "at-most"');
		}
		if (
			typeof centipawns !== "number" ||
			!Number.isInteger(centipawns) ||
			Math.abs(centipawns) > MAX_BOUND
		) {
			return fail(
				`centipawns must be a whole number from -${MAX_BOUND} to ${MAX_BOUND}`,
			);
		}
		const read = readLine(position, moves);
		if (!read.ok) return read;
		return { ok: true, check: { kind, moves: read.moves, bound, centipawns } };
	}
	if (kind === "mate") {
		if (side !== "w" && side !== "b") return fail('side must be "w" or "b"');
		const read = readLine(position, moves);
		if (!read.ok) return read;
		return { ok: true, check: { kind, moves: read.moves, side } };
	}
	return fail(
		'kind must be "variation", "chosen-move", "evaluation" or "mate"',
	);
}

/** A string that is the same for two checks exactly when they require the same thing, to refuse duplicates. */
export function checkKey(check: Check): string {
	// Fields written in a fixed order, whatever order the check's object has them in.
	switch (check.kind) {
		case "variation":
			return JSON.stringify({ kind: check.kind, moves: check.moves });
		case "chosen-move":
			return JSON.stringify({ kind: check.kind, move: check.move });
		case "evaluation":
			return JSON.stringify({
				kind: check.kind,
				moves: check.moves,
				bound: check.bound,
				centipawns: check.centipawns,
			});
		case "mate":
			return JSON.stringify({
				kind: check.kind,
				moves: check.moves,
				side: check.side,
			});
	}
}

function readLine(
	position: Position,
	moves: unknown,
): { ok: true; moves: string[] } | { ok: false; error: string } {
	if (!Array.isArray(moves) || !moves.every((m) => typeof m === "string")) {
		return fail("moves must be a list of moves in SAN");
	}
	if (moves.length > MAX_VARIATION_LENGTH) {
		return fail(`a variation can have at most ${MAX_VARIATION_LENGTH} moves`);
	}
	const sans: string[] = [];
	let at = position;
	for (const [i, move] of moves.entries()) {
		const read = readMove(at, move);
		if (!read.ok) return fail(`move ${i + 1}: ${read.error}`);
		sans.push(read.san);
		at = read.position;
	}
	return { ok: true, moves: sans };
}

function fail(error: string): { ok: false; error: string } {
	return { ok: false, error };
}

/**
 * Whether an analysis, as far as it has got, has what the check requires: a variation's moves from the root,
 * none of their nodes pruned (it may go on past them); the chosen move; or, at the node a variation reaches,
 * an evaluation within the bound or a mate evaluation for the side. Only what the engine has shown counts: at
 * least reads the lower bound, at most the upper, and a mate for White the lower, for Black the upper. An analysis the budget ran out on fails every check, so a
 * caller with a finished flag checks that first.
 */
export function checkPasses(
	check: Check,
	analysis: { readonly root: Node; readonly chosenMove: string | null },
): boolean {
	if (check.kind === "chosen-move") return analysis.chosenMove === check.move;
	const node = nodeAt(analysis.root, check.moves);
	if (node === null) return false;
	if (check.kind === "variation") return true;
	const { evaluation } = node;
	if (evaluation === null) return false;
	if (check.kind === "mate") {
		return check.side === "w"
			? mateFor(evaluation.lower) === "w"
			: mateFor(evaluation.upper) === "b";
	}
	// Bounds stop short of mate evaluations, so a mate is beyond every bound without a case of its own.
	return check.bound === "at-least"
		? evaluation.lower >= check.centipawns
		: evaluation.upper <= check.centipawns;
}

/** The node the moves reach from the root, or null when one is missing or was pruned. */
function nodeAt(root: Node, moves: readonly string[]): Node | null {
	let at = root;
	for (const move of moves) {
		const next = at.children.find((c) => c.move === move);
		if (next === undefined || next.pruned) return null;
		at = next;
	}
	return at;
}
