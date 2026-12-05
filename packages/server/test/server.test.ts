import {
	type Analysis,
	analyze,
	type Clock,
	deepestFinished,
	parsePosition,
} from "@chessalyzer/core";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { MAX_BUDGET_MS } from "../src/request.ts";
import { type RunningServer, startServer } from "../src/server.ts";
import { MAX_SUITES, openSuiteStore } from "../src/suites.ts";

const MATE_IN_ONE = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const FIXED_SEED = 424242;

// Analyzing measures the budget as a difference in readings, so a fake clock that moves on 1 ms per reading
// gives the same analysis for the same request however many requests have read it before.
function ticking(): Clock {
	let now = 0;
	return () => now++;
}

let server: RunningServer;

beforeEach(async () => {
	server = await startServer({
		port: 0,
		deps: {
			newSeed: () => FIXED_SEED,
			clock: ticking(),
			suites: openSuiteStore(":memory:"),
		},
	});
});

afterEach(async () => {
	await server.close();
});

function query(body: unknown, path = "/api/analyze"): Promise<Response> {
	return fetch(new URL(path, server.url), {
		method: "QUERY",
		headers: { "content-type": "application/json" },
		body: typeof body === "string" ? body : JSON.stringify(body),
	});
}

type AnalyzeResponse = Analysis & { readonly seed: number };

describe("QUERY /api/analyze", () => {
	test("returns the same analysis as calling analyze directly with that seed", async () => {
		const response = await query({
			fen: MATE_IN_ONE,
			algorithm: "minimax",
			budgetMs: 200,
			seed: 7,
		});

		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toMatch(/^application\/json/);
		const body = (await response.json()) as AnalyzeResponse;
		const parsed = parsePosition(MATE_IN_ONE);
		if (!parsed.ok) throw new Error(parsed.error);
		const direct = analyze(
			parsed.position,
			{ algorithm: "minimax", budgetMs: 200, seed: 7 },
			{ clock: ticking() },
		);
		expect(body.chosenMove).toBe(direct.chosenMove);
		expect(body.chosenMove).toBe("Ra8#");
		expect(body.evaluation).toBe(direct.evaluation);
		expect(body.iterations).toEqual(direct.iterations);
		expect(body.seed).toBe(7);
	});

	test("picks a seed from the injected source when none is given, and returns it", async () => {
		const response = await query({
			fen: START,
			algorithm: "minimax",
			budgetMs: 100,
		});

		expect(response.status).toBe(200);
		const body = (await response.json()) as AnalyzeResponse;
		expect(body.seed).toBe(FIXED_SEED);
	});

	test("replaying a response's seed gives the same analysis", async () => {
		const first = (await (
			await query({ fen: START, algorithm: "minimax", budgetMs: 100 })
		).json()) as AnalyzeResponse;
		const replay = (await (
			await query({
				fen: START,
				algorithm: "minimax",
				budgetMs: 100,
				seed: first.seed,
			})
		).json()) as AnalyzeResponse;

		expect(replay).toEqual(first);
	});

	const valid = { fen: START, algorithm: "minimax", budgetMs: 100 };
	const badRequests: ReadonlyArray<readonly [string, unknown, RegExp]> = [
		["an invalid FEN", { ...valid, fen: "not a fen" }, /FEN/],
		[
			"a FEN with no kings",
			{ ...valid, fen: "8/8/8/8/8/8/8/8 w - - 0 1" },
			/FEN/,
		],
		["a missing FEN", { algorithm: "minimax", budgetMs: 100 }, /fen/],
		["an unknown algorithm", { ...valid, algorithm: "negamax" }, /algorithm/],
		[
			"an algorithm core names but does not implement yet",
			{ ...valid, algorithm: "alphabeta" },
			/algorithm/,
		],
		["a missing algorithm", { fen: START, budgetMs: 100 }, /algorithm/],
		["a fractional budget", { ...valid, budgetMs: 1.5 }, /budgetMs/],
		["a string budget", { ...valid, budgetMs: "100" }, /budgetMs/],
		["a missing budget", { fen: START, algorithm: "minimax" }, /budgetMs/],
		["a budget of 0", { ...valid, budgetMs: 0 }, /budgetMs/],
		[
			"a budget over the maximum",
			{ ...valid, budgetMs: MAX_BUDGET_MS + 1 },
			/budgetMs/,
		],
		[
			"a depth instead of a budget",
			{ fen: START, algorithm: "minimax", depth: 2 },
			/budgetMs/,
		],
		["a fractional seed", { ...valid, seed: 0.5 }, /seed/],
		["a string seed", { ...valid, seed: "1" }, /seed/],
		["malformed JSON", "{ not json", /JSON/],
		["a JSON body that is not an object", "[1, 2]", /object/],
		["a JSON body that is null", "null", /object/],
	];

	for (const [name, body, message] of badRequests) {
		test(`rejects ${name} with 400`, async () => {
			const response = await query(body);

			expect(response.status).toBe(400);
			expect(response.headers.get("content-type")).toMatch(
				/^application\/json/,
			);
			const { error } = (await response.json()) as { error: string };
			expect(error).toMatch(message);
		});
	}

	test("rejects POST with 405 and says QUERY is allowed", async () => {
		const response = await fetch(new URL("/api/analyze", server.url), {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(valid),
		});

		expect(response.status).toBe(405);
		expect(response.headers.get("allow")).toBe("QUERY");
		expect(await response.json()).toHaveProperty("error");
	});

	test("rejects GET with 405", async () => {
		const response = await fetch(new URL("/api/analyze", server.url));

		expect(response.status).toBe(405);
		expect(response.headers.get("allow")).toBe("QUERY");
	});
});

