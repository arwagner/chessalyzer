import { describe, expect, test } from "vitest";
import type { FetchFn } from "../src/http.ts";
import { addExemplar, createSuite, listSuites } from "../src/suitesClient.ts";

type Call = { url: string; method: string; body: unknown };

function stub(
	status: number,
	body: unknown,
): { fetchFn: FetchFn; calls: Call[] } {
	const calls: Call[] = [];
	const fetchFn: FetchFn = async (url, init) => {
		calls.push({
			url,
			method: init.method,
			body: init.body === undefined ? undefined : JSON.parse(init.body),
		});
		return new Response(JSON.stringify(body), {
			status,
			headers: { "content-type": "application/json" },
		});
	};
	return { fetchFn, calls };
}

const TACTICS = { name: "Tactics", exemplarCount: 2 };
const FEN = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";

describe("listSuites", () => {
	test("GETs /api/suites and gives back the list", async () => {
		const { fetchFn, calls } = stub(200, { suites: [TACTICS] });
		expect(await listSuites(fetchFn)).toEqual({ ok: true, value: [TACTICS] });
		expect(calls).toEqual([
			{ url: "/api/suites", method: "GET", body: undefined },
		]);
	});

	test("a body without a list is an error", async () => {
		const { fetchFn } = stub(200, { nope: true });
		expect(await listSuites(fetchFn)).toEqual({
			ok: false,
			message: "server responded 200 without a suite list",
		});
	});
});

describe("createSuite", () => {
	test("POSTs the name and gives back the new suite", async () => {
		const created = { name: "Tactics", exemplarCount: 0 };
		const { fetchFn, calls } = stub(201, { suite: created });
		expect(await createSuite("Tactics", fetchFn)).toEqual({
			ok: true,
			value: created,
		});
		expect(calls).toEqual([
			{ url: "/api/suites", method: "POST", body: { name: "Tactics" } },
		]);
	});

	test("a refusal carries the server's message", async () => {
		const { fetchFn } = stub(409, {
			error: "a suite named Tactics already exists",
		});
		expect(await createSuite("Tactics", fetchFn)).toEqual({
			ok: false,
			message: "a suite named Tactics already exists",
		});
	});
});

describe("addExemplar", () => {
	test("POSTs the FEN to the suite's exemplars, encoding its name, and gives back the new count", async () => {
		const { fetchFn, calls } = stub(201, {
			suite: { name: "Back rank", exemplarCount: 1 },
		});
		expect(await addExemplar("Back rank", FEN, fetchFn)).toEqual({
			ok: true,
			value: { name: "Back rank", exemplarCount: 1 },
		});
		expect(calls).toEqual([
			{
				url: "/api/suites/Back%20rank/exemplars",
				method: "POST",
				body: { fen: FEN },
			},
		]);
	});

	test("a failing status without a message falls back to the status", async () => {
		const fetchFn: FetchFn = async () => new Response("oops", { status: 502 });
		expect(await addExemplar("Tactics", FEN, fetchFn)).toEqual({
			ok: false,
			message: "server responded 502",
		});
	});

	test("a rejected fetch is an error with its message", async () => {
		const fetchFn: FetchFn = () =>
			Promise.reject(new TypeError("fetch failed"));
		expect(await addExemplar("Tactics", FEN, fetchFn)).toEqual({
			ok: false,
			message: "fetch failed",
		});
	});
});
