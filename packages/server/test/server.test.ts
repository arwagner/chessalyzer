import {
	type Analysis,
	analyze,
	type Clock,
	MINIMAX,
	PARADISE,
	parsePosition,
} from "@chessalyzer/core";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { MAX_ENGINES, openEngineStore } from "../src/engines.ts";
import { MAX_BUDGET_MS } from "../src/request.ts";
import {
	type RunningServer,
	type ServerDeps,
	startServer,
} from "../src/server.ts";
import { MAX_SUITES, openSuiteStore } from "../src/suites.ts";

const MATE_IN_ONE = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

// Analyzing measures the budget as a difference in readings, so a fake clock that moves on 1 ms per reading
// gives the same analysis for the same request however many requests have read it before.
function ticking(): Clock {
	let now = 0;
	return () => now++;
}

function deps(change: Partial<ServerDeps> = {}): ServerDeps {
	return {
		clock: ticking(),
		suites: openSuiteStore(":memory:"),
		engines: openEngineStore(":memory:"),
		...change,
	};
}

let server: RunningServer;

beforeEach(async () => {
	server = await startServer({ port: 0, deps: deps() });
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

describe("QUERY /api/analyze", () => {
	test("analyzes with the named engine, as calling analyze directly does", async () => {
		const response = await query({
			fen: MATE_IN_ONE,
			engine: "minimax",
			budgetMs: 5000,
		});

		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toMatch(/^application\/json/);
		const body = (await response.json()) as Analysis;
		const parsed = parsePosition(MATE_IN_ONE);
		if (!parsed.ok) throw new Error(parsed.error);
		const direct = analyze(parsed.position, MINIMAX, 5000, {
			clock: ticking(),
		});
		expect(body).toEqual({ ...direct, engine: MINIMAX });
	});

	test("an engine that is not there is a 400", async () => {
		const response = await query({ fen: START, engine: "ab", budgetMs: 100 });
		expect(response.status).toBe(400);
		expect(await errorOf(response)).toBe("no engine named ab");
	});

	const valid = { fen: START, engine: "minimax", budgetMs: 100 };
	const badRequests: ReadonlyArray<readonly [string, unknown, RegExp]> = [
		["an invalid FEN", { ...valid, fen: "not a fen" }, /FEN/],
		[
			"a FEN with no kings",
			{ ...valid, fen: "8/8/8/8/8/8/8/8 w - - 0 1" },
			/FEN/,
		],
		["a missing FEN", { engine: "minimax", budgetMs: 100 }, /fen/],
		["a missing engine", { fen: START, budgetMs: 100 }, /engine/],
		["an engine that is not a name", { ...valid, engine: [] }, /engine/],
		["a fractional budget", { ...valid, budgetMs: 1.5 }, /budgetMs/],
		["a string budget", { ...valid, budgetMs: "100" }, /budgetMs/],
		["a missing budget", { fen: START, engine: "minimax" }, /budgetMs/],
		["a budget of 0", { ...valid, budgetMs: 0 }, /budgetMs/],
		[
			"a budget over the maximum",
			{ ...valid, budgetMs: MAX_BUDGET_MS + 1 },
			/budgetMs/,
		],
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
			expect(await errorOf(response)).toMatch(message);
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
	// Every reading is a second later than the last, so any budget runs out before the first iteration.
	let now = 0;
	const slow = await startServer({
		port: 0,
		deps: deps({ clock: () => (now += 1000) }),
	});
	try {
		const response = await fetch(new URL("/api/analyze", slow.url), {
			method: "QUERY",
			body: JSON.stringify({ fen: START, engine: "minimax", budgetMs: 500 }),
		});
		const body = (await response.json()) as Analysis;
		expect(body.finished).toBe(false);
		expect(body.iterations).toEqual([]);
	} finally {
		await slow.close();
	}
});

test("the old /api/search route still answers the deploy's health checks, which name an algorithm", async () => {
	const response = await query(
		{ fen: START, algorithm: "random", budgetMs: 1 },
		"/api/search",
	);

	expect(response.status).toBe(200);
	expect(((await response.json()) as Analysis).root.fen).toBe(START);
});

test("an unknown route is 404", async () => {
	const response = await query({}, "/api/nope");

	expect(response.status).toBe(404);
	expect(await response.json()).toHaveProperty("error");
});

test("an analysis that throws is a 500 with a JSON error, not a dropped connection", async () => {
	const failing = await startServer({
		port: 0,
		deps: deps({
			analyze: () => {
				throw new Error("analysis exploded");
			},
		}),
	});
	try {
		const response = await fetch(new URL("/api/analyze", failing.url), {
			method: "QUERY",
			body: JSON.stringify({ fen: START, engine: "minimax", budgetMs: 100 }),
		});

		expect(response.status).toBe(500);
		expect(await errorOf(response)).toMatch(/exploded/);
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
		});
		expect(added.status).toBe(201);
		const { check } = (await added.json()) as { check: { id: number } };
		expect(check).toEqual({
			id: expect.any(Number),
			kind: "chosen-move",
			move: "Ra8#",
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

	test("evaluation and mate checks are kept with their moves read, and an empty list names the root", async () => {
		await tactics();
		const path = "/api/suites/Tactics/exemplars/1/checks";
		const bound = await send("POST", path, {
			kind: "evaluation",
			moves: [],
			bound: "at-least",
			centipawns: 400,
		});
		expect(bound.status).toBe(201);
		expect(await bound.json()).toEqual({
			check: {
				id: expect.any(Number),
				kind: "evaluation",
				moves: [],
				bound: "at-least",
				centipawns: 400,
			},
		});
		const mate = await send("POST", path, {
			kind: "mate",
			moves: ["e4"],
			side: "w",
		});
		expect(mate.status).toBe(201);
		const listed = (await (
			await send("GET", "/api/suites/Tactics")
		).json()) as {
			suite: { exemplars: { checks: unknown[] }[] };
		};
		expect(listed.suite.exemplars[0]?.checks).toEqual([
			expect.objectContaining({ kind: "evaluation", centipawns: 400 }),
			expect.objectContaining({ kind: "mate", moves: ["e4"], side: "w" }),
		]);
		const far = await send("POST", path, {
			kind: "evaluation",
			moves: [],
			bound: "at-least",
			centipawns: 50_000,
		});
		expect(far.status).toBe(400);
	});

	test("an illegal check is a 400, a duplicate a 409, a missing exemplar a 404", async () => {
		await tactics();
		const path = "/api/suites/Tactics/exemplars/1/checks";
		const illegal = await send("POST", path, {
			kind: "variation",
			moves: ["e4", "e4"],
		});
		expect(illegal.status).toBe(400);
		expect(await errorOf(illegal)).toMatch(/move 2/);
		const check = { kind: "variation", moves: ["e4"] };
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
		});
		const { check } = (await added.json()) as { check: { id: number } };
		const replaced = await send("PATCH", `${path}/${check.id}`, {
			kind: "chosen-move",
			move: "d4",
		});
		expect(replaced.status).toBe(200);
		expect(await replaced.json()).toEqual({
			check: {
				id: check.id,
				kind: "chosen-move",
				move: "d4",
			},
		});
		const illegal = await send("PATCH", `${path}/${check.id}`, {
			kind: "chosen-move",
			move: "e5",
		});
		expect(illegal.status).toBe(400);
		const missing = await send("PATCH", `${path}/999`, {
			kind: "chosen-move",
			move: "d4",
		});
		expect(missing.status).toBe(404);
	});

	test("DELETE .../checks/:id removes the check", async () => {
		await tactics();
		const added = await send("POST", "/api/suites/Tactics/exemplars/1/checks", {
			kind: "variation",
			moves: ["e4"],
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

const RULE = {
	kind: "rule",
	prerequisites: [{ kind: "is-root" }],
	actions: [{ kind: "expand" }],
};
const EMPTY = { rules: [], patterns: [], knowledgeSources: [] };

describe("engines", () => {
	test("GET /api/engines lists the starter engines at first, with their component counts", async () => {
		const response = await send("GET", "/api/engines");
		expect(response.status).toBe(200);
		const size = (e: typeof MINIMAX) =>
			e.rules.length + e.patterns.length + e.knowledgeSources.length;
		expect(await response.json()).toEqual({
			engines: [
				{ name: "minimax", componentCount: size(MINIMAX) },
				{ name: "paradise", componentCount: size(PARADISE) },
			],
		});
	});

	test("POST /api/engines creates an engine with no components under a trimmed name", async () => {
		const response = await send("POST", "/api/engines", { name: " ab " });
		expect(response.status).toBe(201);
		expect(await response.json()).toEqual({
			engine: { name: "ab", ...EMPTY },
		});
		const again = await send("POST", "/api/engines", { name: "ab" });
		expect(again.status).toBe(409);
		expect(await errorOf(again)).toBe("an engine named ab already exists");
		const blank = await send("POST", "/api/engines", { name: " " });
		expect(blank.status).toBe(400);
	});

	test(`creating an engine past ${MAX_ENGINES} is a 400`, async () => {
		for (let i = 2; i < MAX_ENGINES; i++) {
			await send("POST", "/api/engines", { name: `e${i}` });
		}
		const response = await send("POST", "/api/engines", { name: "more" });
		expect(response.status).toBe(400);
	});

	test("GET /api/engines/:name gives back its rules, patterns and knowledge sources", async () => {
		const response = await send("GET", "/api/engines/minimax");
		expect(await response.json()).toEqual({
			engine: { name: "minimax", ...MINIMAX },
		});
		expect((await send("GET", "/api/engines/nope")).status).toBe(404);
	});

	test("PATCH /api/engines/:name sets the parts it is given and renames it", async () => {
		await send("POST", "/api/engines", { name: "ab" });
		const set = await send("PATCH", "/api/engines/ab", {
			rules: [RULE],
		});
		expect(set.status).toBe(200);
		expect(await set.json()).toEqual({
			engine: { name: "ab", ...EMPTY, rules: [RULE] },
		});
		const renamed = await send("PATCH", "/api/engines/ab", { name: "ab2" });
		expect(await renamed.json()).toEqual({
			engine: { name: "ab2", ...EMPTY, rules: [RULE] },
		});
		expect((await send("GET", "/api/engines/ab")).status).toBe(404);
	});

	test("PATCH refuses bad components, a taken name, an empty change, and a missing engine", async () => {
		await send("POST", "/api/engines", { name: "ab" });
		const bad = await send("PATCH", "/api/engines/ab", {
			rules: [{ ...RULE, actions: [] }],
		});
		expect(bad.status).toBe(400);
		expect(await errorOf(bad)).toMatch(/rule 1/);
		const taken = await send("PATCH", "/api/engines/ab", { name: "minimax" });
		expect(taken.status).toBe(409);
		expect((await send("PATCH", "/api/engines/ab", {})).status).toBe(400);
		expect(
			(await send("PATCH", "/api/engines/nope", { rules: [] })).status,
		).toBe(404);
	});

	test("PATCH refuses to leave a rule naming a knowledge source that is gone", async () => {
		const gone = await send("PATCH", "/api/engines/paradise", {
			knowledgeSources: [],
		});
		expect(gone.status).toBe(400);
		expect(await errorOf(gone)).toMatch(/no knowledge source is named/);
	});

	test("DELETE /api/engines/:name deletes it", async () => {
		expect((await send("DELETE", "/api/engines/paradise")).status).toBe(204);
		expect((await send("DELETE", "/api/engines/minimax")).status).toBe(204);
		expect(await (await send("GET", "/api/engines")).json()).toEqual({
			engines: [],
		});
		expect((await send("DELETE", "/api/engines/minimax")).status).toBe(404);
	});

	test("an edited engine analyzes with its new components", async () => {
		await send("PATCH", "/api/engines/minimax", { rules: [RULE] });
		const body = (await (
			await query({ fen: START, engine: "minimax", budgetMs: 5000 })
		).json()) as Analysis;
		expect(body.root.children).toHaveLength(20);
		expect(body.chosenMove).toBeNull();
	});

	test("PUT on an engine is a 405", async () => {
		const response = await send("PUT", "/api/engines/minimax");
		expect(response.status).toBe(405);
		expect(response.headers.get("allow")).toBe("GET, PATCH, DELETE");
	});
});
