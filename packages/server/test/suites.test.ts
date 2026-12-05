import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Check, type Position, parsePosition } from "@chessalyzer/core";
import { describe, expect, test } from "vitest";
import {
	MAX_CHECKS_PER_EXEMPLAR,
	MAX_EXEMPLARS_PER_SUITE,
	MAX_SUITES,
	openSuiteStore,
	type SuiteStore,
} from "../src/suites.ts";

function position(fen: string): Position {
	const parsed = parsePosition(fen);
	if (!parsed.ok) throw new Error(parsed.error);
	return parsed.position;
}

const START = position(
	"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
);
const AFTER_E4 = position(
	"rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1",
);

function store(): SuiteStore {
	return openSuiteStore(":memory:");
}

describe("suite store", () => {
	test("starts with no suites", () => {
		expect(store().list()).toEqual([]);
	});

	test("lists created suites by name with their exemplar counts", () => {
		const suites = store();
		expect(suites.create("Tactics")).toEqual({ ok: true });
		expect(suites.create("Endgames")).toEqual({ ok: true });
		suites.addExemplar("Tactics", START);
		expect(suites.list()).toEqual([
			{ name: "Endgames", exemplarCount: 0 },
			{ name: "Tactics", exemplarCount: 1 },
		]);
	});

	test("refuses a second suite with the same name", () => {
		const suites = store();
		suites.create("Tactics");
		expect(suites.create("Tactics")).toEqual({ ok: false, reason: "exists" });
		expect(suites.list()).toHaveLength(1);
	});

	test("adding an exemplar answers with the suite's new count", () => {
		const suites = store();
		suites.create("Tactics");
		expect(suites.addExemplar("Tactics", START)).toEqual({
			ok: true,
			suite: { name: "Tactics", exemplarCount: 1 },
		});
		expect(suites.addExemplar("Tactics", AFTER_E4)).toEqual({
			ok: true,
			suite: { name: "Tactics", exemplarCount: 2 },
		});
	});

	test("refuses an exemplar for a suite that does not exist", () => {
		expect(store().addExemplar("Nope", START)).toEqual({
			ok: false,
			reason: "no-suite",
		});
	});

	test("refuses a position already in the suite, but not one in another suite", () => {
		const suites = store();
		suites.create("Tactics");
		suites.create("Endgames");
		suites.addExemplar("Tactics", START);
		expect(suites.addExemplar("Tactics", START)).toEqual({
			ok: false,
			reason: "duplicate",
		});
		expect(suites.addExemplar("Endgames", START).ok).toBe(true);
	});

	test("counts the clocks as part of the position, since they decide draws", () => {
		const suites = store();
		suites.create("Tactics");
		suites.addExemplar("Tactics", START);
		const laterClock = position(
			"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 4 3",
		);
		expect(suites.addExemplar("Tactics", laterClock).ok).toBe(true);
	});

	test(`refuses a suite past ${MAX_SUITES}`, () => {
		const suites = store();
		for (let i = 0; i < MAX_SUITES; i++) suites.create(`Suite ${i}`);
		expect(suites.create("One more")).toEqual({ ok: false, reason: "full" });
	});

	test(`refuses an exemplar past ${MAX_EXEMPLARS_PER_SUITE} in one suite`, () => {
		const suites = store();
		suites.create("Big");
		// Distinct positions only by their move counters, which is enough to be different exemplars. They
		// start at move 2 so the start position is still new when the suite is full.
		for (let i = 2; i <= MAX_EXEMPLARS_PER_SUITE + 1; i++) {
			const added = suites.addExemplar(
				"Big",
				position(`rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 ${i}`),
			);
			if (!added.ok) throw new Error(`exemplar ${i} refused: ${added.reason}`);
		}
		expect(suites.addExemplar("Big", START)).toEqual({
			ok: false,
			reason: "full",
		});
	});

	test("keeps suites across reopening the same file", async () => {
		const dir = await mkdtemp(join(tmpdir(), "chessalyzer-"));
		try {
			const file = join(dir, "suites.sqlite");
			const first = openSuiteStore(file);
			first.create("Tactics");
			first.addExemplar("Tactics", START);
			first.close();
			const second = openSuiteStore(file);
			expect(second.list()).toEqual([{ name: "Tactics", exemplarCount: 1 }]);
			second.close();
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	test("gets a suite with its exemplars in the order they were added, with their descriptions", () => {
		const suites = store();
		suites.create("Tactics");
		suites.addExemplar("Tactics", AFTER_E4, "King's pawn");
		suites.addExemplar("Tactics", START);
		expect(suites.get("Tactics")).toEqual({
			name: "Tactics",
			exemplars: [
				{ position: AFTER_E4, description: "King's pawn", checks: [] },
				{ position: START, description: null, checks: [] },
			],
		});
	});

	test("getting a suite that does not exist gives undefined", () => {
		expect(store().get("Nope")).toBeUndefined();
	});

	test("renames a suite, keeping its exemplars", () => {
		const suites = store();
		suites.create("Tactics");
		suites.addExemplar("Tactics", START);
		expect(suites.rename("Tactics", "Combinations")).toEqual({ ok: true });
		expect(suites.get("Tactics")).toBeUndefined();
		expect(suites.get("Combinations")?.exemplars).toHaveLength(1);
	});

	test("renaming a suite to its own name is allowed", () => {
		const suites = store();
		suites.create("Tactics");
		expect(suites.rename("Tactics", "Tactics")).toEqual({ ok: true });
	});

	test("refuses to rename onto another suite's name, or a suite that does not exist", () => {
		const suites = store();
		suites.create("Tactics");
		suites.create("Endgames");
		expect(suites.rename("Tactics", "Endgames")).toEqual({
			ok: false,
			reason: "exists",
		});
		expect(suites.rename("Nope", "Other")).toEqual({
			ok: false,
			reason: "no-suite",
		});
	});

	test("deletes a suite and its exemplars, so the name and positions are free again", () => {
		const suites = store();
		suites.create("Tactics");
		suites.addExemplar("Tactics", START);
		expect(suites.remove("Tactics")).toEqual({ ok: true });
		expect(suites.list()).toEqual([]);
		suites.create("Tactics");
		expect(suites.get("Tactics")?.exemplars).toEqual([]);
		expect(suites.remove("Nope")).toEqual({ ok: false, reason: "no-suite" });
	});

	test("sets and clears an exemplar's description", () => {
		const suites = store();
		suites.create("Tactics");
		suites.addExemplar("Tactics", START);
		expect(suites.describeExemplar("Tactics", START, "Opening")).toEqual({
			ok: true,
		});
		expect(suites.get("Tactics")?.exemplars).toEqual([
			{ position: START, description: "Opening", checks: [] },
		]);
		suites.describeExemplar("Tactics", START, null);
		expect(suites.get("Tactics")?.exemplars).toEqual([
			{ position: START, description: null, checks: [] },
		]);
	});

	test("describing or removing an exemplar that is not there says which part is missing", () => {
		const suites = store();
		suites.create("Tactics");
		expect(suites.describeExemplar("Nope", START, "x")).toEqual({
			ok: false,
			reason: "no-suite",
		});
		expect(suites.describeExemplar("Tactics", START, "x")).toEqual({
			ok: false,
			reason: "no-exemplar",
		});
		expect(suites.removeExemplar("Nope", START)).toEqual({
			ok: false,
			reason: "no-suite",
		});
		expect(suites.removeExemplar("Tactics", START)).toEqual({
			ok: false,
			reason: "no-exemplar",
		});
	});

	test("removes an exemplar from one suite only", () => {
		const suites = store();
		suites.create("Tactics");
		suites.create("Endgames");
		suites.addExemplar("Tactics", START);
		suites.addExemplar("Tactics", AFTER_E4);
		suites.addExemplar("Endgames", START);
		expect(suites.removeExemplar("Tactics", START)).toEqual({ ok: true });
		expect(suites.get("Tactics")?.exemplars).toEqual([
			{ position: AFTER_E4, description: null, checks: [] },
		]);
		expect(suites.get("Endgames")?.exemplars).toHaveLength(1);
	});

	test("opens a file made before exemplars had descriptions, keeping what it holds", async () => {
		const dir = await mkdtemp(join(tmpdir(), "chessalyzer-"));
		try {
			const file = join(dir, "suites.sqlite");
			const old = new DatabaseSync(file);
			old.exec(`
				CREATE TABLE suites (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
				CREATE TABLE exemplars (
					id INTEGER PRIMARY KEY,
					suite_id INTEGER NOT NULL REFERENCES suites (id),
					fen TEXT NOT NULL,
					UNIQUE (suite_id, fen)
				);
				INSERT INTO suites (id, name) VALUES (1, 'Tactics');
			`);
			old
				.prepare("INSERT INTO exemplars (suite_id, fen) VALUES (1, ?)")
				.run(START);
			old.close();
			const suites = openSuiteStore(file);
			expect(suites.get("Tactics")?.exemplars).toEqual([
				{ position: START, description: null, checks: [] },
			]);
			suites.describeExemplar("Tactics", START, "Opening");
			expect(suites.get("Tactics")?.exemplars[0]?.description).toBe("Opening");
			suites.close();
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	const E4: Check = { kind: "variation", moves: ["e4"], iterations: "every" };
	const CHOOSES_E4: Check = {
		kind: "chosen-move",
		move: "e4",
		iterations: { depth: 2 },
	};

	function withExemplar(): SuiteStore {
		const suites = store();
		suites.create("Tactics");
		suites.addExemplar("Tactics", START);
		return suites;
	}

	test("adds checks to an exemplar, kept in the order added, each with its own id", () => {
		const suites = withExemplar();
		const first = suites.addCheck("Tactics", START, E4);
		const second = suites.addCheck("Tactics", START, CHOOSES_E4);
		if (!first.ok || !second.ok) throw new Error("refused");
		expect(first.id).not.toBe(second.id);
		expect(suites.get("Tactics")?.exemplars[0]?.checks).toEqual([
			{ id: first.id, check: E4 },
			{ id: second.id, check: CHOOSES_E4 },
		]);
	});

	test("refuses a check the exemplar already has, or one for an exemplar that is not there", () => {
		const suites = withExemplar();
		suites.addCheck("Tactics", START, E4);
		expect(suites.addCheck("Tactics", START, { ...E4 })).toEqual({
			ok: false,
			reason: "duplicate",
		});
		expect(suites.addCheck("Tactics", AFTER_E4, E4)).toEqual({
			ok: false,
			reason: "no-exemplar",
		});
		expect(suites.addCheck("Nope", START, E4)).toEqual({
			ok: false,
			reason: "no-suite",
		});
	});

	test(`refuses a check past ${MAX_CHECKS_PER_EXEMPLAR} on one exemplar`, () => {
		const suites = withExemplar();
		for (let depth = 0; depth < MAX_CHECKS_PER_EXEMPLAR; depth++) {
			const added = suites.addCheck("Tactics", START, {
				...E4,
				iterations: { depth },
			});
			if (!added.ok) throw new Error(`check ${depth} refused`);
		}
		expect(suites.addCheck("Tactics", START, CHOOSES_E4)).toEqual({
			ok: false,
			reason: "full",
		});
	});

	test("removes a check by id, only from its own exemplar", () => {
		const suites = withExemplar();
		const added = suites.addCheck("Tactics", START, E4);
		if (!added.ok) throw new Error("refused");
		suites.addExemplar("Tactics", AFTER_E4);
		expect(suites.removeCheck("Tactics", AFTER_E4, added.id)).toEqual({
			ok: false,
			reason: "no-check",
		});
		expect(suites.removeCheck("Tactics", START, added.id)).toEqual({
			ok: true,
		});
		expect(suites.get("Tactics")?.exemplars[0]?.checks).toEqual([]);
		expect(suites.removeCheck("Tactics", START, added.id)).toEqual({
			ok: false,
			reason: "no-check",
		});
	});

	test("removing an exemplar or its suite takes its checks with it", () => {
		const suites = withExemplar();
		suites.addCheck("Tactics", START, E4);
		expect(suites.removeExemplar("Tactics", START)).toEqual({ ok: true });
		suites.addExemplar("Tactics", START);
		expect(suites.get("Tactics")?.exemplars[0]?.checks).toEqual([]);
		suites.addCheck("Tactics", START, E4);
		expect(suites.remove("Tactics")).toEqual({ ok: true });
		suites.create("Tactics");
		suites.addExemplar("Tactics", START);
		expect(suites.get("Tactics")?.exemplars[0]?.checks).toEqual([]);
	});
});
