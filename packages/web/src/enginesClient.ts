import type { Engine } from "@chessalyzer/core";
import { asRecord, call, type FetchFn, type Outcome } from "./http.ts";

export type EngineSummary = {
	readonly name: string;
	readonly componentCount: number;
};

export type NamedEngine = Engine & { readonly name: string };

/** What to change: its name, and any parts given, each replacing what the engine had. */
export type EngineChange = {
	readonly name?: string;
	readonly rules?: Engine["rules"];
	readonly patterns?: Engine["patterns"];
	readonly knowledgeSources?: Engine["knowledgeSources"];
};

const ENGINES_PATH = "/api/engines";

export function enginePath(name: string): string {
	return `${ENGINES_PATH}/${encodeURIComponent(name)}`;
}

export async function listEngines(
	fetchFn: FetchFn,
): Promise<Outcome<EngineSummary[]>> {
	const outcome = await call(fetchFn, "GET", ENGINES_PATH);
	if (!outcome.ok) return outcome;
	const engines = asRecord(outcome.value)?.engines;
	return Array.isArray(engines) && engines.every(isSummary)
		? { ok: true, value: engines }
		: { ok: false, message: "server responded without the engine list" };
}

export async function createEngine(
	name: string,
	fetchFn: FetchFn,
): Promise<Outcome<NamedEngine>> {
	return engineOf(await call(fetchFn, "POST", ENGINES_PATH, { name }));
}

export async function getEngine(
	name: string,
	fetchFn: FetchFn,
): Promise<Outcome<NamedEngine>> {
	return engineOf(await call(fetchFn, "GET", enginePath(name)));
}

/** Gives back the engine as the server kept it. */
export async function editEngine(
	name: string,
	change: EngineChange,
	fetchFn: FetchFn,
): Promise<Outcome<NamedEngine>> {
	return engineOf(await call(fetchFn, "PATCH", enginePath(name), change));
}

export async function deleteEngine(
	name: string,
	fetchFn: FetchFn,
): Promise<Outcome<undefined>> {
	const outcome = await call(fetchFn, "DELETE", enginePath(name));
	return outcome.ok ? { ok: true, value: undefined } : outcome;
}

function engineOf(outcome: Outcome<unknown>): Outcome<NamedEngine> {
	if (!outcome.ok) return outcome;
	const engine = asRecord(asRecord(outcome.value)?.engine);
	// Only the shape: the server read the engine before keeping it.
	return typeof engine?.name === "string" &&
		Array.isArray(engine.rules) &&
		Array.isArray(engine.patterns) &&
		Array.isArray(engine.knowledgeSources)
		? {
				ok: true,
				value: {
					name: engine.name,
					rules: engine.rules as Engine["rules"],
					patterns: engine.patterns as Engine["patterns"],
					knowledgeSources:
						engine.knowledgeSources as Engine["knowledgeSources"],
				},
			}
		: { ok: false, message: "server responded without the engine" };
}

function isSummary(value: unknown): value is EngineSummary {
	const record = asRecord(value);
	return (
		typeof record?.name === "string" &&
		typeof record.componentCount === "number"
	);
}
