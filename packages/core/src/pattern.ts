import {
	type Position,
	type Side,
	SQUARES,
	type Square,
	sideToMove,
} from "./position.ts";
import { other, pieceValue, type Tactics, tactics } from "./tactics.ts";

/** What a pattern variable may stand for, always relative to the side to move where the pattern runs. */
export type Domain =
	| "our-piece"
	| "their-piece"
	| "our-king"
	| "their-king"
	| "square";

export const DOMAINS = [
	"our-piece",
	"their-piece",
	"our-king",
	"their-king",
	"square",
] as const satisfies readonly Domain[];

export type PatternVariable = {
	readonly name: string;
	readonly domain: Domain;
};

/**
 * One fact a pattern requires, naming its pattern variables. A piece argument must name a piece or king
 * variable; a square argument may name any variable, a piece standing for the square it is on.
 */
export type BoardRelation = { readonly negated: boolean } & (
	| {
			readonly kind: "attacks";
			readonly piece: string;
			readonly square: string;
	  }
	| {
			readonly kind: "can-move-to";
			readonly piece: string;
			readonly square: string;
	  }
	| {
			readonly kind: "gives-check";
			readonly piece: string;
			readonly square: string;
	  }
	| { readonly kind: "mates"; readonly piece: string; readonly square: string }
	| {
			readonly kind: "safe-for";
			readonly piece: string;
			readonly square: string;
	  }
	| { readonly kind: "en-prise"; readonly piece: string }
	| {
			readonly kind: "pins";
			readonly piece: string;
			readonly pinned: string;
			readonly behind: string;
	  }
	| {
			readonly kind: "exchange-at-least";
			readonly square: string;
			readonly centipawns: number;
	  }
);

export type RelationKind = BoardRelation["kind"];

/** Each relation's arguments, in the order the editor reads them, and whether each must be a piece. */
export const RELATION_ARGUMENTS: Record<
	RelationKind,
	readonly { readonly name: string; readonly piece: boolean }[]
> = {
	attacks: [
		{ name: "piece", piece: true },
		{ name: "square", piece: false },
	],
	"can-move-to": [
		{ name: "piece", piece: true },
		{ name: "square", piece: false },
	],
	"gives-check": [
		{ name: "piece", piece: true },
		{ name: "square", piece: false },
	],
	mates: [
		{ name: "piece", piece: true },
		{ name: "square", piece: false },
	],
	"safe-for": [
		{ name: "piece", piece: true },
		{ name: "square", piece: false },
	],
	"en-prise": [{ name: "piece", piece: true }],
	pins: [
		{ name: "piece", piece: true },
		{ name: "pinned", piece: true },
		{ name: "behind", piece: true },
	],
	"exchange-at-least": [{ name: "square", piece: false }],
};

export const RELATION_KINDS = Object.keys(RELATION_ARGUMENTS) as RelationKind[];

/** What an assertion says about its subject. */
export type Claim =
	| "en-prise"
	| "trapped"
	| "pinned"
	| "threatens-mate"
	| "attacked"
	| "safe"
	| "weak"
	| "bad";

export const CLAIMS = [
	"en-prise",
	"trapped",
	"pinned",
	"threatens-mate",
	"attacked",
	"safe",
	"weak",
	"bad",
] as const satisfies readonly Claim[];

/** An assertion a pattern makes on each match: about the piece or square a variable stands for, or the position. */
export type AssertionTemplate = {
	readonly claim: Claim;
	/** A pattern variable; null for the whole position. */
	readonly subject: string | null;
};

export type ThreatTerm =
	| { readonly kind: "constant"; readonly centipawns: number }
	| { readonly kind: "value-of"; readonly piece: string }
	/** What the side to move wins by capturing on the square, or nothing when that loses. */
	| { readonly kind: "exchange-on"; readonly square: string };

export type StepTemplate =
	| { readonly kind: "move"; readonly piece: string; readonly square: string }
	| {
			readonly kind: "goal";
			readonly knowledgeSource: string;
			/** Each parameter of the knowledge source, given a pattern variable of this pattern. */
			readonly arguments: readonly {
				readonly parameter: string;
				readonly variable: string;
			}[];
	  };

