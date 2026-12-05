import { type Position, readMove } from "./position.ts";

/**
 * Which iterations a check looks at: every one (passing if any one has what it requires), or one named by
 * its depth or relatively.
 */
export type CheckIterations =
	| "every"
	| "deepest-finished"
	| "last"
	| { readonly depth: number };

export type Check =
	| {
			readonly kind: "variation";
			/** From the root, in SAN. */
			readonly moves: readonly string[];
			readonly iterations: CheckIterations;
	  }
	| {
			readonly kind: "chosen-move";
			readonly move: string;
			readonly iterations: CheckIterations;
	  };

// Bounds on editor input, well past any analysis an engine could make within its budget.
export const MAX_CHECK_DEPTH = 99;
export const MAX_VARIATION_LENGTH = 40;

export type CheckResult =
	| { readonly ok: true; readonly check: Check }
	| { readonly ok: false; readonly error: string };

/**
 * Reads a check written for `position`, from parsed JSON. Its moves must be legal in turn from the position,
 * and come back as normalized SAN, so the same check is always written the same way.
 */
export function parseCheck(position: Position, value: unknown): CheckResult {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return fail("a check must be an object");
	}
	const { kind, moves, move, iterations } = value as Record<string, unknown>;
	const chosen = parseIterations(iterations);
	if (!chosen.ok) return chosen;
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
		return {
			ok: true,
			check: { kind, moves: read.moves, iterations: chosen.iterations },
		};
	}
	if (kind === "chosen-move") {
		if (typeof move !== "string") return fail("move must be a move in SAN");
		const read = readMove(position, move);
		if (!read.ok) return fail(read.error);
		return {
			ok: true,
			check: { kind, move: read.san, iterations: chosen.iterations },
		};
	}
	return fail('kind must be "variation" or "chosen-move"');
}

/** A string that is the same for two checks exactly when they require the same thing, to refuse duplicates. */
export function checkKey(check: Check): string {
	const iterations =
		typeof check.iterations === "string"
			? check.iterations
			: { depth: check.iterations.depth };
	return JSON.stringify(
		check.kind === "variation"
			? { kind: check.kind, moves: check.moves, iterations }
			: { kind: check.kind, move: check.move, iterations },
	);
}

function parseIterations(
	value: unknown,
): { ok: true; iterations: CheckIterations } | { ok: false; error: string } {
	if (value === "every" || value === "deepest-finished" || value === "last") {
		return { ok: true, iterations: value };
	}
	if (typeof value === "object" && value !== null && !Array.isArray(value)) {
		const { depth } = value as Record<string, unknown>;
		return typeof depth === "number" &&
			Number.isInteger(depth) &&
			depth >= 0 &&
			depth <= MAX_CHECK_DEPTH
			? { ok: true, iterations: { depth } }
			: fail(`depth must be a whole number from 0 to ${MAX_CHECK_DEPTH}`);
	}
	return fail(
		'iterations must be "every", "deepest-finished", "last" or { depth }',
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
