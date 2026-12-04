import { asRecord, errorMessage, type FetchFn, thrownMessage } from "./http.ts";

export type SuiteSummary = {
	readonly name: string;
	readonly exemplarCount: number;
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

export async function addExemplar(
	suite: string,
	fen: string,
	fetchFn: FetchFn,
): Promise<SuitesOutcome<SuiteSummary>> {
	const path = `${SUITES_PATH}/${encodeURIComponent(suite)}/exemplars`;
	return suiteOf(await call(fetchFn, "POST", path, { fen }));
}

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

function isSuiteSummary(value: unknown): value is SuiteSummary {
	const record = asRecord(value);
	return (
		typeof record?.name === "string" && typeof record.exemplarCount === "number"
	);
}
