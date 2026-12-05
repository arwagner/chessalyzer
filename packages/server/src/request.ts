import {
	type Algorithm,
	IMPLEMENTED_ALGORITHMS,
	type Position,
	parsePosition,
} from "@chessalyzer/core";

// The analysis grows with how many nodes the engine visits in its budget. Minimax on chess.js visits a few
// thousand nodes a second, so a longer budget would make a response too big to send or render.
export const MAX_BUDGET_MS = 5000;

export type AnalyzeRequest = {
	readonly position: Position;
	readonly algorithm: Algorithm;
	/** The analysis budget, in milliseconds. */
	readonly budgetMs: number;
	/** Absent when the client left the server to pick one. */
	readonly seed: number | undefined;
};

export type RequestResult =
	| { readonly ok: true; readonly request: AnalyzeRequest }
	| { readonly ok: false; readonly error: string };

/** Checks a request body's text. Editor input, so every failure is a value, never a throw. */
export function parseAnalyzeRequest(text: string): RequestResult {
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		return fail("request body is not valid JSON");
	}
	if (typeof body !== "object" || body === null || Array.isArray(body)) {
		return fail("request body must be a JSON object");
	}
	const { fen, algorithm, budgetMs, seed } = body as Record<string, unknown>;

	if (typeof fen !== "string") return fail("fen must be a string");
	const parsed = parsePosition(fen);
	if (!parsed.ok) return fail(parsed.error);

	if (!isAlgorithm(algorithm)) {
		return fail(
			`algorithm must be one of ${IMPLEMENTED_ALGORITHMS.join(", ")}`,
		);
	}
	if (typeof budgetMs !== "number" || !Number.isInteger(budgetMs)) {
		return fail("budgetMs must be an integer");
	}
	if (budgetMs < 1 || budgetMs > MAX_BUDGET_MS) {
		return fail(`budgetMs must be from 1 to ${MAX_BUDGET_MS}, got ${budgetMs}`);
	}
	if (seed !== undefined && !Number.isSafeInteger(seed)) {
		return fail("seed must be an integer");
	}

	return {
		ok: true,
		request: {
			position: parsed.position,
			algorithm,
			budgetMs,
			seed: seed as number | undefined,
		},
	};
}

export const MAX_SUITE_NAME_LENGTH = 80;

export type BodyResult<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly error: string };

/** A suite's name, new or renamed to, trimmed so " Tactics" and "Tactics" cannot become two suites. */
export function parseSuiteBody(text: string): BodyResult<string> {
	const body = jsonObject(text);
	if (!body.ok) return body;
	const { name } = body.value;
	if (typeof name !== "string") return failBody("name must be a string");
	const trimmed = name.trim();
	if (trimmed.length === 0) return failBody("name must not be blank");
	if (trimmed.length > MAX_SUITE_NAME_LENGTH) {
		return failBody(
			`name must be at most ${MAX_SUITE_NAME_LENGTH} characters, got ${trimmed.length}`,
		);
	}
	return { ok: true, value: trimmed };
}

export const MAX_DESCRIPTION_LENGTH = 500;

export type ExemplarBody = {
	readonly position: Position;
	readonly description: string | null;
};

/** The description may be left out: an exemplar is added with none. */
export function parseExemplarBody(text: string): BodyResult<ExemplarBody> {
	const body = jsonObject(text);
	if (!body.ok) return body;
	const { fen, description } = body.value;
	if (typeof fen !== "string") return failBody("fen must be a string");
	const parsed = parsePosition(fen);
	if (!parsed.ok) return failBody(parsed.error);
	const described = parseDescription(description ?? null);
	if (!described.ok) return described;
	return {
		ok: true,
		value: { position: parsed.position, description: described.value },
	};
}

export type ExemplarEdit = {
	readonly position?: Position;
	readonly description?: string | null;
};

/** What to change about an exemplar: its position (`fen`), its description, or both; at least one. */
export function parseExemplarEdit(text: string): BodyResult<ExemplarEdit> {
	const body = jsonObject(text);
	if (!body.ok) return body;
	const { fen, description } = body.value;
	if (fen === undefined && !("description" in body.value)) {
		return failBody("give a fen, a description, or both");
	}
	let position: Position | undefined;
	if (fen !== undefined) {
		if (typeof fen !== "string") return failBody("fen must be a string");
		const parsed = parsePosition(fen.trim());
		if (!parsed.ok) return failBody(parsed.error);
		position = parsed.position;
	}
	let described: string | null | undefined;
	if ("description" in body.value) {
		const read = parseDescription(description);
		if (!read.ok) return read;
		described = read.value;
	}
	return {
		ok: true,
		value: {
			...(position === undefined ? {} : { position }),
			...(described === undefined ? {} : { description: described }),
		},
	};
}

/** Trimmed, and blank counts as none, so an emptied field clears the description rather than keeping spaces. */
function parseDescription(value: unknown): BodyResult<string | null> {
	if (value === null) return { ok: true, value: null };
	if (typeof value !== "string") {
		return failBody("description must be a string or null");
	}
	const trimmed = value.trim();
	if (trimmed.length > MAX_DESCRIPTION_LENGTH) {
		return failBody(
			`description must be at most ${MAX_DESCRIPTION_LENGTH} characters, got ${trimmed.length}`,
		);
	}
	return { ok: true, value: trimmed === "" ? null : trimmed };
}

function jsonObject(text: string): BodyResult<Record<string, unknown>> {
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		return failBody("request body is not valid JSON");
	}
	if (typeof body !== "object" || body === null || Array.isArray(body)) {
		return failBody("request body must be a JSON object");
	}
	return { ok: true, value: body as Record<string, unknown> };
}

function failBody(error: string): { ok: false; error: string } {
	return { ok: false, error };
}

function isAlgorithm(value: unknown): value is Algorithm {
	return (IMPLEMENTED_ALGORITHMS as readonly unknown[]).includes(value);
}

function fail(error: string): RequestResult {
	return { ok: false, error };
}