test("analyses measure their budget on the injected clock", async () => {
	// Every reading is a second later than the last, so any budget runs out before depth 1.
	let now = 0;
	const slow = await startServer({
		port: 0,
		deps: {
			newSeed: () => 1,
			clock: () => (now += 1000),
			suites: openSuiteStore(":memory:"),
		},
	});
	try {
		const response = await fetch(new URL("/api/analyze", slow.url), {
			method: "QUERY",
			body: JSON.stringify({ fen: START, algorithm: "minimax", budgetMs: 500 }),
		});
		const body = (await response.json()) as AnalyzeResponse;
		expect(deepestFinished(body).root.depth).toBe(0);
		expect(body.chosenMove).toBeNull();
	} finally {
		await slow.close();
	}
});

test("the old /api/search route still answers, for the deploy's health checks", async () => {
	const body = { fen: START, algorithm: "random", budgetMs: 1, seed: 3 };
	const old = await query(body, "/api/search");
	const current = await query(body);

	expect(old.status).toBe(200);
	expect(await old.json()).toEqual(await current.json());
});

test("an unknown route is 404", async () => {
	const response = await query({}, "/api/nope");

	expect(response.status).toBe(404);
	expect(await response.json()).toHaveProperty("error");
});

test("an analysis that throws is a 500 with a JSON error, not a dropped connection", async () => {
	const failing = await startServer({
		port: 0,
		deps: {
			newSeed: () => 1,
			clock: ticking(),
			suites: openSuiteStore(":memory:"),
			analyze: () => {
				throw new Error("analysis exploded");
			},
		},
	});
	try {
		const response = await fetch(new URL("/api/analyze", failing.url), {
			method: "QUERY",
			body: JSON.stringify({ fen: START, algorithm: "minimax", budgetMs: 100 }),
		});

		expect(response.status).toBe(500);
		const { error } = (await response.json()) as { error: string };
		expect(error).toMatch(/exploded/);
	} finally {
		await failing.close();
	}
});

function send(method: string, path: string, body?: unknown): Promise<Response> {
	return fetch(new URL(path, server.url), {
		method,
		headers: { "content-type": "application/json" },
		...(body === undefined
			? {}
			: { body: typeof body === "string" ? body : JSON.stringify(body) }),
	});
}

async function errorOf(response: Response): Promise<string> {
	return ((await response.json()) as { error: string }).error;
}

