import {
	type Engine,
	type Position,
	parseEngine,
	parsePosition,
} from "@chessalyzer/core";

// The analysis grows with how many iterations the engine runs in its budget, a few thousand nodes a second,
// so a longer budget would make a response too big to send or render.
export const MAX_BUDGET_MS = 5000;

export type AnalyzeRequest = {
	readonly position: Position;
	/** The name of the engine to analyze with; null on the old route, which has none. */
	readonly engine: string | null;
	/** The analysis budget, in milliseconds. */
	readonly budgetMs: number;
};

export type RequestResult =
	| { readonly ok: true; readonly request: AnalyzeRequest }
	| { readonly ok: false; readonly error: string };

/**
 * Checks a request body's text. Editor input, so every failure is a value, never a throw. The old route's
 * callers name an algorithm rather than an engine, so with `legacy` the engine may be left out.
 */
export function parseAnalyzeRequest(
	text: string,
	{ legacy = false }: { readonly legacy?: boolean } = {},
): RequestResult {
	const body = jsonObject(text);
	if (!body.ok) return body;
	const { fen, engine, budgetMs } = body.value;

	if (typeof fen !== "string") return fail("fen must be a string");
	const parsed = parsePosition(fen);
	if (!parsed.ok) return fail(parsed.error);

	if (typeof engine !== "string" && !(legacy && engine === undefined)) {
		return fail("engine must be the name of an engine");
	}
	if (typeof budgetMs !== "number" || !Number.isInteger(budgetMs)) {
		return fail("budgetMs must be an integer");
	}
	if (budgetMs < 1 || budgetMs > MAX_BUDGET_MS) {
		return fail(`budgetMs must be from 1 to ${MAX_BUDGET_MS}, got ${budgetMs}`);
	}

	return {
		ok: true,
		request: {
			position: parsed.position,
			engine: typeof engine === "string" ? engine : null,
			budgetMs,
		},
	};
}

export const MAX_SUITE_NAME_LENGTH = 80;
export const MAX_ENGINE_NAME_LENGTH = 80;

export type BodyResult<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly error: string };

/** A suite's name, new or renamed to, trimmed so " Tactics" and "Tactics" cannot become two suites. */
export function parseSuiteBody(text: string): BodyResult<string> {
	const body = jsonObject(text);
	if (!body.ok) return body;
	return parseName(body.value.name, MAX_SUITE_NAME_LENGTH);
}

/** A new engine's name, trimmed as a suite's is. */
export function parseEngineBody(text: string): BodyResult<string> {
	const body = jsonObject(text);
	if (!body.ok) return body;
	return parseName(body.value.name, MAX_ENGINE_NAME_LENGTH);
}

export type EngineEdit = {
	readonly name?: string;
	readonly engine?: Engine;
};

const ENGINE_PARTS = ["rules", "patterns", "knowledgeSources"] as const;

/**
 * What to change about an engine: its name, and any of its rules, patterns and knowledge sources; at least
 * one. The parts given replace the ones `current` has, and the engine they make together must read, so a
 * rule cannot be left naming a knowledge source that is gone.
 */
export function parseEngineEdit(
	text: string,
	current: Engine,
): BodyResult<EngineEdit> {
	const body = jsonObject(text);
	if (!body.ok) return body;
	const { name } = body.value;
	const parts = ENGINE_PARTS.filter((p) => body.value[p] !== undefined);
	if (name === undefined && parts.length === 0) {
		return failBody("give a name, rules, patterns or knowledge sources");
	}
	let edit: EngineEdit = {};
	if (name !== undefined) {
		const read = parseName(name, MAX_ENGINE_NAME_LENGTH);
		if (!read.ok) return read;
		edit = { name: read.value };
	}
	if (parts.length > 0) {
		const merged: Record<string, unknown> = {
			rules: current.rules,
			patterns: current.patterns,
			knowledgeSources: current.knowledgeSources,
		};
		for (const p of parts) merged[p] = body.value[p];
		const read = parseEngine(merged);
		if (!read.ok) return failBody(read.error);
		edit = { ...edit, engine: read.engine };
	}
	return { ok: true, value: edit };
}

function parseName(name: unknown, max: number): BodyResult<string> {
	if (typeof name !== "string") return failBody("name must be a string");
	const trimmed = name.trim();
	if (trimmed.length === 0) return failBody("name must not be blank");
	if (trimmed.length > max) {
		return failBody(
			`name must be at most ${max} characters, got ${trimmed.length}`,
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

function fail(error: string): RequestResult {
	return { ok: false, error };
}
