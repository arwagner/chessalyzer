import type { Node } from "./analysis.ts";
import { type Position, readMove } from "./position.ts";

export type Check =
	| {
			readonly kind: "variation";
			/** From the root, in SAN. */
			readonly moves: readonly string[];
	  }
	| {
			readonly kind: "chosen-move";
			readonly move: string;
	  };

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
	const { kind, moves, move } = value as Record<string, unknown>;
	if (kind === "variation") {
		if (!Array.isArray(moves) || !moves.every((m) => typeof m === "string")) {
			return fail("moves must be a list of moves in SAN");
		}
		if (moves.length === 0) return fail("a variation needs at least one move");
		if (moves.length > MAX_VARIATION_LENGTH) {
			return fail(`a variation can have at most ${MAX_VARIATION_LENGTH} moves`);
		}
		const read = readLine(position, moves);
		if (!read.ok) return read;
		return { ok: true, check: { kind, moves: read.moves } };
	}
	if (kind === "chosen-move") {
		if (typeof move !== "string") return fail("move must be a move in SAN");
		const read = readMove(position, move);
		if (!read.ok) return fail(read.error);
		return { ok: true, check: { kind, move: read.san } };
	}
	return fail('kind must be "variation" or "chosen-move"');
}

/** A string that is the same for two checks exactly when they require the same thing, to refuse duplicates. */
export function checkKey(check: Check): string {
	return JSON.stringify(
		check.kind === "variation"
			? { kind: check.kind, moves: check.moves }
			: { kind: check.kind, move: check.move },
	);
}

function readLine(
	position: Position,
	moves: readonly string[],
): { ok: true; moves: string[] } | { ok: false; error: string } {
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
 * none of their nodes pruned (it may go on past them), or the chosen move. An analysis the budget ran out on
 * fails every check, so a caller with a finished flag checks that first.
 */
export function checkPasses(
	check: Check,
	analysis: { readonly root: Node; readonly chosenMove: string | null },
): boolean {
	if (check.kind === "chosen-move") return analysis.chosenMove === check.move;
	let at = analysis.root;
	for (const move of check.moves) {
		const next = at.children.find((c) => c.move === move);
		if (next === undefined || next.pruned) return false;
		at = next;
	}
	return true;
}
