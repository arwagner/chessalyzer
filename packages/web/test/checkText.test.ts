import { expect, test } from "vitest";
import { checkText } from "../src/checkText.ts";

test("writes a variation as its moves", () => {
	expect(
		checkText({ kind: "variation", moves: ["Ra8+", "Rf8", "Rxf8#"] }),
	).toBe("Ra8+ Rf8 Rxf8#");
});

test("writes a chosen move as what the engine chooses", () => {
	expect(checkText({ kind: "chosen-move", move: "Ra8#" })).toBe("chooses Ra8#");
});
