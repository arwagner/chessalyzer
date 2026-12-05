import { describe, expect, test } from "vitest";
import type { FetchFn } from "../src/http.ts";
import {
	addCheck,
	addExemplar,
	createSuite,
	deleteCheck,
	deleteSuite,
	editExemplar,
	getSuite,
	listSuites,
	removeExemplar,
	renameSuite,
	updateCheck,
} from "../src/suitesClient.ts";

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
		expect(await addExemplar("Back rank", { fen: FEN }, fetchFn)).toEqual({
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
		expect(await addExemplar("Tactics", { fen: FEN }, fetchFn)).toEqual({
			ok: false,
			message: "server responded 502",
		});
	});

	test("a rejected fetch is an error with its message", async () => {
		const fetchFn: FetchFn = () =>
			Promise.reject(new TypeError("fetch failed"));
		expect(await addExemplar("Tactics", { fen: FEN }, fetchFn)).toEqual({
			ok: false,
			message: "fetch failed",
		});
	});
});

describe("addExemplar with a description", () => {
	test("sends the description along with the FEN", async () => {
		const { fetchFn, calls } = stub(201, {
			suite: { name: "Tactics", exemplarCount: 1 },
		});
		await addExemplar("Tactics", { fen: FEN, description: "Ra8#" }, fetchFn);
		expect(calls[0]?.body).toEqual({ fen: FEN, description: "Ra8#" });
	});
});

describe("getSuite", () => {
	test("GETs the suite by its encoded name and gives back its exemplars", async () => {
		const suite = {
			name: "Back rank",
			exemplars: [
				{
					number: 1,
					fen: FEN,
					description: null,
					checks: [
						{ id: 4, kind: "chosen-move", move: "Ra8#", iterations: "every" },
					],
				},
			],
		};
		const { fetchFn, calls } = stub(200, { suite });
		expect(await getSuite("Back rank", fetchFn)).toEqual({
			ok: true,
			value: suite,
		});
		expect(calls).toEqual([
			{ url: "/api/suites/Back%20rank", method: "GET", body: undefined },
		]);
	});

	test("a body without exemplars is an error", async () => {
		const { fetchFn } = stub(200, { suite: { name: "Tactics" } });
		expect(await getSuite("Tactics", fetchFn)).toEqual({
			ok: false,
			message: "server responded without the suite",
		});
	});
});

describe("renameSuite", () => {
	test("PATCHes the new name and gives back the renamed suite", async () => {
		const renamed = { name: "Combinations", exemplarCount: 3 };
		const { fetchFn, calls } = stub(200, { suite: renamed });
		expect(await renameSuite("Tactics", "Combinations", fetchFn)).toEqual({
			ok: true,
			value: renamed,
		});
		expect(calls).toEqual([
			{
				url: "/api/suites/Tactics",
				method: "PATCH",
				body: { name: "Combinations" },
			},
		]);
	});
});

describe("deleteSuite", () => {
	test("DELETEs the suite", async () => {
		const fetchFn: FetchFn = async (url, init) => {
			expect([url, init.method]).toEqual(["/api/suites/Tactics", "DELETE"]);
			return new Response(null, { status: 204 });
		};
		expect(await deleteSuite("Tactics", fetchFn)).toEqual({
			ok: true,
			value: undefined,
		});
	});

	test("a refusal carries the server's message", async () => {
		const { fetchFn } = stub(404, { error: "no suite named Tactics" });
		expect(await deleteSuite("Tactics", fetchFn)).toEqual({
			ok: false,
			message: "no suite named Tactics",
		});
	});
});

describe("editExemplar", () => {
	test("PATCHes the change at the exemplar's number and gives back the exemplar", async () => {
		const exemplar = { number: 3, fen: FEN, description: "Ra8#", checks: [] };
		const { fetchFn, calls } = stub(200, { exemplar });
		expect(await editExemplar("Back rank", 3, { fen: FEN }, fetchFn)).toEqual({
			ok: true,
			value: exemplar,
		});
		expect(calls).toEqual([
			{
				url: "/api/suites/Back%20rank/exemplars/3",
				method: "PATCH",
				body: { fen: FEN },
			},
		]);
	});

	test("a refusal carries the server's message", async () => {
		const { fetchFn } = stub(409, {
			error: "that position is already in Tactics",
		});
		expect(await editExemplar("Tactics", 1, { fen: FEN }, fetchFn)).toEqual({
			ok: false,
			message: "that position is already in Tactics",
		});
	});
});

describe("removeExemplar", () => {
	test("DELETEs the exemplar by number", async () => {
		const fetchFn: FetchFn = async (url, init) => {
			expect([url, init.method]).toEqual([
				`/api/suites/Tactics/exemplars/1`,
				"DELETE",
			]);
			return new Response(null, { status: 204 });
		};
		expect(await removeExemplar("Tactics", 1, fetchFn)).toEqual({
			ok: true,
			value: undefined,
		});
	});
});

describe("addCheck", () => {
	test("POSTs the check to the exemplar's checks and gives back the stored check", async () => {
		const check = {
			kind: "variation",
			moves: ["Ra8#"],
			iterations: { depth: 1 },
		} as const;
		const { fetchFn, calls } = stub(201, { check: { id: 7, ...check } });
		expect(await addCheck("Tactics", 1, check, fetchFn)).toEqual({
			ok: true,
			value: { id: 7, ...check },
		});
		expect(calls).toEqual([
			{
				url: `/api/suites/Tactics/exemplars/1/checks`,
				method: "POST",
				body: check,
			},
		]);
	});
});

describe("deleteCheck", () => {
	test("DELETEs the check by id", async () => {
		const fetchFn: FetchFn = async (url, init) => {
			expect([url, init.method]).toEqual([
				`/api/suites/Tactics/exemplars/1/checks/7`,
				"DELETE",
			]);
			return new Response(null, { status: 204 });
		};
		expect(await deleteCheck("Tactics", 1, 7, fetchFn)).toEqual({
			ok: true,
			value: undefined,
		});
	});
});

describe("updateCheck", () => {
	test("PATCHes the check by id and gives back the stored check", async () => {
		const check = {
			kind: "chosen-move",
			move: "Ra8#",
			iterations: "last",
		} as const;
		const { fetchFn, calls } = stub(200, { check: { id: 7, ...check } });
		expect(await updateCheck("Tactics", 2, 7, check, fetchFn)).toEqual({
			ok: true,
			value: { id: 7, ...check },
		});
		expect(calls).toEqual([
			{
				url: "/api/suites/Tactics/exemplars/2/checks/7",
				method: "PATCH",
				body: check,
			},
		]);
	});
});
