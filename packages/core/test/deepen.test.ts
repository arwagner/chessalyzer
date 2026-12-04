import { describe, expect, test } from "vitest";
import type { EvaluatedNode, Iteration } from "../src/analysis.ts";
import { type DepthPass, deepen } from "../src/deepen.ts";
import { START } from "./fixtures.ts";

function rootAt(depth: number): EvaluatedNode {
	return {
		id: 0,
		fen: START,
		move: null,
		depth,
		entry: null,
		exit: null,
		evaluation: 0,
		pruned: false,
		children: [],
	};
}

/**
 * A stub pass that reads `outOfTime` `cost(depth)` times, as a real pass reads it once per node. At the first
 * true it gives up, returning an unevaluated root if it had read the clock at least once before, as a real
 * pass keeps the nodes it reached. Records the depths it was asked for.
 */
function stubPass(
	cost: (depth: number) => number,
	stoppedByDepth: (depth: number) => boolean = () => true,
): { pass: DepthPass; depths: number[] } {
	const depths: number[] = [];
	const pass: DepthPass = (depth, outOfTime) => {
		depths.push(depth);
		for (let i = 0; i < cost(depth); i++) {
			if (outOfTime()) {
				const root = i === 0 ? null : { ...rootAt(depth), evaluation: null };
				return { finished: false, root };
			}
		}
		return {
			finished: true,
			root: rootAt(depth),
			stoppedByDepth: stoppedByDepth(depth),
		};
	};
	return { pass, depths };
}

/** Moves on 1 ms per reading, so a budget of N ms allows about N readings. */
function ticking(): () => number {
	let now = 0;
	return () => now++;
}

const shape = (iterations: readonly Iteration[]) =>
	iterations.map((i) => [i.root.depth, i.finished]);

describe("deepen", () => {
	test("keeps every finished iteration, then the one the budget cut off, in depth order", () => {
		// Each pass at depth d reads the clock 10^d times; a 50 ms budget fits depths 1 (10) but not 2 (100).
		const { pass, depths } = stubPass((d) => 10 ** d);
		expect(shape(deepen(50, ticking(), pass))).toEqual([
			[0, true],
			[1, true],
			[2, false],
		]);
		expect(depths).toEqual([0, 1, 2]);
	});

	test("an unfinished iteration has no chosen move or evaluation, and its root none either", () => {
		const { pass } = stubPass((d) => 10 ** d);
		const last = deepen(50, ticking(), pass).at(-1);
		expect(last).toEqual({
			finished: false,
			root: { ...rootAt(2), evaluation: null },
		});
	});

	test("a finished iteration has its root's evaluation and chosen move", () => {
		const { pass } = stubPass(
			() => 0,
			(d) => d < 1,
		);
		expect(deepen(1000, ticking(), pass)).toEqual([
			{ finished: true, root: rootAt(0), chosenMove: null, evaluation: 0 },
			{ finished: true, root: rootAt(1), chosenMove: null, evaluation: 0 },
		]);
	});

	test("leaves out a pass the budget cut off before it reached the root", () => {
		// Depth 1 costs 1 reading, and the budget is spent by then, so it never reaches its root.
		const { pass } = stubPass(() => 1);
		expect(shape(deepen(1, ticking(), pass))).toEqual([[0, true]]);
	});

	test("never times the depth 0 pass, so even the smallest budget returns an analysis", () => {
		// Depth 0 reads outOfTime a thousand times, far past a 1 ms budget, and still finishes.
		const { pass, depths } = stubPass((d) => (d === 0 ? 1000 : 5));
		expect(shape(deepen(1, ticking(), pass))).toEqual([[0, true]]);
		expect(depths).toEqual([0, 1]);
	});

	test("stops once a pass had no leaf stopped by depth", () => {
		const { pass, depths } = stubPass(
			() => 0,
			(d) => d < 2,
		);
		expect(shape(deepen(1000, ticking(), pass))).toEqual([
			[0, true],
			[1, true],
			[2, true],
		]);
		expect(depths).toEqual([0, 1, 2]);
	});

	test("measures the budget from the clock reading at the start, not from 0", () => {
		let now = 1_000_000;
		const clock = () => now++;
		const { pass } = stubPass((d) => 10 ** d);
		expect(shape(deepen(50, clock, pass)).at(-1)).toEqual([2, false]);
	});

	test("throws if the depth 0 pass does not finish, since nothing could be returned", () => {
		expect(() =>
			deepen(100, ticking(), () => ({ finished: false, root: null })),
		).toThrow("a depth 0 pass cannot run out");
	});
});
