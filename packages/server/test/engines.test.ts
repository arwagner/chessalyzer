import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MINIMAX } from "@chessalyzer/core";
import { describe, expect, test } from "vitest";
import { MAX_ENGINES, openEngineStore } from "../src/engines.ts";

const RULE = {
	kind: "rule",
	prerequisites: [{ kind: "is-root" }],
	actions: [{ kind: "expand" }],
} as const;

describe("engine store", () => {
	test("a new store has minimax to start from", () => {
		const store = openEngineStore(":memory:");
		expect(store.list()).toEqual([
			{ name: "minimax", componentCount: MINIMAX.length },
		]);
		expect(store.get("minimax")?.components).toEqual(MINIMAX);
	});

	test("minimax is not given back once deleted", () => {
		const dir = mkdtempSync(join(tmpdir(), "engines-"));
		try {
			const path = join(dir, "db.sqlite");
			const first = openEngineStore(path);
			first.remove("minimax");
			first.close();
			const again = openEngineStore(path);
			expect(again.list()).toEqual([]);
			again.close();
		} finally {
			rmSync(dir, { recursive: true });
		}
	});

	test("creates an engine with no components, refusing a name already taken", () => {
		const store = openEngineStore(":memory:");
		expect(store.create("ab")).toEqual({ ok: true });
		expect(store.get("ab")).toEqual({ name: "ab", components: [] });
		expect(store.create("ab")).toEqual({ ok: false, reason: "exists" });
	});

	test(`refuses more than ${MAX_ENGINES} engines`, () => {
		const store = openEngineStore(":memory:");
		for (let i = 1; i < MAX_ENGINES; i++) store.create(`e${i}`);
		expect(store.create("one more")).toEqual({ ok: false, reason: "full" });
	});

	test("changes an engine's components and name", () => {
		const store = openEngineStore(":memory:");
		store.create("ab");
		expect(store.edit("ab", { components: [RULE] })).toEqual({ ok: true });
		expect(store.edit("ab", { name: "ab2" })).toEqual({ ok: true });
		expect(store.get("ab")).toBeUndefined();
		expect(store.get("ab2")?.components).toEqual([RULE]);
		expect(store.list().map((e) => e.name)).toEqual(["ab2", "minimax"]);
	});

	test("refuses to rename onto another engine, or to change one that is not there", () => {
		const store = openEngineStore(":memory:");
		store.create("ab");
		expect(store.edit("ab", { name: "minimax" })).toEqual({
			ok: false,
			reason: "exists",
		});
		expect(store.edit("nope", { components: [] })).toEqual({
			ok: false,
			reason: "no-engine",
		});
		expect(store.remove("nope")).toEqual({ ok: false, reason: "no-engine" });
	});
});
