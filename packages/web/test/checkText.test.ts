import { describe, expect, test } from "vitest";
import { checkText, iterationsText } from "../src/checkText.ts";

describe("checkText", () => {
	test("writes a variation's moves, then which iterations", () => {
		expect(
			checkText({
				kind: "variation",
				moves: ["Ra8+", "Rf8", "Rxf8#"],
				iterations: "every",
			}),
		).toBe("Ra8+ Rf8 Rxf8# · every iteration");
	});

	test("writes a chosen move as what the engine chooses", () => {
		expect(
			checkText({
				kind: "chosen-move",
				move: "Ra8#",
				iterations: "deepest-finished",
			}),
		).toBe("chooses Ra8# · deepest finished iteration");
	});
});

describe("iterationsText", () => {
	test.each([
		["every", "every iteration"],
		["deepest-finished", "deepest finished iteration"],
		["last", "last iteration"],
		[{ depth: 3 }, "depth 3 iteration"],
	] as const)("%o is %s", (iterations, text) => {
		expect(iterationsText(iterations)).toBe(text);
	});
});
