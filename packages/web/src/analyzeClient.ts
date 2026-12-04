import type { Algorithm, Analysis } from "@chessalyzer/core";

export type AnalyzeRequest = {
	/** Raw editor input: the server validates it and answers a bad FEN with a 400. */
	readonly fen: string;
	readonly algorithm: Algorithm;
	/** The analysis budget in milliseconds; the server rejects one beyond its maximum. */
	readonly budgetMs: number;
	/** Optional because only the random algorithm uses it; left out of the body when not given. */
	readonly seed?: number;
};

/** The part of `fetch` this client uses, so a test can stand in for the network. */
export type FetchFn = (
	url: string,
	init: {
		readonly method: string;
		readonly headers: Record<string, string>;
		readonly body: string;
	},
) => Promise<Response>;

export type AnalyzeError = {
	/**
	 * `rejected`: the server refused the request (400), so the message is about the editor's input.
	 * `server`: any other failure the server reported. `network`: the server was never reached.
	 */
	readonly kind: "rejected" | "server" | "network";
	readonly message: string;
};

export type AnalyzeOutcome =
	| {
			readonly ok: true;
			readonly analysis: Analysis;
			/** The seed the server ran with, picked by it when the request had none, so the editor can replay the analysis. */
			readonly seed: number;
	  }
	| { readonly ok: false; readonly error: AnalyzeError };

const ANALYZE_PATH = "/api/analyze";

/** Never throws: every failure comes back as an `AnalyzeError` the UI can show. */
export async function requestAnalysis(
	request: AnalyzeRequest,
	fetchFn: FetchFn,
): Promise<AnalyzeOutcome> {
	let response: Response;
	try {
		// QUERY, as the server requires: analyzing is safe and idempotent but the request carries a body.
		response = await fetchFn(ANALYZE_PATH, {
			method: "QUERY",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(request),
		});
	} catch (error) {
		return fail("network", thrownMessage(error));
	}

	let body: unknown;
	try {
		body = await response.json();
	} catch {
		body = undefined;
	}

	if (response.ok) {
		if (isAnalysis(body)) {
			const { seed, ...analysis } = body;
			return { ok: true, analysis, seed };
		}
		return fail(
			"server",
			`server responded ${response.status} without an analysis`,
		);
	}
	return fail(
		response.status === 400 ? "rejected" : "server",
		errorMessage(body) ?? `server responded ${response.status}`,
	);
}

// A shallow check: the server is ours, so this guards against a proxy's or dev server's page, not a
// malformed analysis. The seed is required because the server always reports the one it ran with.
function isAnalysis(
	body: unknown,
): body is Analysis & { readonly seed: number } {
	const record = asRecord(body);
	if (record === undefined) return false;
	const { evaluation, iterations, seed } = record;
	return (
		typeof evaluation === "number" &&
		typeof seed === "number" &&
		Array.isArray(iterations) &&
		iterations.length > 0
	);
}

function errorMessage(body: unknown): string | undefined {
	const error = asRecord(body)?.error;
	return typeof error === "string" ? error : undefined;
}

function asRecord(body: unknown): Record<string, unknown> | undefined {
	return typeof body === "object" && body !== null
		? (body as Record<string, unknown>)
		: undefined;
}

function fail(kind: AnalyzeError["kind"], text: string): AnalyzeOutcome {
	return { ok: false, error: { kind, message: text } };
}

function thrownMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
