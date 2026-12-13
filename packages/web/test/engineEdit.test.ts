import {
	type Engine,
	MINIMAX,
	NAMED_PATTERNS,
	PARADISE,
	parseEngine,
} from "@chessalyzer/core";
import { describe, expect, test } from "vitest";
import {
	addNamedKnowledgeSource,
	addNamedPattern,
	newKnowledgeSource,
	newPattern,
	removeKnowledgeSource,
	removePattern,
	renameKnowledgeSource,
	renamePattern,
	renameVariable,
	uniqueName,
} from "../src/engineEdit.ts";

const reads = (engine: Engine) => parseEngine(engine).ok;

describe("engine edits", () => {
	test("a unique name counts up past the names taken", () => {
		expect(uniqueName([], "a")).toBe("a");
		expect(uniqueName(["a", "a 2"], "a")).toBe("a 3");
	});

	test("a new pattern and knowledge source read as they are added, under free names", () => {
		const once = newKnowledgeSource(newPattern(MINIMAX));
		const twice = newKnowledgeSource(newPattern(once));
		expect(reads(twice)).toBe(true);
		expect(twice.patterns.map((p) => p.name)).toEqual([
			"new pattern",
			"new pattern 2",
		]);
	});

	test("adding a named pattern brings the knowledge sources its goals run, and their patterns", () => {
		const engine = addNamedPattern(MINIMAX, "trapped piece");
		expect(engine.patterns.map((p) => p.name)).toEqual([
			"trapped piece",
			"safe capture",
		]);
		expect(engine.knowledgeSources.map((s) => s.name)).toEqual([
			"safe capture of",
		]);
		expect(reads(engine)).toBe(true);
		// Again: a second copy, using what is already there.
		const again = addNamedPattern(engine, "trapped piece");
		expect(again.patterns.map((p) => p.name)).toEqual([
			"trapped piece",
			"safe capture",
			"trapped piece 2",
		]);
		expect(reads(again)).toBe(true);
	});

	test("adding a named knowledge source brings its patterns", () => {
		const engine = addNamedKnowledgeSource(MINIMAX, "threats");
		expect(reads(engine)).toBe(true);
		expect(engine.patterns.length).toBe(NAMED_PATTERNS.length - 1);
	});

	test("renaming a pattern or knowledge source renames every reference to it", () => {
		const engine = renameKnowledgeSource(
			renamePattern(PARADISE, "safe capture", "grab"),
			"safe capture of",
			"grab it",
		);
		expect(reads(engine)).toBe(true);
		expect(
			engine.knowledgeSources.find((s) => s.name === "grab it")?.patterns,
		).toEqual(["grab"]);
		const threats = renameKnowledgeSource(PARADISE, "threats", "tactics");
		expect(reads(threats)).toBe(true);
		expect(threats.rules[0]?.prerequisites).toContainEqual({
			kind: "knowledge-source-not-run",
			knowledgeSource: "tactics",
		});
	});

	test("removing what something still uses is refused, saying what uses it", () => {
		expect(removePattern(PARADISE, "en prise")).toEqual({
			ok: false,
			message: "en prise is used by knowledge source threats",
		});
		expect(removeKnowledgeSource(PARADISE, "safe capture of")).toEqual({
			ok: false,
			message: "safe capture of is used by pattern trapped piece",
		});
		const removed = removeKnowledgeSource(PARADISE, "safe move to");
		expect(removed.ok && reads(removed.engine)).toBe(true);
	});

	test("renaming a variable renames it in every relation, assertion, step and threat", () => {
		const pattern = NAMED_PATTERNS.find((p) => p.name === "en prise");
		if (pattern === undefined) throw new Error("no en prise");
		const renamed = renameVariable(pattern, "X", "Target");
		expect(renamed.relations[0]).toEqual({
			kind: "en-prise",
			piece: "Target",
			negated: false,
		});
		expect(renamed.assertions[0]?.subject).toBe("Target");
		expect(renamed.plan?.steps[0]).toEqual({
			kind: "move",
			piece: "P",
			square: "Target",
		});
		expect(renamed.plan?.threat[0]).toEqual({
			kind: "exchange-on",
			square: "Target",
		});
	});
});
