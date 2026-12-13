import { MINIMAX, PARADISE, type Rule } from "@chessalyzer/core";
import { expect, test } from "vitest";
import {
	ACTION_CHOICES,
	newAction,
	newPrerequisite,
	PREREQUISITE_CHOICES,
	ruleText,
} from "../src/ruleText.ts";

test("writes each of minimax's rules as a sentence", () => {
	expect(MINIMAX.rules.map(ruleText)).toEqual([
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
	expect(PREREQUISITE_CHOICES).toHaveLength(27);
	expect(ACTION_CHOICES).toHaveLength(15);
});

test("a new part starts with a setting", () => {
	expect(newPrerequisite("depth-is", MINIMAX)).toEqual({
		kind: "depth-is",
		depth: 0,
	});
	expect(newPrerequisite("side-to-move", MINIMAX)).toEqual({
		kind: "side-to-move",
		side: "w",
	});
	expect(newPrerequisite("is-root", MINIMAX)).toEqual({ kind: "is-root" });
	expect(newAction("set-depth", MINIMAX)).toEqual({
		kind: "set-depth",
		depth: 1,
	});
});

test("a part naming a knowledge source starts with the engine's first one it may name", () => {
	expect(newPrerequisite("knowledge-source-run", PARADISE)).toEqual({
		kind: "knowledge-source-run",
		knowledgeSource: "threats",
	});
	// "safe capture of" has a parameter, so a rule may not run it.
	expect(
		newAction("run-knowledge-source", {
			...PARADISE,
			knowledgeSources: [...PARADISE.knowledgeSources].reverse(),
		}),
	).toEqual({ kind: "run-knowledge-source", knowledgeSource: "threats" });
});

test("writes knowledge sources and claims into paradise's sentences", () => {
	expect(ruleText(PARADISE.rules[0] as Rule)).toBe(
		"is the root, no chosen move is set, knowledge source threats has not run here → run knowledge source threats, evaluate statically, hoping for the best plan's threat",
	);
	expect(
		ruleText({
			kind: "rule",
			prerequisites: [{ kind: "has-assertion", claim: "threatens-mate" }],
			actions: [{ kind: "go-to-root" }],
		}),
	).toBe(
		"has an assertion that something is threatening mate → go to the root",
	);
});