export type PlanTemplate = {
	readonly steps: readonly StepTemplate[];
	/** Summed. */
	readonly threat: readonly ThreatTerm[];
};

export type Pattern = {
	readonly name: string;
	readonly variables: readonly PatternVariable[];
	readonly relations: readonly BoardRelation[];
	readonly assertions: readonly AssertionTemplate[];
	readonly plan: PlanTemplate | null;
};

export type KnowledgeSource = {
	readonly name: string;
	readonly parameters: readonly PatternVariable[];
	/** Pattern names. */
	readonly patterns: readonly string[];
};

/** What an assertion is about, within its position. */
export type Subject =
	| { readonly kind: "piece"; readonly square: Square }
	| { readonly kind: "square"; readonly square: Square }
	| { readonly kind: "position" };

export type Assertion = {
	readonly claim: Claim;
	readonly subject: Subject;
	/** The pattern that made it. */
	readonly pattern: string;
};

export type PlanStep =
	| { readonly kind: "move"; readonly from: Square; readonly to: Square }
	| {
			readonly kind: "goal";
			readonly knowledgeSource: string;
			readonly arguments: readonly {
				readonly parameter: string;
				readonly square: Square;
			}[];
	  };

export type Plan = {
	readonly pattern: string;
	/** The side that follows it: the side to move where it was proposed. */
	readonly side: Side;
	readonly steps: readonly PlanStep[];
	/** Centipawns for `side`. */
	readonly threat: number;
};

/** One way a pattern matched: what each of its variables stood for, and what it made of that. */
export type Match = {
	readonly pattern: string;
	readonly bindings: readonly {
		readonly variable: string;
		readonly square: Square;
	}[];
	readonly assertions: readonly Assertion[];
	readonly plan: Plan | null;
};

/** A pattern stops looking after this many matches, so one broad pattern cannot swamp an analysis. */
export const MAX_MATCHES_PER_PATTERN = 64;

type Bindings = ReadonlyMap<string, Square>;

/**
 * Every match of the pattern in the position, at most `MAX_MATCHES_PER_PATTERN`, in the order its variables
 * enumerate (declared order, each over its domain in square order). `fixed` gives some variables their
 * square up front, as a goal's parameters do; a variable whose fixed square is outside its domain matches
 * nothing. Variables that appear only in negated relations are not bound by a match: each group of negated
 * relations sharing them requires that no choice of them makes every relation in the group hold.
 */
export function matchPattern(
	board: Tactics,
	pattern: Pattern,
	fixed: Bindings = new Map(),
): Match[] {
	const side = sideToMove(board.position);
	const bound = boundVariables(pattern);
	for (const v of pattern.variables) if (fixed.has(v.name)) bound.add(v.name);
	const positive = pattern.relations.filter((r) => !r.negated);
	const groups = negatedGroups(pattern, bound);
	const order = pattern.variables.filter((v) => bound.has(v.name));
	const matches: Match[] = [];

	const assign = (i: number, bindings: Map<string, Square>): void => {
		if (matches.length >= MAX_MATCHES_PER_PATTERN) return;
		if (i === order.length) {
			if (groups.every((g) => !groupHolds(board, side, g, bindings))) {
				matches.push(made(board, side, pattern, bindings));
			}
			return;
		}
		const variable = order[i] as PatternVariable;
		const given = fixed.get(variable.name);
		const candidates = domainSquares(board, side, variable.domain).filter(
			(s) =>
				(given === undefined || s === given) &&
				!(isPiece(variable.domain) && takenByAnother(bindings, order, s)),
		);
		for (const square of candidates) {
			bindings.set(variable.name, square);
			const ready = positive.filter((r) =>
				relationVariables(r).every((v) => bindings.has(v)),
			);
			const newlyReady = ready.filter((r) =>
				relationVariables(r).includes(variable.name),
			);
			if (newlyReady.every((r) => holds(board, r, bindings))) {
				assign(i + 1, bindings);
			}
			bindings.delete(variable.name);
		}
	};
	assign(0, new Map());
	return matches;
}

