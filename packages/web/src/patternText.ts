import type {
	Assertion,
	AssertionTemplate,
	BoardRelation,
	Claim,
	Domain,
	Match,
	Pattern,
	Plan,
	PlanStep,
	RelationKind,
	StepTemplate,
	ThreatTerm,
} from "@chessalyzer/core";

/** How each domain reads: what the variable may stand for, from the side to move's point of view. */
export const DOMAIN_LABELS: Record<Domain, string> = {
	"our-piece": "one of our pieces",
	"their-piece": "one of their pieces",
	"our-king": "our king",
	"their-king": "their king",
	square: "any square",
};

/** How each relation reads, its arguments named in braces. */
export const RELATION_LABELS: Record<RelationKind, string> = {
	attacks: "{piece} attacks {square}",
	"can-move-to": "{piece} can move to {square}",
	"gives-check": "{piece} gives check from {square}",
	mates: "{piece} mates on {square}",
	"safe-for": "{square} is safe for {piece}",
	"en-prise": "{piece} is en prise",
	pins: "{piece} pins {pinned} to {behind}",
	"exchange-at-least": "capturing on {square} wins at least {centipawns} cp",
};

/** The same relations negated, as an editor would say them. */
const NEGATED_LABELS: Record<RelationKind, string> = {
	attacks: "{piece} does not attack {square}",
	"can-move-to": "{piece} cannot move to {square}",
	"gives-check": "{piece} does not give check from {square}",
	mates: "{piece} does not mate on {square}",
	"safe-for": "{square} is not safe for {piece}",
	"en-prise": "{piece} is not en prise",
	pins: "{piece} does not pin {pinned} to {behind}",
	"exchange-at-least": "capturing on {square} wins less than {centipawns} cp",
};

export const CLAIM_LABELS: Record<Claim, string> = {
	"en-prise": "en prise",
	trapped: "trapped",
	pinned: "pinned",
	"threatens-mate": "threatening mate",
	attacked: "attacked",
	safe: "safe",
	weak: "weak",
	bad: "bad",
};

export function relationText(relation: BoardRelation): string {
	const label = (relation.negated ? NEGATED_LABELS : RELATION_LABELS)[
		relation.kind
	];
	return label.replace(/\{(\w+)\}/g, (_, field: string) =>
		String((relation as unknown as Record<string, unknown>)[field]),
	);
}

export function assertionTemplateText(a: AssertionTemplate): string {
	return `${a.subject ?? "the position"} is ${CLAIM_LABELS[a.claim]}`;
}

export function threatText(terms: readonly ThreatTerm[]): string {
	if (terms.length === 0) return "0 cp";
	return terms
		.map((t) =>
			t.kind === "constant"
				? `${t.centipawns} cp`
				: t.kind === "value-of"
					? `the value of ${t.piece}`
					: `what capturing on ${t.square} wins`,
		)
		.join(" + ");
}

export function stepTemplateText(step: StepTemplate): string {
	return step.kind === "move"
		? `move ${step.piece} to ${step.square}`
		: `${step.knowledgeSource}${step.arguments.length === 0 ? "" : ` (${step.arguments.map((a) => `${a.parameter} = ${a.variable}`).join(", ")})`}`;
}

/** A pattern in one line: its relations, what it asserts, and its plan. */
export function patternText(pattern: Pattern): string {
	const parts = [pattern.relations.map(relationText).join("; ")];
	if (pattern.assertions.length > 0) {
		parts.push(
			`asserts ${pattern.assertions.map(assertionTemplateText).join(", ")}`,
		);
	}
	if (pattern.plan !== null) {
		parts.push(
			`plans ${pattern.plan.steps.map(stepTemplateText).join(", then ")}, threatening ${threatText(pattern.plan.threat)}`,
		);
	}
	return parts.join(" → ");
}

export function stepText(step: PlanStep): string {
	return step.kind === "move"
		? `${step.from}–${step.to}`
		: `${step.knowledgeSource}${step.arguments.length === 0 ? "" : ` (${step.arguments.map((a) => `${a.parameter} = ${a.square}`).join(", ")})`}`;
}

export function planText(plan: Plan): string {
	const steps =
		plan.steps.length === 0
			? "no steps left"
			: plan.steps.map(stepText).join(", then ");
	return `${plan.pattern}: ${steps}, threatening ${plan.threat} cp`;
}

export function assertionText(a: Assertion): string {
	const subject =
		a.subject.kind === "position"
			? "The position"
			: a.subject.kind === "piece"
				? `The piece on ${a.subject.square}`
				: a.subject.square;
	return `${subject} is ${CLAIM_LABELS[a.claim]} (${a.pattern})`;
}

/** What each of a match's variables stood for. */
export function bindingsText(match: Match): string {
	return match.bindings.map((b) => `${b.variable} = ${b.square}`).join(", ");
}
