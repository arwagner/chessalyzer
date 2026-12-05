import type { Check } from "@chessalyzer/core";

/** One line saying what a check requires, as cards and lists of checks show it. */
export function checkText(check: Check): string {
	return check.kind === "variation"
		? check.moves.join(" ")
		: `chooses ${check.move}`;
}
