import { MINIMAX } from "@chessalyzer/core";
import { describe, expect, test } from "vitest";
import {
	createEngine,
	deleteEngine,
	editEngine,
	getEngine,
	listEngines,
} from "../src/enginesClient.ts";
import type { FetchFn } from "../src/http.ts";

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
		return new Response(status === 204 ? null : JSON.stringify(body), {
			status,
		});
	};
	return { fetchFn, calls };
}

describe("engines client", () => {
	test("lists engines", async () => {
		const engines = [{ name: "minimax", componentCount: 7 }];
		const { fetchFn, calls } = stub(200, { engines });
		expect(await listEngines(fetchFn)).toEqual({ ok: true, value: engines });
		expect(calls).toEqual([
			{ url: "/api/engines", method: "GET", body: undefined },
		]);
	});

	test("creates an engine by name", async () => {
		const engine = {
			name: "ab",
			rules: [],
			patterns: [],
			knowledgeSources: [],
		};
		const { fetchFn, calls } = stub(201, { engine });
		expect(await createEngine("ab", fetchFn)).toEqual({
			ok: true,
			value: engine,
		});
		expect(calls[0]).toEqual({
			url: "/api/engines",
			method: "POST",
			body: { name: "ab" },
		});
	});

	test("gets an engine, its name escaped in the path", async () => {
		const engine = { name: "a/b", ...MINIMAX };
		const { fetchFn, calls } = stub(200, { engine });
		expect(await getEngine("a/b", fetchFn)).toEqual({
			ok: true,
			value: engine,
		});
		expect(calls[0]?.url).toBe("/api/engines/a%2Fb");
	});

	test("PATCHes a change and gives back the engine", async () => {
		const engine = { name: "ab2", ...MINIMAX };
		const { fetchFn, calls } = stub(200, { engine });
		expect(
			await editEngine("ab", { name: "ab2", rules: MINIMAX.rules }, fetchFn),
		).toEqual({ ok: true, value: engine });
		expect(calls[0]).toEqual({
			url: "/api/engines/ab",
			method: "PATCH",
			body: { name: "ab2", rules: MINIMAX.rules },
		});
	});

	test("deletes an engine", async () => {
		const { fetchFn, calls } = stub(204, null);
		expect(await deleteEngine("ab", fetchFn)).toEqual({
			ok: true,
			value: undefined,
		});
		expect(calls[0]?.method).toBe("DELETE");
	});

	test("passes on the server's message", async () => {
		const { fetchFn } = stub(409, {
			error: "an engine named ab already exists",
		});
		expect(await createEngine("ab", fetchFn)).toEqual({
			ok: false,
			message: "an engine named ab already exists",
		});
	});
});
