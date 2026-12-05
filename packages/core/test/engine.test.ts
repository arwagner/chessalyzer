import { describe, expect, test } from "vitest";
import { MINIMAX, parseEngine } from "../src/engine.ts";

describe("parseEngine", () => {
	test("reads back an engine it would write", () => {
		expect(parseEngine(JSON.parse(JSON.stringify(MINIMAX)))).toEqual({
			ok: true,
			engine: MINIMAX,
		});
	});

	test("an engine with no components is an engine", () => {
		expect(parseEngine([])).toEqual({ ok: true, engine: [] });
	});

	test("keeps only the fields each part needs", () => {
		expect(
			parseEngine([
				{
					kind: "rule",
					note: "x",
					prerequisites: [{ kind: "is-root", depth: 4 }],
					actions: [{ kind: "set-depth", depth: 2, extra: true }],
				},
			]),
		).toEqual({
			ok: true,
			engine: [
				{
					kind: "rule",
					prerequisites: [{ kind: "is-root" }],
					actions: [{ kind: "set-depth", depth: 2 }],
				},
			],
		});
	});

	const rule = (
		prerequisites: unknown,
		actions: unknown = [{ kind: "expand" }],
	) => [{ kind: "rule", prerequisites, actions }];

	test.each<[string, unknown, RegExp]>([
		["not a list", {}, /list/],
		["a component that is not a rule", [{ kind: "table" }], /component 1/],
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
			"too many components",
			Array.from({ length: 101 }, () => rule([{ kind: "is-root" }])[0]),
			/100/,
		],
	])("refuses %s", (_, value, error) => {
		const result = parseEngine(value);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error).toMatch(error);
	});
});
