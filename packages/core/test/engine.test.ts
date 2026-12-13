import { describe, expect, test } from "vitest";
import { parseEngine } from "../src/engine.ts";
import { MINIMAX, PARADISE } from "../src/named.ts";

const empty = { rules: [], patterns: [], knowledgeSources: [] };

describe("parseEngine", () => {
	test("reads back an engine it would write", () => {
		for (const engine of [MINIMAX, PARADISE]) {
			expect(parseEngine(JSON.parse(JSON.stringify(engine)))).toEqual({
				ok: true,
				engine,
			});
		}
	});

	test("an engine with no components is an engine", () => {
		expect(parseEngine(empty)).toEqual({ ok: true, engine: empty });
	});

	test("reads a bare list as an engine's rules, as engines were kept before they had patterns", () => {
		expect(parseEngine(MINIMAX.rules)).toEqual({ ok: true, engine: MINIMAX });
	});

	test("keeps only the fields each part needs", () => {
		expect(
			parseEngine({
				rules: [
					{
						kind: "rule",
						note: "x",
						prerequisites: [{ kind: "is-root", depth: 4 }],
						actions: [{ kind: "set-depth", depth: 2, extra: true }],
					},
				],
			}),
		).toEqual({
			ok: true,
			engine: {
				...empty,
				rules: [
					{
						kind: "rule",
						prerequisites: [{ kind: "is-root" }],
						actions: [{ kind: "set-depth", depth: 2 }],
					},
				],
			},
		});
	});

	const rule = (
		prerequisites: unknown,
		actions: unknown = [{ kind: "expand" }],
	) => ({ rules: [{ kind: "rule", prerequisites, actions }] });

	test.each<[string, unknown, RegExp]>([
		["not an object", "minimax", /object/],
		["a rule that is not a rule", { rules: [{ kind: "table" }] }, /rule 1/],
		["a rule with no prerequisites", rule([]), /at least one prerequisite/],
		[
			"a rule with no actions",
			rule([{ kind: "is-root" }], []),
			/at least one analysis action/,
		],
		["an unknown prerequisite", rule([{ kind: "is-leaf" }]), /prerequisite/],
		[
			"an unknown action",
			rule([{ kind: "is-root" }], [{ kind: "prune" }]),
			/analysis action/,
		],
		["a missing depth", rule([{ kind: "depth-is" }]), /depth/],
		[
			"too deep a depth",
			rule([{ kind: "is-root" }], [{ kind: "set-depth", depth: 21 }]),
			/20/,
		],
		[
			"an unknown side",
			rule([{ kind: "side-to-move", side: "white" }]),
			/side/,
		],
		[
			"too many rules",
			{
				rules: Array.from(
					{ length: 101 },
					() => rule([{ kind: "is-root" }]).rules[0],
				),
			},
			/100/,
		],
		[
			"a knowledge source it does not have",
			rule([{ kind: "knowledge-source-run", knowledgeSource: "threats" }]),
			/no knowledge source is named threats/,
		],
		[
			"an unknown claim",
			rule([{ kind: "has-assertion", claim: "ugly" }]),
			/claim/,
		],
	])("refuses %s", (_, value, error) => {
		const result = parseEngine(value);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error).toMatch(error);
	});
});

