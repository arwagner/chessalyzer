import type { Check } from "@chessalyzer/core";

/** One line saying what a check requires, as cards and lists of checks show it. */
export function checkText(check: Check): string {
	switch (check.kind) {
		case "variation":
			return check.moves.join(" ");
		case "chosen-move":
			return `chooses ${check.move}`;
		case "evaluation":
			return after(
				check.moves,
				`evaluation ${check.bound === "at-least" ? "at least" : "at most"} ${signed(check.centipawns)}`,
			);
		case "mate":
			return after(
				check.moves,
				`mate for ${check.side === "w" ? "White" : "Black"}`,
			);
	}
}

/** No moves name the root, so the claim stands alone. */
function after(moves: readonly string[], claim: string): string {
	return moves.length === 0 ? claim : `after ${moves.join(" ")}, ${claim}`;
}

function signed(centipawns: number): string {
	return centipawns > 0 ? `+${centipawns}` : String(centipawns);
}
