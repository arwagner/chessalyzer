import { type Analysis, type Engine, findNode } from "@chessalyzer/core";
import { ruleText } from "./ruleText.ts";

/** What happened in the `step`th iteration of an analysis, counting from 1, in words; step 0 is before any. */
export function iterationText(
	analysis: Analysis,
	components: Engine,
	step: number,
): string {
	if (step === 0) {
		return "Before the first iteration: the root is the current node.";
	}
	const iteration = analysis.iterations[step - 1];
	if (iteration === undefined) return "";
	const at = findNode(analysis.root, iteration.node)?.move ?? "the root";
	if (iteration.rule === null) {
		return `No rule matched at ${at}, so the analysis is done.`;
	}
	const rule = components[iteration.rule];
	return `Rule ${iteration.rule + 1} matched at ${at}${rule ? `: ${ruleText(rule)}` : ""}`;
}
