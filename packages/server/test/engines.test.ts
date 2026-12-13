import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { MINIMAX, PARADISE } from "@chessalyzer/core";
import { describe, expect, test } from "vitest";
import { MAX_ENGINES, openEngineStore } from "../src/engines.ts";

const RULE = {
	kind: "rule",
	prerequisites: [{ kind: "is-root" }],
	actions: [{ kind: "expand" }],
} as const;
const EMPTY = { rules: [], patterns: [], knowledgeSources: [] };

const size = (e: typeof MINIMAX) =>
	e.rules.length + e.patterns.length + e.knowledgeSources.length;

function withFile(run: (path: string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "engines-"));
	try {
		run(join(dir, "db.sqlite"));
	} finally {
		rmSync(dir, { recursive: true });
	}
}

describe("engine store", () => {
	test("a new store has minimax and paradise to start from", () => {
		const store = openEngineStore(":memory:");
		expect(store.list()).toEqual([
			{ name: "minimax", componentCount: size(MINIMAX) },
			{ name: "paradise", componentCount: size(PARADISE) },
		]);
		expect(store.get("minimax")).toEqual({ ...MINIMAX, name: "minimax" });
		expect(store.get("paradise")).toEqual({ ...PARADISE, name: "paradise" });
	});

	test("a starter engine is not given back once deleted", () => {
		withFile((path) => {
			const first = openEngineStore(path);
			first.remove("minimax");
			first.remove("paradise");
			first.close();
			const again = openEngineStore(path);
			expect(again.list()).toEqual([]);
			again.close();
		});
	});

	test("a database from before patterns keeps its engines, reads their bare list of rules, and gets paradise but not minimax back", () => {
		withFile((path) => {
			const old = new DatabaseSync(path);
			old.exec(
				"CREATE TABLE engines (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, components TEXT NOT NULL)",
			);
			old
				.prepare("INSERT INTO engines (name, components) VALUES (?, ?)")
				.run("mine", JSON.stringify([RULE]));
			old.close();
			const store = openEngineStore(path);
			expect(store.list().map((e) => e.name)).toEqual(["mine", "paradise"]);
			expect(store.get("mine")).toEqual({
				...EMPTY,
				rules: [RULE],
				name: "mine",
			});
			store.close();
		});
	});

	test("creates an engine with no components, refusing a name already taken", () => {
		const store = openEngineStore(":memory:");
		expect(store.create("ab")).toEqual({ ok: true });
		expect(store.get("ab")).toEqual({ ...EMPTY, name: "ab" });
		expect(store.create("ab")).toEqual({ ok: false, reason: "exists" });
	});

	test(`refuses more than ${MAX_ENGINES} engines`, () => {
		const store = openEngineStore(":memory:");
		for (let i = 2; i < MAX_ENGINES; i++) store.create(`e${i}`);
		expect(store.create("one more")).toEqual({ ok: false, reason: "full" });
	});

	test("changes an engine's components and name", () => {
		const store = openEngineStore(":memory:");
		store.create("ab");
		expect(store.edit("ab", { engine: { ...EMPTY, rules: [RULE] } })).toEqual({
			ok: true,
		});
		expect(store.edit("ab", { name: "ab2" })).toEqual({ ok: true });
		expect(store.get("ab")).toBeUndefined();
		expect(store.get("ab2")?.rules).toEqual([RULE]);
		expect(store.list().map((e) => e.name)).toEqual([
			"ab2",
			"minimax",
			"paradise",
		]);
	});

	test("refuses to rename onto another engine, or to change one that is not there", () => {
		const store = openEngineStore(":memory:");
		store.create("ab");
		expect(store.edit("ab", { name: "minimax" })).toEqual({
			ok: false,
			reason: "exists",
		});
		expect(store.edit("nope", { engine: EMPTY })).toEqual({
			ok: false,
			reason: "no-engine",
		});
		expect(store.remove("nope")).toEqual({ ok: false, reason: "no-engine" });
	});
});