describe("parseEngine, patterns and knowledge sources", () => {
	const pattern = (fields: Record<string, unknown> = {}) => ({
		name: "hanging",
		variables: [
			{ name: "X", domain: "their-piece" },
			{ name: "P", domain: "our-piece" },
		],
		relations: [
			{ kind: "en-prise", piece: "X" },
			{ kind: "can-move-to", piece: "P", square: "X" },
		],
		assertions: [{ claim: "en-prise", subject: "X" }],
		plan: {
			steps: [{ kind: "move", piece: "P", square: "X" }],
			threat: [{ kind: "exchange-on", square: "X" }],
		},
		...fields,
	});
	const source = (fields: Record<string, unknown> = {}) => ({
		name: "threats",
		patterns: ["hanging"],
		...fields,
	});
	const engine = (patterns: unknown[], knowledgeSources: unknown[] = []) => ({
		rules: [],
		patterns,
		knowledgeSources,
	});

	test("reads a pattern, a relation not negated unless it says so, and a knowledge source with no parameters", () => {
		const read = parseEngine(engine([pattern()], [source()]));
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.engine.patterns[0]?.relations[0]).toEqual({
			kind: "en-prise",
			piece: "X",
			negated: false,
		});
		expect(read.engine.knowledgeSources).toEqual([
			{ name: "threats", parameters: [], patterns: ["hanging"] },
		]);
	});

	test("a rule may run a knowledge source with no parameters, but not one with", () => {
		const runs = (parameters: unknown[]) =>
			parseEngine({
				...engine([pattern()], [source({ parameters })]),
				rules: [
					{
						kind: "rule",
						prerequisites: [{ kind: "is-root" }],
						actions: [
							{ kind: "run-knowledge-source", knowledgeSource: "threats" },
						],
					},
				],
			}).ok;
		expect(runs([])).toBe(true);
		expect(runs([{ name: "X", domain: "their-piece" }])).toBe(false);
	});

	test.each<[string, unknown, RegExp]>([
		[
			"a variable in no relation",
			engine([
				pattern({
					variables: [
						{ name: "X", domain: "their-piece" },
						{ name: "P", domain: "our-piece" },
						{ name: "Q", domain: "square" },
					],
				}),
			]),
			/Q is in no board relation/,
		],
		[
			"a square where a relation needs a piece",
			engine([
				pattern({
					variables: [{ name: "S", domain: "square" }],
					relations: [{ kind: "en-prise", piece: "S" }],
					assertions: [],
					plan: null,
				}),
			]),
			/needs a piece/,
		],
		[
			"an unknown variable",
			engine([pattern({ relations: [{ kind: "en-prise", piece: "Y" }] })]),
			/needs a variable/,
		],
		[
			"an assertion about a variable only a negated relation has",
			engine([
				pattern({
					relations: [
						{ kind: "en-prise", piece: "X" },
						{ kind: "attacks", piece: "P", square: "X", negated: true },
					],
					assertions: [{ claim: "attacked", subject: "P" }],
					plan: null,
				}),
			]),
			/subject/,
		],
		[
			"a move step moving the other side's piece",
			engine([
				pattern({
					plan: {
						steps: [{ kind: "move", piece: "X", square: "P" }],
						threat: [],
					},
				}),
			]),
			/side to move's pieces/,
		],
		[
			"a goal of a knowledge source it does not have",
			engine([
				pattern({
					plan: {
						steps: [{ kind: "goal", knowledgeSource: "nope", arguments: [] }],
						threat: [],
					},
				}),
			]),
			/no knowledge source is named nope/,
		],
		[
			"a goal that leaves a parameter out",
			engine(
				[
					pattern({
						plan: {
							steps: [
								{ kind: "goal", knowledgeSource: "threats", arguments: [] },
							],
							threat: [],
						},
					}),
				],
				[source({ parameters: [{ name: "X", domain: "their-piece" }] })],
			),
			/each of its parameters \(X\) once/,
		],
		[
			"a parameter whose domain a pattern disagrees with",
			engine(
				[pattern()],
				[source({ parameters: [{ name: "X", domain: "square" }] })],
			),
			/parameter X is square, but pattern hanging has it as their-piece/,
		],
		[
			"a knowledge source listing a pattern it does not have",
			engine([pattern()], [source({ patterns: ["nope"] })]),
			/no pattern is named nope/,
		],
		[
			"two patterns with one name",
			engine([pattern(), pattern()]),
			/two patterns/,
		],
		[
			"an unknown domain",
			engine([pattern({ variables: [{ name: "X", domain: "bishop" }] })]),
			/unknown domain/,
		],
	])("refuses %s", (_, value, error) => {
		const result = parseEngine(value);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error).toMatch(error);
	});
});
