import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
	type Check,
	legalMoves,
	type Position,
	parsePosition,
	play,
} from "@chessalyzer/core";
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
const AFTER_D4 = position(
	"rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq d3 0 1",
);

const E4: Check = { kind: "variation", moves: ["e4"] };
const CHOOSES_E4: Check = { kind: "chosen-move", move: "e4" };

function store(): SuiteStore {
	return openSuiteStore(":memory:");
}

/** A store holding the suite Tactics, whose exemplar 1 is the start position. */
function withExemplar(): SuiteStore {
	const suites = store();
	suites.create("Tactics");
	suites.addExemplar("Tactics", START);
	return suites;
}

async function inTempDir(work: (dir: string) => void): Promise<void> {
	const dir = await mkdtemp(join(tmpdir(), "chessalyzer-"));
	try {
		work(dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

describe("suites", () => {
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

	test(`refuses a suite past ${MAX_SUITES}`, () => {
		const suites = store();
		for (let i = 0; i < MAX_SUITES; i++) suites.create(`Suite ${i}`);
		expect(suites.create("One more")).toEqual({ ok: false, reason: "full" });
	});

	test("getting a suite that does not exist gives undefined", () => {
		expect(store().get("Nope")).toBeUndefined();
	});

	test("renames a suite, keeping its exemplars and their numbers", () => {
		const suites = withExemplar();
		expect(suites.rename("Tactics", "Combinations")).toEqual({ ok: true });
		expect(suites.get("Tactics")).toBeUndefined();
		expect(suites.get("Combinations")?.exemplars.map((e) => e.number)).toEqual([
			1,
		]);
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

	test("deletes a suite and its exemplars and checks, so the name is free again and numbering restarts", () => {
		const suites = withExemplar();
		suites.addCheck("Tactics", 1, E4);
		expect(suites.remove("Tactics")).toEqual({ ok: true });
		expect(suites.list()).toEqual([]);
		suites.create("Tactics");
		expect(suites.addExemplar("Tactics", START)).toMatchObject({ number: 1 });
		expect(suites.get("Tactics")?.exemplars[0]?.checks).toEqual([]);
		expect(suites.remove("Nope")).toEqual({ ok: false, reason: "no-suite" });
	});

	test("keeps suites across reopening the same file", async () => {
		await inTempDir((dir) => {
			const file = join(dir, "suites.sqlite");
			const first = openSuiteStore(file);
			first.create("Tactics");
			first.addExemplar("Tactics", START);
			first.close();
			const second = openSuiteStore(file);
			expect(second.list()).toEqual([{ name: "Tactics", exemplarCount: 1 }]);
			expect(second.addExemplar("Tactics", AFTER_E4)).toMatchObject({
				number: 2,
			});
			second.close();
		});
	});
});

describe("exemplars", () => {
	test("adding one answers with its number and the suite's new count", () => {
		const suites = store();
		suites.create("Tactics");
		expect(suites.addExemplar("Tactics", START)).toEqual({
			ok: true,
			number: 1,
			suite: { name: "Tactics", exemplarCount: 1 },
		});
		expect(suites.addExemplar("Tactics", AFTER_E4)).toEqual({
			ok: true,
			number: 2,
			suite: { name: "Tactics", exemplarCount: 2 },
		});
	});

	test("each suite numbers its own exemplars", () => {
		const suites = withExemplar();
		suites.create("Endgames");
		expect(suites.addExemplar("Endgames", START)).toMatchObject({ number: 1 });
	});

	test("a number is never given twice in a suite, even after its exemplar is removed", () => {
		const suites = withExemplar();
		suites.addExemplar("Tactics", AFTER_E4);
		suites.removeExemplar("Tactics", 2);
		expect(suites.addExemplar("Tactics", AFTER_D4)).toMatchObject({
			number: 3,
		});
		expect(suites.get("Tactics")?.exemplars.map((e) => e.number)).toEqual([
			1, 3,
		]);
	});

	test("a suite lists its exemplars by number, with their descriptions and checks", () => {
		const suites = store();
		suites.create("Tactics");
		suites.addExemplar("Tactics", AFTER_E4, "King's pawn");
		suites.addExemplar("Tactics", START);
		expect(suites.get("Tactics")).toEqual({
			name: "Tactics",
			exemplars: [
				{
					number: 1,
					position: AFTER_E4,
					description: "King's pawn",
					checks: [],
				},
				{ number: 2, position: START, description: null, checks: [] },
			],
		});
	});

	test("gets one exemplar by number, or says which part is missing", () => {
		const suites = withExemplar();
		expect(suites.getExemplar("Tactics", 1)).toEqual({
			ok: true,
			exemplar: { number: 1, position: START, description: null, checks: [] },
		});
		expect(suites.getExemplar("Tactics", 2)).toEqual({
			ok: false,
			reason: "no-exemplar",
		});
		expect(suites.getExemplar("Nope", 1)).toEqual({
			ok: false,
			reason: "no-suite",
		});
	});

	test("refuses one for a suite that does not exist", () => {
		expect(store().addExemplar("Nope", START)).toEqual({
			ok: false,
			reason: "no-suite",
		});
	});

	test("refuses a position already in the suite, but not one in another suite", () => {
		const suites = withExemplar();
		suites.create("Endgames");
		expect(suites.addExemplar("Tactics", START)).toEqual({
			ok: false,
			reason: "duplicate",
		});
		expect(suites.addExemplar("Endgames", START).ok).toBe(true);
	});

	test("counts the clocks as part of the position, since they decide draws", () => {
		const suites = withExemplar();
		const laterClock = position(
			"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 4 3",
		);
		expect(suites.addExemplar("Tactics", laterClock).ok).toBe(true);
	});

	test(`refuses one past ${MAX_EXEMPLARS_PER_SUITE} in one suite`, () => {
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

	test("sets and clears a description", () => {
		const suites = withExemplar();
		expect(
			suites.editExemplar("Tactics", 1, { description: "Opening" }),
		).toEqual({ ok: true });
		expect(suites.get("Tactics")?.exemplars[0]?.description).toBe("Opening");
		suites.editExemplar("Tactics", 1, { description: null });
		expect(suites.get("Tactics")?.exemplars[0]?.description).toBeNull();
	});

	test("changes the position, keeping the number, description and checks as they were", () => {
		const suites = withExemplar();
		suites.editExemplar("Tactics", 1, { description: "Opening" });
		suites.addCheck("Tactics", 1, E4);
		expect(suites.editExemplar("Tactics", 1, { position: AFTER_E4 })).toEqual({
			ok: true,
		});
		expect(suites.get("Tactics")?.exemplars).toEqual([
			{
				number: 1,
				position: AFTER_E4,
				description: "Opening",
				checks: [{ id: expect.any(Number), check: E4 }],
			},
		]);
	});

	test("refuses to change a position to one another exemplar in the suite has, but not to its own", () => {
		const suites = withExemplar();
		suites.addExemplar("Tactics", AFTER_E4);
		expect(suites.editExemplar("Tactics", 1, { position: AFTER_E4 })).toEqual({
			ok: false,
			reason: "duplicate",
		});
		expect(suites.editExemplar("Tactics", 1, { position: START })).toEqual({
			ok: true,
		});
	});

	test("editing or removing one that is not there says which part is missing", () => {
		const suites = withExemplar();
		expect(suites.editExemplar("Nope", 1, { description: "x" })).toEqual({
			ok: false,
			reason: "no-suite",
		});
		expect(suites.editExemplar("Tactics", 2, { description: "x" })).toEqual({
			ok: false,
			reason: "no-exemplar",
		});
		expect(suites.removeExemplar("Nope", 1)).toEqual({
			ok: false,
			reason: "no-suite",
		});
		expect(suites.removeExemplar("Tactics", 2)).toEqual({
			ok: false,
			reason: "no-exemplar",
		});
	});

	test("removes one from its own suite only, with its checks", () => {
		const suites = withExemplar();
		suites.create("Endgames");
		suites.addExemplar("Endgames", START);
		suites.addCheck("Tactics", 1, E4);
		expect(suites.removeExemplar("Tactics", 1)).toEqual({ ok: true });
		expect(suites.get("Tactics")?.exemplars).toEqual([]);
		expect(suites.get("Endgames")?.exemplars).toHaveLength(1);
		suites.addExemplar("Tactics", START);
		expect(suites.getExemplar("Tactics", 2)).toMatchObject({
			exemplar: { checks: [] },
		});
	});
});

describe("checks", () => {
	test("are kept in the order added, each with its own id", () => {
		const suites = withExemplar();
		const first = suites.addCheck("Tactics", 1, E4);
		const second = suites.addCheck("Tactics", 1, CHOOSES_E4);
		if (!first.ok || !second.ok) throw new Error("refused");
		expect(first.id).not.toBe(second.id);
		expect(suites.get("Tactics")?.exemplars[0]?.checks).toEqual([
			{ id: first.id, check: E4 },
			{ id: second.id, check: CHOOSES_E4 },
		]);
	});

	test("refuses one the exemplar already has, or one for an exemplar that is not there", () => {
		const suites = withExemplar();
		suites.addCheck("Tactics", 1, E4);
		expect(suites.addCheck("Tactics", 1, { ...E4 })).toEqual({
			ok: false,
			reason: "duplicate",
		});
		expect(suites.addCheck("Tactics", 2, E4)).toEqual({
			ok: false,
			reason: "no-exemplar",
		});
		expect(suites.addCheck("Nope", 1, E4)).toEqual({
			ok: false,
			reason: "no-suite",
		});
	});

	test(`refuses one past ${MAX_CHECKS_PER_EXEMPLAR} on one exemplar`, () => {
		const suites = withExemplar();
		const lines = legalMoves(START).flatMap((first) =>
			legalMoves(play(START, first)).map((reply) => [first, reply]),
		);
		for (const moves of lines.slice(0, MAX_CHECKS_PER_EXEMPLAR)) {
			const added = suites.addCheck("Tactics", 1, { kind: "variation", moves });
			if (!added.ok) throw new Error(`check ${moves.join(" ")} refused`);
		}
		expect(suites.addCheck("Tactics", 1, CHOOSES_E4)).toEqual({
			ok: false,
			reason: "full",
		});
	});

	test("replaces one in place, keeping its id and place", () => {
		const suites = withExemplar();
		const first = suites.addCheck("Tactics", 1, E4);
		const second = suites.addCheck("Tactics", 1, CHOOSES_E4);
		if (!first.ok || !second.ok) throw new Error("refused");
		const changed: Check = { ...E4, moves: ["d4"] };
		expect(suites.replaceCheck("Tactics", 1, first.id, changed)).toEqual({
			ok: true,
		});
		expect(suites.get("Tactics")?.exemplars[0]?.checks).toEqual([
			{ id: first.id, check: changed },
			{ id: second.id, check: CHOOSES_E4 },
		]);
	});

	test("replacing refuses a check the exemplar already has elsewhere, but not the same check again", () => {
		const suites = withExemplar();
		const first = suites.addCheck("Tactics", 1, E4);
		suites.addCheck("Tactics", 1, CHOOSES_E4);
		if (!first.ok) throw new Error("refused");
		expect(suites.replaceCheck("Tactics", 1, first.id, CHOOSES_E4)).toEqual({
			ok: false,
			reason: "duplicate",
		});
		expect(suites.replaceCheck("Tactics", 1, first.id, E4)).toEqual({
			ok: true,
		});
		expect(suites.replaceCheck("Tactics", 1, 999, E4)).toEqual({
			ok: false,
			reason: "no-check",
		});
	});

	test("removes one by id, only from its own exemplar", () => {
		const suites = withExemplar();
		const added = suites.addCheck("Tactics", 1, E4);
		if (!added.ok) throw new Error("refused");
		suites.addExemplar("Tactics", AFTER_E4);
		expect(suites.removeCheck("Tactics", 2, added.id)).toEqual({
			ok: false,
			reason: "no-check",
		});
		expect(suites.removeCheck("Tactics", 1, added.id)).toEqual({ ok: true });
		expect(suites.get("Tactics")?.exemplars[0]?.checks).toEqual([]);
		expect(suites.removeCheck("Tactics", 1, added.id)).toEqual({
			ok: false,
			reason: "no-check",
		});
	});
});

describe("older files", () => {
	test("a file made before descriptions and numbers gets both, numbering each suite's exemplars in the order they were added", async () => {
		await inTempDir((dir) => {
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
				INSERT INTO suites (id, name) VALUES (1, 'Tactics'), (2, 'Endgames');
			`);
			const insert = old.prepare(
				"INSERT INTO exemplars (suite_id, fen) VALUES (?, ?)",
			);
			insert.run(1, START);
			insert.run(2, START);
			insert.run(1, AFTER_E4);
			old.close();

			const suites = openSuiteStore(file);
			expect(suites.get("Tactics")?.exemplars).toEqual([
				{ number: 1, position: START, description: null, checks: [] },
				{ number: 2, position: AFTER_E4, description: null, checks: [] },
			]);
			expect(suites.get("Endgames")?.exemplars.map((e) => e.number)).toEqual([
				1,
			]);
			expect(suites.addExemplar("Tactics", AFTER_D4)).toMatchObject({
				number: 3,
			});
			suites.editExemplar("Tactics", 1, { description: "Opening" });
			expect(suites.get("Tactics")?.exemplars[0]?.description).toBe("Opening");
			suites.close();
		});
	});

	test("a file made before numbers keeps them across reopening", async () => {
		await inTempDir((dir) => {
			const file = join(dir, "suites.sqlite");
			const first = openSuiteStore(file);
			first.create("Tactics");
			first.addExemplar("Tactics", START);
			first.addExemplar("Tactics", AFTER_E4);
			first.removeExemplar("Tactics", 2);
			first.close();
			const second = openSuiteStore(file);
			expect(second.addExemplar("Tactics", AFTER_D4)).toMatchObject({
				number: 3,
			});
			second.close();
		});
	});

	test("checks that named iterations lose them, and one that was the same but for its iterations goes", async () => {
		await inTempDir((dir) => {
			const file = join(dir, "suites.sqlite");
			const first = openSuiteStore(file);
			first.create("Tactics");
			first.addExemplar("Tactics", START);
			first.close();
			const old = new DatabaseSync(file);
			const insert = old.prepare(
				"INSERT INTO checks (exemplar_id, body) VALUES (1, ?)",
			);
			for (const body of [
				{ kind: "variation", moves: ["e4"], iterations: "every" },
				{ kind: "chosen-move", move: "d4", iterations: { depth: 2 } },
				{ kind: "variation", moves: ["e4"], iterations: "last" },
			]) {
				insert.run(JSON.stringify(body));
			}
			old.close();

			const suites = openSuiteStore(file);
			expect(suites.get("Tactics")?.exemplars[0]?.checks).toEqual([
				{ id: 1, check: { kind: "variation", moves: ["e4"] } },
				{ id: 2, check: { kind: "chosen-move", move: "d4" } },
			]);
			suites.close();
		});
	});
});
