import { type Analysis, parsePosition } from "@chessalyzer/core";
import { describe, expect, test } from "vitest";
import { requestAnalysis } from "../src/analyzeClient.ts";
import type { FetchFn } from "../src/http.ts";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const parsedStart = parsePosition(START);
if (!parsedStart.ok) throw new Error(parsedStart.error);

const ANALYSIS: Analysis = {
	chosenMove: null,
	evaluation: 0,
	iterations: [
		{
			finished: true,
			chosenMove: null,
			evaluation: 0,
			root: {
				id: 0,
				fen: parsedStart.position,
				move: null,
				depth: 0,
				entry: null,
				exit: null,
				evaluation: 0,
				pruned: false,
				children: [],
			},
		},
	],
};

type Call = { url: string; init: Parameters<FetchFn>[1] };

/** Records each call and answers with `respond`, so a test can check both sides of the exchange. */
function stubFetch(respond: () => Promise<Response>): {
	fetchFn: FetchFn;
	calls: Call[];
} {
	const calls: Call[] = [];
	const fetchFn: FetchFn = (url, init) => {
		calls.push({ url, init });
		return respond();
	};
	return { fetchFn, calls };
}

function json(status: number, body: unknown): () => Promise<Response> {
	return async () =>
		new Response(JSON.stringify(body), {
			status,
			headers: { "content-type": "application/json; charset=utf-8" },
		});
}

describe("requestAnalysis request", () => {
	test("sends one QUERY to /api/analyze with a JSON body", async () => {
		const { fetchFn, calls } = stubFetch(json(200, ANALYSIS));
		await requestAnalysis(
			{ fen: START, algorithm: "minimax", budgetMs: 200 },
			fetchFn,
		);

		expect(calls).toHaveLength(1);
		const [call] = calls;
		expect(call?.url).toBe("/api/analyze");
		expect(call?.init.method).toBe("QUERY");
		expect(call?.init.headers["content-type"]).toBe("application/json");
		expect(JSON.parse(call?.init.body ?? "")).toEqual({
			fen: START,
			algorithm: "minimax",
			budgetMs: 200,
		});
	});

	test("includes the seed when one is given", async () => {
		const { fetchFn, calls } = stubFetch(json(200, ANALYSIS));
		await requestAnalysis(
			{ fen: START, algorithm: "alphabeta", budgetMs: 300, seed: 42 },
			fetchFn,
		);

		expect(JSON.parse(calls[0]?.init.body ?? "")).toEqual({
			fen: START,
			algorithm: "alphabeta",
			budgetMs: 300,
			seed: 42,
		});
	});
});

describe("requestAnalysis response", () => {
	test("a 200 is parsed to the analysis and the seed the server ran with", async () => {
		const { fetchFn } = stubFetch(json(200, { ...ANALYSIS, seed: 1234 }));
		const outcome = await requestAnalysis(
			{ fen: START, algorithm: "random", budgetMs: 100 },
			fetchFn,
		);

		expect(outcome).toEqual({
			ok: true,
			analysis: ANALYSIS,
			seed: 1234,
		});
	});

	test.each([
		["missing", ANALYSIS],
		["not a number", { ...ANALYSIS, seed: "1234" }],
	])("a 200 whose seed is %s is a server error", async (_, body) => {
		const { fetchFn } = stubFetch(json(200, body));
		const outcome = await requestAnalysis(
			{ fen: START, algorithm: "random", budgetMs: 100 },
			fetchFn,
		);

		expect(outcome).toEqual({
			ok: false,
			error: {
				kind: "server",
				message: "server responded 200 without an analysis",
			},
		});
	});

	test("a 400 is surfaced with the server's message", async () => {
		const { fetchFn } = stubFetch(
			json(400, { error: "budgetMs must be from 1 to 5000, got 9000" }),
		);
		const outcome = await requestAnalysis(
			{ fen: START, algorithm: "minimax", budgetMs: 9000 },
			fetchFn,
		);

		expect(outcome).toEqual({
			ok: false,
			error: {
				kind: "rejected",
				message: "budgetMs must be from 1 to 5000, got 9000",
			},
		});
	});

	test("another failing status is a server error carrying its message", async () => {
		const { fetchFn } = stubFetch(json(500, { error: "boom" }));
		const outcome = await requestAnalysis(
			{ fen: START, algorithm: "minimax", budgetMs: 100 },
			fetchFn,
		);

		expect(outcome).toEqual({
			ok: false,
			error: { kind: "server", message: "boom" },
		});
	});

	test("a failing status without a JSON error falls back to the status", async () => {
		const { fetchFn } = stubFetch(
			async () => new Response("Bad Gateway", { status: 502 }),
		);
		const outcome = await requestAnalysis(
			{ fen: START, algorithm: "minimax", budgetMs: 100 },
			fetchFn,
		);

		expect(outcome).toEqual({
			ok: false,
			error: { kind: "server", message: "server responded 502" },
		});
	});

	test("a 200 whose body is not an analysis is a server error", async () => {
		const { fetchFn } = stubFetch(
			async () => new Response("<html></html>", { status: 200 }),
		);
		const outcome = await requestAnalysis(
			{ fen: START, algorithm: "minimax", budgetMs: 100 },
			fetchFn,
		);

		expect(outcome).toEqual({
			ok: false,
			error: {
				kind: "server",
				message: "server responded 200 without an analysis",
			},
		});
	});

	test("a rejected fetch is surfaced as a network error", async () => {
		const { fetchFn } = stubFetch(() =>
			Promise.reject(new TypeError("fetch failed")),
		);
		const outcome = await requestAnalysis(
			{ fen: START, algorithm: "minimax", budgetMs: 100 },
			fetchFn,
		);

		expect(outcome).toEqual({
			ok: false,
			error: { kind: "network", message: "fetch failed" },
		});
	});
});

test("the global fetch fits the injected type", () => {
	// Compile-time check: the UI passes the real fetch straight in.
	const fetchFn: FetchFn = fetch;
	expect(typeof fetchFn).toBe("function");
});