describe("suites", () => {
	test("GET /api/suites lists none at first", async () => {
		const response = await send("GET", "/api/suites");
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ suites: [] });
	});

	test("POST /api/suites creates a suite with a trimmed name, and it is listed", async () => {
		const created = await send("POST", "/api/suites", { name: "  Tactics " });
		expect(created.status).toBe(201);
		expect(await created.json()).toEqual({
			suite: { name: "Tactics", exemplarCount: 0 },
		});
		expect(await (await send("GET", "/api/suites")).json()).toEqual({
			suites: [{ name: "Tactics", exemplarCount: 0 }],
		});
	});

	test("a second suite with the same name is a 409", async () => {
		await send("POST", "/api/suites", { name: "Tactics" });
		const again = await send("POST", "/api/suites", { name: "Tactics" });
		expect(again.status).toBe(409);
		expect(await errorOf(again)).toMatch(/Tactics/);
	});

	const badNames: ReadonlyArray<readonly [string, unknown]> = [
		["a missing name", {}],
		["a blank name", { name: "   " }],
		["a name that is not a string", { name: 7 }],
		["a name over 80 characters", { name: "x".repeat(81) }],
		["malformed JSON", "{ nope"],
	];
	for (const [what, body] of badNames) {
		test(`creating a suite with ${what} is a 400`, async () => {
			const response = await send("POST", "/api/suites", body);
			expect(response.status).toBe(400);
			expect(await errorOf(response)).toBeTruthy();
		});
	}

	test(`creating a suite past ${MAX_SUITES} is a 400`, async () => {
		for (let i = 0; i < MAX_SUITES; i++) {
			await send("POST", "/api/suites", { name: `Suite ${i}` });
		}
		const response = await send("POST", "/api/suites", { name: "One more" });
		expect(response.status).toBe(400);
		expect(await errorOf(response)).toMatch(/100/);
	});

	test("POST /api/suites/:name/exemplars adds the position and answers with its number and the new count", async () => {
		await send("POST", "/api/suites", { name: "Back rank" });
		const added = await send("POST", "/api/suites/Back%20rank/exemplars", {
			fen: MATE_IN_ONE,
		});
		expect(added.status).toBe(201);
		expect(await added.json()).toEqual({
			number: 1,
			suite: { name: "Back rank", exemplarCount: 1 },
		});
	});

	test("adding a position already in the suite is a 409", async () => {
		await send("POST", "/api/suites", { name: "Tactics" });
		await send("POST", "/api/suites/Tactics/exemplars", { fen: START });
		const again = await send("POST", "/api/suites/Tactics/exemplars", {
			fen: START,
		});
		expect(again.status).toBe(409);
		expect(await errorOf(again)).toMatch(/already/);
	});

	test("adding to a suite that does not exist is a 404", async () => {
		const response = await send("POST", "/api/suites/Nope/exemplars", {
			fen: START,
		});
		expect(response.status).toBe(404);
		expect(await errorOf(response)).toMatch(/Nope/);
	});

	test("adding an invalid FEN is a 400", async () => {
		await send("POST", "/api/suites", { name: "Tactics" });
		const response = await send("POST", "/api/suites/Tactics/exemplars", {
			fen: "not a fen",
		});
		expect(response.status).toBe(400);
		expect(await errorOf(response)).toMatch(/FEN/);
	});

	test("a malformed suite name in the path is a 400", async () => {
		const response = await send("POST", "/api/suites/%E0%A4%A/exemplars", {
			fen: START,
		});
		expect(response.status).toBe(400);
	});

	test("POST /api/suites/:name/exemplars keeps a trimmed description, and GET /api/suites/:name gives back the suite", async () => {
		await send("POST", "/api/suites", { name: "Back rank" });
		await send("POST", "/api/suites/Back%20rank/exemplars", {
			fen: MATE_IN_ONE,
			description: "  Ra8 mates ",
		});
		await send("POST", "/api/suites/Back%20rank/exemplars", {
			fen: START,
			description: "   ",
		});
		const response = await send("GET", "/api/suites/Back%20rank");
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			suite: {
				name: "Back rank",
				exemplars: [
					{ number: 1, fen: MATE_IN_ONE, description: "Ra8 mates", checks: [] },
					{ number: 2, fen: START, description: null, checks: [] },
				],
			},
		});
	});

	test("a description over 500 characters is a 400", async () => {
		await send("POST", "/api/suites", { name: "Tactics" });
		const response = await send("POST", "/api/suites/Tactics/exemplars", {
			fen: START,
			description: "x".repeat(501),
		});
		expect(response.status).toBe(400);
		expect(await errorOf(response)).toMatch(/500/);
	});

	test("getting a suite that does not exist is a 404", async () => {
		const response = await send("GET", "/api/suites/Nope");
		expect(response.status).toBe(404);
		expect(await errorOf(response)).toMatch(/Nope/);
	});

	test("PATCH /api/suites/:name renames the suite to the trimmed name", async () => {
		await send("POST", "/api/suites", { name: "Tactics" });
		await send("POST", "/api/suites/Tactics/exemplars", { fen: START });
		const renamed = await send("PATCH", "/api/suites/Tactics", {
			name: " Combinations ",
		});
		expect(renamed.status).toBe(200);
		expect(await renamed.json()).toEqual({
			suite: { name: "Combinations", exemplarCount: 1 },
		});
		expect(await (await send("GET", "/api/suites")).json()).toEqual({
			suites: [{ name: "Combinations", exemplarCount: 1 }],
		});
	});

	test("renaming onto another suite's name is a 409, an unknown suite a 404, a blank name a 400", async () => {
		await send("POST", "/api/suites", { name: "Tactics" });
		await send("POST", "/api/suites", { name: "Endgames" });
		const taken = await send("PATCH", "/api/suites/Tactics", {
			name: "Endgames",
		});
		expect(taken.status).toBe(409);
		expect(await errorOf(taken)).toMatch(/Endgames/);
		const unknown = await send("PATCH", "/api/suites/Nope", { name: "X" });
		expect(unknown.status).toBe(404);
		const blank = await send("PATCH", "/api/suites/Tactics", { name: " " });
		expect(blank.status).toBe(400);
	});

	test("DELETE /api/suites/:name deletes the suite", async () => {
		await send("POST", "/api/suites", { name: "Tactics" });
		await send("POST", "/api/suites/Tactics/exemplars", { fen: START });
		const deleted = await send("DELETE", "/api/suites/Tactics");
		expect(deleted.status).toBe(204);
		expect(await (await send("GET", "/api/suites")).json()).toEqual({
			suites: [],
		});
		expect((await send("DELETE", "/api/suites/Tactics")).status).toBe(404);
	});

	/** Tactics, holding START as exemplar 1. */
	async function tactics(): Promise<void> {
		await send("POST", "/api/suites", { name: "Tactics" });
		await send("POST", "/api/suites/Tactics/exemplars", { fen: START });
	}

	test("PATCH /api/suites/:name/exemplars/:number sets, then clears, the description", async () => {
		await tactics();
		const set = await send("PATCH", "/api/suites/Tactics/exemplars/1", {
			description: " Opening ",
		});
		expect(set.status).toBe(200);
		expect(await set.json()).toEqual({
			exemplar: { number: 1, fen: START, description: "Opening", checks: [] },
		});
		const cleared = await send("PATCH", "/api/suites/Tactics/exemplars/1", {
			description: null,
		});
		expect(await cleared.json()).toMatchObject({
			exemplar: { description: null },
		});
	});

	test("PATCH can change the position, normalizing it, and leaves the checks as they were", async () => {
		await tactics();
		await send("POST", "/api/suites/Tactics/exemplars/1/checks", {
			kind: "variation",
			moves: ["e4"],
			iterations: "every",
		});
		const changed = await send("PATCH", "/api/suites/Tactics/exemplars/1", {
			fen: ` ${MATE_IN_ONE} `,
		});
		expect(changed.status).toBe(200);
		expect(await changed.json()).toEqual({
			exemplar: {
				number: 1,
				fen: MATE_IN_ONE,
				description: null,
				checks: [
					{
						id: expect.any(Number),
						kind: "variation",
						moves: ["e4"],
						iterations: "every",
					},
				],
			},
		});
	});

	test("changing to a position the suite already has is a 409, an invalid one a 400", async () => {
		await tactics();
		await send("POST", "/api/suites/Tactics/exemplars", { fen: MATE_IN_ONE });
		const taken = await send("PATCH", "/api/suites/Tactics/exemplars/1", {
			fen: MATE_IN_ONE,
		});
		expect(taken.status).toBe(409);
		expect(await errorOf(taken)).toMatch(/already/);
		const invalid = await send("PATCH", "/api/suites/Tactics/exemplars/1", {
			fen: "nope",
		});
		expect(invalid.status).toBe(400);
		expect(await errorOf(invalid)).toMatch(/FEN/);
	});

	test("editing needs a fen or a description, and an exemplar that is there", async () => {
		await tactics();
		const empty = await send("PATCH", "/api/suites/Tactics/exemplars/1", {});
		expect(empty.status).toBe(400);
		const absent = await send("PATCH", "/api/suites/Tactics/exemplars/2", {
			description: "x",
		});
		expect(absent.status).toBe(404);
		expect(await errorOf(absent)).toMatch(/no exemplar 2 in Tactics/);
		const noSuite = await send("PATCH", "/api/suites/Nope/exemplars/1", {
			description: "x",
		});
		expect(noSuite.status).toBe(404);
		expect(await errorOf(noSuite)).toMatch(/no suite named Nope/);
	});

	test.each(["0", "01", "x", "1.5", "-1"])(
		"an exemplar number of %s is a 404",
		async (number) => {
			await tactics();
			const response = await send(
				"DELETE",
				`/api/suites/Tactics/exemplars/${number}`,
			);
			expect(response.status).toBe(404);
		},
	);

	test("DELETE /api/suites/:name/exemplars/:number removes the exemplar, and its number is not given again", async () => {
		await tactics();
		await send("POST", "/api/suites/Tactics/exemplars", { fen: MATE_IN_ONE });
		expect(
			(await send("DELETE", "/api/suites/Tactics/exemplars/2")).status,
		).toBe(204);
		expect(
			(await send("DELETE", "/api/suites/Tactics/exemplars/2")).status,
		).toBe(404);
		const again = await send("POST", "/api/suites/Tactics/exemplars", {
			fen: MATE_IN_ONE,
		});
		expect(await again.json()).toMatchObject({ number: 3 });
	});

	test("POST .../checks adds a check with its moves read against the exemplar's position, and the suite lists it", async () => {
		await send("POST", "/api/suites", { name: "Tactics" });
		await send("POST", "/api/suites/Tactics/exemplars", { fen: MATE_IN_ONE });
		const added = await send("POST", "/api/suites/Tactics/exemplars/1/checks", {
			kind: "chosen-move",
			move: "Ra8",
			iterations: "deepest-finished",
		});
		expect(added.status).toBe(201);
		const { check } = (await added.json()) as { check: { id: number } };
		expect(check).toEqual({
			id: expect.any(Number),
			kind: "chosen-move",
			move: "Ra8#",
			iterations: "deepest-finished",
		});
		expect(await (await send("GET", "/api/suites/Tactics")).json()).toEqual({
			suite: {
				name: "Tactics",
				exemplars: [
					{ number: 1, fen: MATE_IN_ONE, description: null, checks: [check] },
				],
			},
		});
	});

	test("an illegal check is a 400, a duplicate a 409, a missing exemplar a 404", async () => {
		await tactics();
		const path = "/api/suites/Tactics/exemplars/1/checks";
		const illegal = await send("POST", path, {
			kind: "variation",
			moves: ["e4", "e4"],
			iterations: "every",
		});
		expect(illegal.status).toBe(400);
		expect(await errorOf(illegal)).toMatch(/move 2/);
		const check = { kind: "variation", moves: ["e4"], iterations: "every" };
		await send("POST", path, check);
		const again = await send("POST", path, check);
		expect(again.status).toBe(409);
		const missing = await send(
			"POST",
			"/api/suites/Tactics/exemplars/2/checks",
			check,
		);
		expect(missing.status).toBe(404);
	});

	test("PATCH .../checks/:id replaces the check, keeping its id", async () => {
		await tactics();
		const path = "/api/suites/Tactics/exemplars/1/checks";
		const added = await send("POST", path, {
			kind: "variation",
			moves: ["e4"],
			iterations: "every",
		});
		const { check } = (await added.json()) as { check: { id: number } };
		const replaced = await send("PATCH", `${path}/${check.id}`, {
			kind: "chosen-move",
			move: "d4",
			iterations: "last",
		});
		expect(replaced.status).toBe(200);
		expect(await replaced.json()).toEqual({
			check: {
				id: check.id,
				kind: "chosen-move",
				move: "d4",
				iterations: "last",
			},
		});
		const illegal = await send("PATCH", `${path}/${check.id}`, {
			kind: "chosen-move",
			move: "e5",
			iterations: "last",
		});
		expect(illegal.status).toBe(400);
		const missing = await send("PATCH", `${path}/999`, {
			kind: "chosen-move",
			move: "d4",
			iterations: "last",
		});
		expect(missing.status).toBe(404);
	});

	test("DELETE .../checks/:id removes the check", async () => {
		await tactics();
		const added = await send("POST", "/api/suites/Tactics/exemplars/1/checks", {
			kind: "variation",
			moves: ["e4"],
			iterations: { depth: 1 },
		});
		const { check } = (await added.json()) as { check: { id: number } };
		const path = `/api/suites/Tactics/exemplars/1/checks/${check.id}`;
		expect((await send("DELETE", path)).status).toBe(204);
		expect((await send("DELETE", path)).status).toBe(404);
		expect(
			(await send("DELETE", "/api/suites/Tactics/exemplars/1/checks/x")).status,
		).toBe(404);
	});

	test.each([
		["PUT", "/api/suites", "GET, POST"],
		["GET", "/api/suites/Tactics/exemplars", "POST"],
		["POST", "/api/suites/Tactics", "GET, PATCH, DELETE"],
		["GET", "/api/suites/Tactics/exemplars/1", "PATCH, DELETE"],
		["GET", "/api/suites/Tactics/exemplars/1/checks", "POST"],
		["GET", "/api/suites/Tactics/exemplars/1/checks/1", "PATCH, DELETE"],
	])(
		"%s %s is a 405 that names the allowed methods",
		async (method, path, allow) => {
			const response = await send(method, path);
			expect(response.status).toBe(405);
			expect(response.headers.get("allow")).toBe(allow);
		},
	);
});
