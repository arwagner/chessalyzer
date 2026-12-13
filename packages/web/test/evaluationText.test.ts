import { EVALUATION_BOUND, exact } from "@chessalyzer/core";
import { expect, test } from "vitest";
import { evaluationText } from "../src/evaluationText.ts";

test("an exact evaluation is one number of centipawns", () => {
	expect(evaluationText(exact(99999))).toBe("99999 cp");
	expect(evaluationText(exact(-50))).toBe("-50 cp");
});

test("a range gives both bounds, an end not yet bounded as infinity", () => {
	expect(evaluationText({ lower: -100, upper: 250 })).toBe("-100 to 250 cp");
	expect(evaluationText({ lower: 300, upper: EVALUATION_BOUND })).toBe(
		"300 to ∞ cp",
	);
	expect(
		evaluationText({ lower: -EVALUATION_BOUND, upper: EVALUATION_BOUND }),
	).toBe("-∞ to ∞ cp");
});

test("no evaluation is a dash", () => {
	expect(evaluationText(null)).toBe("–");
});
