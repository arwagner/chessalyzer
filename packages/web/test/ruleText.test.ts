import { MINIMAX } from "@chessalyzer/core";
import { expect, test } from "vitest";
import {
	ACTION_CHOICES,
	newAction,
	newPrerequisite,
	PREREQUISITE_CHOICES,
	ruleText,
} from "../src/ruleText.ts";

test("writes each of minimax's rules as a sentence", () => {
	expect(MINIMAX.map(ruleText)).toEqual([
		"is the root, depth is unset → set depth to 3",
		"is not evaluated, depth is 0 → evaluate statically, go to parent",
		"is not evaluated, game is over → evaluate statically, go to parent",
		"is not evaluated, has no children → expand",
		"some child is not evaluated → go to the first child not evaluated",
		"every child is evaluated, is not evaluated → evaluate from children, go to parent",
		"is the root, is evaluated, has children, no chosen move is set → choose the best child's move",
	]);
});

test("writes settings into the sentence", () => {
	expect(
		ruleText({
			kind: "rule",
			prerequisites: [
				{ kind: "depth-more-than", depth: 2 },
				{ kind: "side-to-move", side: "b" },
			],
			actions: [{ kind: "set-depth", depth: 5 }],
		}),
	).toBe("depth is more than 2, side to move is Black → set depth to 5");
});

test("the pickers offer every part, a setting shown as …", () => {
	expect(PREREQUISITE_CHOICES).toContainEqual(["depth-is", "depth is …"]);
	expect(ACTION_CHOICES).toContainEqual(["set-depth", "set depth to …"]);
	expect(PREREQUISITE_CHOICES).toHaveLength(15);
	expect(ACTION_CHOICES).toHaveLength(7);
});

test("a new part starts with a setting", () => {
	expect(newPrerequisite("depth-is")).toEqual({ kind: "depth-is", depth: 0 });
	expect(newPrerequisite("side-to-move")).toEqual({
		kind: "side-to-move",
		side: "w",
	});
	expect(newPrerequisite("is-root")).toEqual({ kind: "is-root" });
	expect(newAction("set-depth")).toEqual({ kind: "set-depth", depth: 1 });
});
