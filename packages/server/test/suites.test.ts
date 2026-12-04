import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Position, parsePosition } from "@chessalyzer/core";
import { describe, expect, test } from "vitest";
import {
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
});
