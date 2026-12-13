import { describe, expect, test } from "vitest";
import { NAMED_KNOWLEDGE_SOURCES, NAMED_PATTERNS } from "../src/named.ts";
import {
	type KnowledgeSource,
	matchPattern,
	type Pattern,
	runKnowledgeSource,
} from "../src/pattern.ts";
import { tactics } from "../src/tactics.ts";
import { parsed } from "./fixtures.ts";

const named = (name: string): Pattern => {
	const found = NAMED_PATTERNS.find((p) => p.name === name);
	if (found === undefined) throw new Error(`no named pattern ${name}`);
	return found;
};
const source = (name: string): KnowledgeSource => {
	const found = NAMED_KNOWLEDGE_SOURCES.find((s) => s.name === name);
	if (found === undefined) throw new Error(`no named knowledge source ${name}`);
	return found;
};

// White to move: the black queen on d5 hangs to the knight on c3 and the rook on d1.
const HANGING_QUEEN = parsed("4k3/8/8/3q4/8/2N5/8/3RK3 w - - 0 1");
// White to move: Ra8 mates.
const BACK_RANK = parsed("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1");
// Black to move, the same board as HANGING_QUEEN: domains are the side to move's, so "our" is Black's here.
const HANGING_QUEEN_BLACK = parsed("4k3/8/8/3q4/8/2N5/8/3RK3 b - - 0 1");
// White to move: the rook on a1 attacks the black knight on a8, whose squares the pawn on c5 and the bishop on
// e5 cover.
const TRAPPED_KNIGHT = parsed("n3k3/8/8/2P1B3/8/8/8/R3K3 w - - 0 1");

describe("matchPattern", () => {
	test("matches every way its relations hold, binding each variable, in declared and square order", () => {
		const matches = matchPattern(tactics(HANGING_QUEEN), named("en prise"));
		expect(matches.map((m) => m.bindings)).toEqual([
			[
				{ variable: "X", square: "d5" },
				{ variable: "P", square: "d1" },
			],
			[
				{ variable: "X", square: "d5" },
				{ variable: "P", square: "c3" },
			],
		]);
		expect(matches[0]?.assertions).toEqual([
			{
				claim: "en-prise",
				subject: { kind: "piece", square: "d5" },
				pattern: "en prise",
			},
		]);
		expect(matches[0]?.plan).toEqual({
			pattern: "en prise",
			side: "w",
			steps: [{ kind: "move", from: "d1", to: "d5" }],
			threat: 900,
		});
	});

	test("our and their are the side to move's and the other side's", () => {
		// With Black to move, Black's queen is ours, and nothing of White's is en prise to it.
		expect(
			matchPattern(tactics(HANGING_QUEEN_BLACK), named("en prise")),
		).toEqual([]);
	});

	test("a fixed variable matches only its square", () => {
		const matches = matchPattern(
			tactics(HANGING_QUEEN),
			named("en prise"),
			new Map([["P", "c3"]]),
		);
		expect(matches.map((m) => m.plan?.steps)).toEqual([
			[{ kind: "move", from: "c3", to: "d5" }],
		]);
	});

	test("negated relations sharing a variable say no choice of it makes them all hold", () => {
		const matches = matchPattern(
			tactics(TRAPPED_KNIGHT),
			named("trapped piece"),
		);
		expect(matches.map((m) => m.bindings)).toEqual([
			[
				{ variable: "X", square: "a8" },
				{ variable: "A", square: "a1" },
			],
		]);
		// A piece with a safe square to go to is not trapped.
		expect(
			matchPattern(tactics(HANGING_QUEEN), named("trapped piece")),
		).toEqual([]);
	});

	test("a pattern with a mate in one asserts it about the whole position", () => {
		const [match] = matchPattern(tactics(BACK_RANK), named("mate in one"));
		expect(match?.assertions).toEqual([
			{
				claim: "threatens-mate",
				subject: { kind: "position" },
				pattern: "mate in one",
			},
		]);
		expect(match?.plan?.steps).toEqual([
			{ kind: "move", from: "a1", to: "a8" },
		]);
	});
});

describe("runKnowledgeSource", () => {
	test("gives every pattern's matches, and their plans best threat first, one of any with the same steps", () => {
		const run = runKnowledgeSource(
			HANGING_QUEEN,
			source("threats"),
			NAMED_PATTERNS,
		);
		expect(run.matches.map((m) => m.pattern)).toEqual(["en prise", "en prise"]);
		expect(run.plans.map((p) => [p.steps, p.threat])).toEqual([
			[[{ kind: "move", from: "d1", to: "d5" }], 900],
			[[{ kind: "move", from: "c3", to: "d5" }], 900],
		]);
	});

	test("parameters fix the patterns' variables of the same name", () => {
		const run = runKnowledgeSource(
			TRAPPED_KNIGHT,
			source("safe capture of"),
			NAMED_PATTERNS,
			[{ parameter: "X", square: "a8" }],
		);
		expect(run.plans.map((p) => p.steps)).toEqual([
			[{ kind: "move", from: "a1", to: "a8" }],
		]);
	});
});
