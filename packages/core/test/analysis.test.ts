import { describe, expect, test } from "vitest";
import {
	analysisOf,
	chosenChild,
	deepestFinished,
	finishedIteration,
	type Node,
	unfinishedIteration,
} from "../src/analysis.ts";
import { analyze } from "../src/analyze.ts";
import * as core from "../src/index.ts";
import { START, ticking } from "./fixtures.ts";

function leaf(id: number, evaluation: number | null): Node {
	return {
		id,
		fen: START,
		move: `m${id}`,
		depth: 0,
		entry: null,
		exit: null,
		evaluation,
		pruned: evaluation === null,
		children: [],
	};
}

function parent(evaluation: number | null, children: Node[]): Node {
	return { ...leaf(0, evaluation), move: null, pruned: false, children };
}

describe("chosenChild", () => {
	test("is the first child in move order with the parent's evaluation", () => {
		const n = parent(5, [leaf(1, 3), leaf(2, 5), leaf(3, 5)]);
		expect(chosenChild(n)?.id).toBe(2);
	});

	test("skips a pruned child", () => {
		const pruned = { ...leaf(1, null), pruned: true };
		const n = parent(5, [pruned, leaf(2, 5)]);
		expect(chosenChild(n)?.id).toBe(2);
	});

	test("is undefined for a leaf or an unevaluated node", () => {
		expect(chosenChild(leaf(1, 5))).toBeUndefined();
		expect(chosenChild(parent(null, [leaf(1, 5)]))).toBeUndefined();
	});

	test("agrees with the chosen move of every finished iteration analyze returns", () => {
		for (const algorithm of ["minimax", "random"] as const) {
			const { iterations } = analyze(
				START,
				{ algorithm, budgetMs: 500, seed: 4 },
				ticking(),
			);
			for (const iteration of iterations) {
				if (!iteration.finished) continue;
				expect(chosenChild(iteration.root)?.move ?? null).toBe(
					iteration.chosenMove,
				);
			}
		}
	});

	test("is exported from the core entry", () => {
		expect(core.chosenChild).toBe(chosenChild);
	});
});

describe("analysisOf", () => {
	const shallow = finishedIteration({
		...parent(3, [leaf(1, 3)]),
		depth: 1,
		evaluation: 3,
	});
	const deeper = finishedIteration({
		...parent(5, [leaf(1, 5)]),
		depth: 2,
		evaluation: 5,
	});
	const cutOff = unfinishedIteration({
		...parent(null, [leaf(1, 9)]),
		depth: 3,
	});

	test("answers with the deepest finished iteration's chosen move and evaluation", () => {
		const analysis = analysisOf([shallow, deeper, cutOff]);
		expect(analysis.chosenMove).toBe("m1");
		expect(analysis.evaluation).toBe(5);
		expect(deepestFinished(analysis)).toBe(deeper);
	});

	test("keeps the iterations as given", () => {
		expect(analysisOf([shallow, cutOff]).iterations).toEqual([shallow, cutOff]);
	});

	test("throws without a finished iteration to answer from", () => {
		expect(() => analysisOf([cutOff])).toThrow(/finished iteration/);
	});
});