/** The variables every match binds: those in a relation that is not negated. A parameter is bound too. */
export function boundVariables(pattern: Pattern): Set<string> {
	return new Set(
		pattern.relations
			.filter((r) => !r.negated)
			.flatMap((r) => relationVariables(r)),
	);
}

export function relationVariables(relation: BoardRelation): string[] {
	return RELATION_ARGUMENTS[relation.kind].map(
		(a) => (relation as unknown as Record<string, string>)[a.name] as string,
	);
}

function isPiece(domain: Domain): boolean {
	return domain !== "square";
}

// Two piece variables never stand for the same piece, so a pattern about two pieces means two pieces.
function takenByAnother(
	bindings: ReadonlyMap<string, Square>,
	order: readonly PatternVariable[],
	square: Square,
): boolean {
	return order.some(
		(v) => isPiece(v.domain) && bindings.get(v.name) === square,
	);
}

function domainSquares(board: Tactics, side: Side, domain: Domain): Square[] {
	if (domain === "square") return [...SQUARES];
	const wanted = domain.startsWith("our") ? side : other(side);
	const king = domain.endsWith("king");
	return board.pieces
		.filter((p) => p.side === wanted && (p.type === "k") === king)
		.map((p) => p.square);
}

function holds(
	board: Tactics,
	relation: BoardRelation,
	bindings: ReadonlyMap<string, Square>,
): boolean {
	const at = (name: string) => bindings.get(name) as Square;
	switch (relation.kind) {
		case "attacks":
			return board.attacks(at(relation.piece), at(relation.square));
		case "can-move-to":
			return board.moveTo(at(relation.piece), at(relation.square)) !== null;
		case "gives-check":
			return /[+#]$/.test(
				board.moveTo(at(relation.piece), at(relation.square)) ?? "",
			);
		case "mates":
			return (
				board.moveTo(at(relation.piece), at(relation.square))?.endsWith("#") ??
				false
			);
		case "safe-for":
			return board.safeFor(at(relation.piece), at(relation.square));
		case "en-prise":
			return board.enPrise(at(relation.piece));
		case "pins":
			return board.pins(
				at(relation.piece),
				at(relation.pinned),
				at(relation.behind),
			);
		case "exchange-at-least":
			return (
				board.exchange(at(relation.square), sideToMove(board.position)) >=
				relation.centipawns
			);
	}
}

type NegatedGroup = {
	readonly relations: readonly BoardRelation[];
	/** The group's own variables, which no match binds. */
	readonly locals: readonly PatternVariable[];
};

// Negated relations sharing a variable no match binds belong together: "there is no square that the piece
// can move to and that is safe for it" is two relations about one such square.
function negatedGroups(pattern: Pattern, bound: Set<string>): NegatedGroup[] {
	const negated = pattern.relations.filter((r) => r.negated);
	const groups: { relations: BoardRelation[]; locals: Set<string> }[] = [];
	for (const relation of negated) {
		const locals = relationVariables(relation).filter((v) => !bound.has(v));
		const joined = groups.filter((g) => locals.some((v) => g.locals.has(v)));
		const merged = {
			relations: [...joined.flatMap((g) => g.relations), relation],
			locals: new Set([...joined.flatMap((g) => [...g.locals]), ...locals]),
		};
		for (const g of joined) groups.splice(groups.indexOf(g), 1);
		groups.push(merged);
	}
	return groups.map((g) => ({
		relations: g.relations,
		locals: pattern.variables.filter((v) => g.locals.has(v.name)),
	}));
}

