import { EVALUATION_BOUND, type Evaluation } from "@chessalyzer/core";

/** An evaluation as the editor reads it: one number when exact, otherwise its bounds. */
export function evaluationText(evaluation: Evaluation | null): string {
	if (evaluation === null) return "–";
	const { lower, upper } = evaluation;
	if (lower === upper) return `${lower} cp`;
	return `${end(lower)} to ${end(upper)} cp`;
}

function end(centipawns: number): string {
	if (centipawns >= EVALUATION_BOUND) return "∞";
	if (centipawns <= -EVALUATION_BOUND) return "-∞";
	return String(centipawns);
}
