import type { Analysis, Engine } from "@chessalyzer/core";
import { asRecord, errorMessage, type FetchFn, thrownMessage } from "./http.ts";

export type AnalyzeRequest = {
	/** Raw editor input: the server validates it and answers a bad FEN with a 400. */
	readonly fen: string;
	/** The name of the engine to analyze with. */
	readonly engine: string;
	/** The analysis budget in milliseconds; the server rejects one beyond its maximum. */
	readonly budgetMs: number;
};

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
			/** The engine's components as the analysis ran them, so its iterations' rules can be read. */
			readonly components: Engine;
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
			const { components, ...analysis } = body;
			return { ok: true, analysis, components };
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
// malformed analysis.
function isAnalysis(
	body: unknown,
): body is Analysis & { readonly components: Engine } {
	const record = asRecord(body);
	return (
		asRecord(record?.root) !== undefined &&
		typeof record?.finished === "boolean" &&
		Array.isArray(record.iterations) &&
		Array.isArray(record.components)
	);
}

function fail(kind: AnalyzeError["kind"], text: string): AnalyzeOutcome {
	return { ok: false, error: { kind, message: text } };
}