/** Whether some choice of the group's own variables makes every relation in it hold. */
function groupHolds(
	board: Tactics,
	side: Side,
	group: NegatedGroup,
	bindings: Map<string, Square>,
): boolean {
	const choose = (i: number): boolean => {
		if (i === group.locals.length) {
			return group.relations.every((r) => holds(board, r, bindings));
		}
		const variable = group.locals[i] as PatternVariable;
		for (const square of domainSquares(board, side, variable.domain)) {
			bindings.set(variable.name, square);
			const found = choose(i + 1);
			bindings.delete(variable.name);
			if (found) return true;
		}
		return false;
	};
	return choose(0);
}

function made(
	board: Tactics,
	side: Side,
	pattern: Pattern,
	bindings: ReadonlyMap<string, Square>,
): Match {
	const at = (name: string) => bindings.get(name) as Square;
	const domainOf = (name: string) =>
		pattern.variables.find((v) => v.name === name)?.domain ?? "square";
	return {
		pattern: pattern.name,
		bindings: pattern.variables
			.filter((v) => bindings.has(v.name))
			.map((v) => ({ variable: v.name, square: at(v.name) })),
		assertions: pattern.assertions.map((a) => ({
			claim: a.claim,
			pattern: pattern.name,
			subject:
				a.subject === null
					? { kind: "position" }
					: {
							kind: isPiece(domainOf(a.subject)) ? "piece" : "square",
							square: at(a.subject),
						},
		})),
		plan:
			pattern.plan === null
				? null
				: {
						pattern: pattern.name,
						side,
						steps: pattern.plan.steps.map(
							(s): PlanStep =>
								s.kind === "move"
									? { kind: "move", from: at(s.piece), to: at(s.square) }
									: {
											kind: "goal",
											knowledgeSource: s.knowledgeSource,
											arguments: s.arguments.map((a) => ({
												parameter: a.parameter,
												square: at(a.variable),
											})),
										},
						),
						threat: pattern.plan.threat.reduce(
							(sum, t) => sum + threatTerm(board, side, t, at),
							0,
						),
					},
	};
}

function threatTerm(
	board: Tactics,
	side: Side,
	term: ThreatTerm,
	at: (name: string) => Square,
): number {
	switch (term.kind) {
		case "constant":
			return term.centipawns;
		case "value-of": {
			const piece = board.pieceAt(at(term.piece));
			return piece === undefined ? 0 : pieceValue(piece.type);
		}
		case "exchange-on":
			return Math.max(0, board.exchange(at(term.square), side));
	}
}

/** What running a knowledge source on a position gives. */
export type KnowledgeSourceRun = {
	readonly matches: readonly Match[];
	/** Its matches' plans, best threat first, the first proposed on a tie; one of any two with the same steps. */
	readonly plans: readonly Plan[];
};

/**
 * Runs every pattern of the knowledge source on the position, with its parameters fixed to `given`. The
 * engine must already be read (`parseEngine`), so every name it uses is there.
 */
export function runKnowledgeSource(
	position: Position,
	source: KnowledgeSource,
	patterns: readonly Pattern[],
	given: readonly {
		readonly parameter: string;
		readonly square: Square;
	}[] = [],
): KnowledgeSourceRun {
	const board = tactics(position);
	const fixed = new Map(given.map((g) => [g.parameter, g.square]));
	const matches = source.patterns.flatMap((name) => {
		const pattern = patterns.find((p) => p.name === name);
		return pattern === undefined ? [] : matchPattern(board, pattern, fixed);
	});
	const best = new Map<string, Plan>();
	for (const m of matches) {
		if (m.plan === null) continue;
		const key = JSON.stringify(m.plan.steps);
		const seen = best.get(key);
		if (seen === undefined || m.plan.threat > seen.threat)
			best.set(key, m.plan);
	}
	const plans = [...best.values()];
	const firstSeen = (p: Plan) =>
		matches.findIndex((m) => m.plan !== null && sameSteps(m.plan, p));
	plans.sort((a, b) => b.threat - a.threat || firstSeen(a) - firstSeen(b));
	return { matches, plans };
}

function sameSteps(a: Plan, b: Plan): boolean {
	return JSON.stringify(a.steps) === JSON.stringify(b.steps);
}
