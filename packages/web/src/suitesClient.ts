import type { Check } from "@chessalyzer/core";
import { asRecord, errorMessage, type FetchFn, thrownMessage } from "./http.ts";

export type SuiteSummary = {
	readonly name: string;
	readonly exemplarCount: number;
};

/** A check as the server keeps it, with the id that deletes it. */
export type StoredCheck = Check & { readonly id: number };

export type Exemplar = {
	readonly fen: string;
	readonly description: string | null;
	/** In the order they were added. */
	readonly checks: readonly StoredCheck[];
};

export type Suite = {
	readonly name: string;
	/** In the order they were added. */
	readonly exemplars: readonly Exemplar[];
};

/** Never thrown: every failure is a message the UI can show as it is. */
export type SuitesOutcome<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly message: string };

const SUITES_PATH = "/api/suites";

export async function listSuites(
	fetchFn: FetchFn,
): Promise<SuitesOutcome<SuiteSummary[]>> {
	const response = await call(fetchFn, "GET", SUITES_PATH);
	if (!response.ok) return response;
	const suites = asRecord(response.value)?.suites;
	return Array.isArray(suites) && suites.every(isSuiteSummary)
		? { ok: true, value: suites }
		: { ok: false, message: "server responded 200 without a suite list" };
}

export async function createSuite(
	name: string,
	fetchFn: FetchFn,
): Promise<SuitesOutcome<SuiteSummary>> {
	return suiteOf(await call(fetchFn, "POST", SUITES_PATH, { name }));
}

export async function getSuite(
	name: string,
	fetchFn: FetchFn,
): Promise<SuitesOutcome<Suite>> {
	const outcome = await call(fetchFn, "GET", suitePath(name));
	if (!outcome.ok) return outcome;
	const suite = asRecord(asRecord(outcome.value)?.suite);
	const exemplars = suite?.exemplars;
	return typeof suite?.name === "string" &&
		Array.isArray(exemplars) &&
		exemplars.every(isExemplar)
		? { ok: true, value: { name: suite.name, exemplars } }
		: { ok: false, message: "server responded without the suite" };
}

export async function renameSuite(
	name: string,
	to: string,
	fetchFn: FetchFn,
): Promise<SuitesOutcome<SuiteSummary>> {
	return suiteOf(await call(fetchFn, "PATCH", suitePath(name), { name: to }));
}

export async function deleteSuite(
	name: string,
	fetchFn: FetchFn,
): Promise<SuitesOutcome<undefined>> {
	return done(await call(fetchFn, "DELETE", suitePath(name)));
}

export async function addExemplar(
	suite: string,
	exemplar: { readonly fen: string; readonly description?: string },
	fetchFn: FetchFn,
): Promise<SuitesOutcome<SuiteSummary>> {
	return suiteOf(
		await call(fetchFn, "POST", `${suitePath(suite)}/exemplars`, exemplar),
	);
}

/** `null` clears the description. Gives back the description as the server kept it, trimmed. */
export async function describeExemplar(
	suite: string,
	fen: string,
	description: string | null,
	fetchFn: FetchFn,
): Promise<SuitesOutcome<string | null>> {
	const outcome = await call(fetchFn, "PATCH", exemplarPath(suite, fen), {
		description,
	});
	if (!outcome.ok) return outcome;
	const kept = asRecord(asRecord(outcome.value)?.exemplar)?.description;
	return kept === null || typeof kept === "string"
		? { ok: true, value: kept }
		: { ok: false, message: "server responded without the description" };
}

export async function removeExemplar(
	suite: string,
	fen: string,
	fetchFn: FetchFn,
): Promise<SuitesOutcome<undefined>> {
	return done(await call(fetchFn, "DELETE", exemplarPath(suite, fen)));
}

export async function addCheck(
	suite: string,
	fen: string,
	check: Check,
	fetchFn: FetchFn,
): Promise<SuitesOutcome<StoredCheck>> {
	const outcome = await call(
		fetchFn,
		"POST",
		`${exemplarPath(suite, fen)}/checks`,
		check,
	);
	if (!outcome.ok) return outcome;
	const stored = asRecord(outcome.value)?.check;
	return isStoredCheck(stored)
		? { ok: true, value: stored }
		: { ok: false, message: "server responded without the check" };
}

export async function deleteCheck(
	suite: string,
	fen: string,
	id: number,
	fetchFn: FetchFn,
): Promise<SuitesOutcome<undefined>> {
	return done(
		await call(fetchFn, "DELETE", `${exemplarPath(suite, fen)}/checks/${id}`),
	);
}

const suitePath = (name: string) =>
	`${SUITES_PATH}/${encodeURIComponent(name)}`;

// A FEN's slashes are encoded too, so the position stays one path segment.
const exemplarPath = (suite: string, fen: string) =>
	`${suitePath(suite)}/exemplars/${encodeURIComponent(fen)}`;

/** The parsed body of a successful response, or the message of a failed one. */
async function call(
	fetchFn: FetchFn,
	method: string,
	url: string,
	body?: unknown,
): Promise<SuitesOutcome<unknown>> {
	let response: Response;
	try {
		response = await fetchFn(url, {
			method,
			headers: { "content-type": "application/json" },
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
		});
	} catch (error) {
		return { ok: false, message: thrownMessage(error) };
	}
	let parsed: unknown;
	try {
		parsed = await response.json();
	} catch {
		parsed = undefined;
	}
	return response.ok
		? { ok: true, value: parsed }
		: {
				ok: false,
				message: errorMessage(parsed) ?? `server responded ${response.status}`,
			};
}

function suiteOf(outcome: SuitesOutcome<unknown>): SuitesOutcome<SuiteSummary> {
	if (!outcome.ok) return outcome;
	const suite = asRecord(outcome.value)?.suite;
	return isSuiteSummary(suite)
		? { ok: true, value: suite }
		: { ok: false, message: "server responded without the suite" };
}

function done(outcome: SuitesOutcome<unknown>): SuitesOutcome<undefined> {
	return outcome.ok ? { ok: true, value: undefined } : outcome;
}

function isExemplar(value: unknown): value is Exemplar {
	const record = asRecord(value);
	return (
		typeof record?.fen === "string" &&
		(record.description === null || typeof record.description === "string") &&
		Array.isArray(record.checks) &&
		record.checks.every(isStoredCheck)
	);
}

/** Only the shape: the server read the check against its position before keeping it. */
function isStoredCheck(value: unknown): value is StoredCheck {
	const record = asRecord(value);
	return (
		typeof record?.id === "number" &&
		(record.kind === "variation" || record.kind === "chosen-move")
	);
}

function isSuiteSummary(value: unknown): value is SuiteSummary {
	const record = asRecord(value);
	return (
		typeof record?.name === "string" && typeof record.exemplarCount === "number"
	);
}
