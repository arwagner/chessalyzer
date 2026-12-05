import type { Check, CheckIterations } from "@chessalyzer/core";

/** One line saying what a check requires, as cards and lists of checks show it. */
export function checkText(check: Check): string {
	const what =
		check.kind === "variation"
			? check.moves.join(" ")
			: `chooses ${check.move}`;
	return `${what} · ${iterationsText(check.iterations)}`;
}

export function iterationsText(iterations: CheckIterations): string {
	if (iterations === "every") return "every iteration";
	if (iterations === "deepest-finished") return "deepest finished iteration";
	if (iterations === "last") return "last iteration";
	return `depth ${iterations.depth} iteration`;
}
