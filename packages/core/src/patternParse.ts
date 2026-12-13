import { MAX_BOUND } from "./evaluate.ts";
import {
	type AssertionTemplate,
	type BoardRelation,
	boundVariables,
	CLAIMS,
	DOMAINS,
	type Domain,
	type KnowledgeSource,
	type Pattern,
	type PatternVariable,
	type PlanTemplate,
	RELATION_ARGUMENTS,
	RELATION_KINDS,
	type StepTemplate,
	type ThreatTerm,
} from "./pattern.ts";

// Bounds on editor input, generous for what a pattern says and small enough that matching stays quick.
export const MAX_PATTERNS = 100;
export const MAX_KNOWLEDGE_SOURCES = 50;
export const MAX_VARIABLES = 6;
export const MAX_RELATIONS = 10;
export const MAX_ASSERTIONS = 5;
export const MAX_PLAN_STEPS = 6;
export const MAX_THREAT_TERMS = 5;
export const MAX_PARAMETERS = 4;
export const MAX_NAME_LENGTH = 40;

const VARIABLE_NAME = /^[A-Za-z][A-Za-z0-9]{0,15}$/;

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export type PatternsResult =
	| {
			readonly ok: true;
			readonly patterns: Pattern[];
			readonly knowledgeSources: KnowledgeSource[];
	  }
	| { readonly ok: false; readonly error: string };

/**
 * Reads an engine's patterns and knowledge sources together, since each refers to the other: a knowledge
 * source lists patterns, and a pattern's goals name knowledge sources.
 */
export function parsePatterns(
	patternsValue: unknown,
	sourcesValue: unknown,
): PatternsResult {
	if (!Array.isArray(patternsValue)) return fail("patterns must be a list");
	if (patternsValue.length > MAX_PATTERNS) {
		return fail(`an engine can have at most ${MAX_PATTERNS} patterns`);
	}
	if (!Array.isArray(sourcesValue)) {
		return fail("knowledgeSources must be a list");
	}
	if (sourcesValue.length > MAX_KNOWLEDGE_SOURCES) {
		return fail(
			`an engine can have at most ${MAX_KNOWLEDGE_SOURCES} knowledge sources`,
		);
	}
	const patterns: Pattern[] = [];
	for (const item of patternsValue) {
		const read = parsePattern(item);
		if (!read.ok) return fail(`pattern ${nameOf(item)}: ${read.error}`);
		if (patterns.some((p) => p.name === read.value.name)) {
			return fail(`two patterns are named ${read.value.name}`);
		}
		patterns.push(read.value);
	}
	const sources: KnowledgeSource[] = [];
	for (const item of sourcesValue) {
		const read = parseSource(item, patterns);
		if (!read.ok)
			return fail(`knowledge source ${nameOf(item)}: ${read.error}`);
		if (sources.some((s) => s.name === read.value.name)) {
			return fail(`two knowledge sources are named ${read.value.name}`);
		}
		sources.push(read.value);
	}
	for (const pattern of patterns) {
		const error = goalError(pattern, sources);
		if (error !== null) return fail(`pattern ${pattern.name}: ${error}`);
	}
	return { ok: true, patterns, knowledgeSources: sources };
}

function nameOf(value: unknown): string {
	const name = asRecord(value)?.name;
	return typeof name === "string" ? name : "(unnamed)";
}

function parseName(value: unknown, what: string): Result<string> {
	if (typeof value !== "string") return fail(`${what} needs a name`);
	const name = value.trim();
	if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
		return fail(`a name is 1 to ${MAX_NAME_LENGTH} characters`);
	}
	return { ok: true, value: name };
}

function parseVariables(value: unknown, what: string, max: number) {
	if (!Array.isArray(value))
		return fail<PatternVariable[]>(`${what} must be a list`);
	if (value.length > max)
		return fail<PatternVariable[]>(`at most ${max} ${what}`);
	const variables: PatternVariable[] = [];
	for (const item of value) {
		const record = asRecord(item);
		const name = record?.name;
		if (typeof name !== "string" || !VARIABLE_NAME.test(name)) {
			return fail<PatternVariable[]>(
				"a variable's name is a letter then up to 15 letters or digits",
			);
		}
		if (variables.some((v) => v.name === name)) {
			return fail<PatternVariable[]>(`two variables are named ${name}`);
		}
		const domain = record?.domain;
		if (!isOneOf(DOMAINS, domain)) {
			return fail<PatternVariable[]>(`variable ${name} has an unknown domain`);
		}
		variables.push({ name, domain });
	}
	return { ok: true as const, value: variables };
}

function parsePattern(value: unknown): Result<Pattern> {
	const record = asRecord(value);
	if (record === undefined) return fail("a pattern must be an object");
	const name = parseName(record.name, "a pattern");
	if (!name.ok) return name;
	const variables = parseVariables(
		record.variables,
		"variables",
		MAX_VARIABLES,
	);
	if (!variables.ok) return variables;
	const domainOf = (v: unknown): Domain | undefined =>
		variables.value.find((x) => x.name === v)?.domain;

	if (!Array.isArray(record.relations) || record.relations.length === 0) {
		return fail("a pattern needs at least one board relation");
	}
	if (record.relations.length > MAX_RELATIONS) {
		return fail(`at most ${MAX_RELATIONS} board relations`);
	}
	const relations: BoardRelation[] = [];
	for (const item of record.relations) {
		const read = parseRelation(item, domainOf);
		if (!read.ok) return read;
		relations.push(read.value);
	}
	const pattern = {
		name: name.value,
		variables: variables.value,
		relations,
		assertions: [] as AssertionTemplate[],
		plan: null as PlanTemplate | null,
	};
	const used = new Set(
		relations.flatMap((r) =>
			RELATION_ARGUMENTS[r.kind].map(
				(a) => (r as unknown as Record<string, string>)[a.name],
			),
		),
	);
	for (const v of variables.value) {
		if (!used.has(v.name))
			return fail(`variable ${v.name} is in no board relation`);
	}
	const bound = boundVariables(pattern);
	const isBound = (v: unknown): v is string =>
		typeof v === "string" && bound.has(v);

	const assertions = record.assertions ?? [];
	if (!Array.isArray(assertions)) return fail("assertions must be a list");
	if (assertions.length > MAX_ASSERTIONS) {
		return fail(`at most ${MAX_ASSERTIONS} assertions`);
	}
	for (const item of assertions) {
		const a = asRecord(item);
		if (!isOneOf(CLAIMS, a?.claim)) return fail("unknown claim");
		const subject = a?.subject ?? null;
		if (subject !== null && !isBound(subject)) {
			return fail(
				"an assertion's subject must be a variable every match gives a piece or square, or none",
			);
		}
		pattern.assertions.push({ claim: a.claim, subject });
	}

	if (record.plan !== undefined && record.plan !== null) {
		const plan = parsePlan(record.plan, isBound, domainOf);
		if (!plan.ok) return plan;
		pattern.plan = plan.value;
	}
	return { ok: true, value: pattern };
}

function parseRelation(
	value: unknown,
	domainOf: (v: unknown) => Domain | undefined,
): Result<BoardRelation> {
	const record = asRecord(value);
	const kind = record?.kind;
	if (record === undefined || !isOneOf(RELATION_KINDS, kind)) {
		return fail("unknown board relation");
	}
	const relation: Record<string, unknown> = {
		kind,
		negated: record.negated === true,
	};
	for (const argument of RELATION_ARGUMENTS[kind]) {
		const v = record[argument.name];
		const domain = domainOf(v);
		if (domain === undefined) {
			return fail(`${kind} needs a variable for its ${argument.name}`);
		}
		if (argument.piece && domain === "square") {
			return fail(`${kind} needs a piece for its ${argument.name}`);
		}
		relation[argument.name] = v;
	}
	if (kind === "exchange-at-least") {
		const c = record.centipawns;
		if (!isCentipawns(c)) return fail(centipawnsError());
		relation.centipawns = c;
	}
	return { ok: true, value: relation as BoardRelation };
}

function parsePlan(
	value: unknown,
	isBound: (v: unknown) => v is string,
	domainOf: (v: unknown) => Domain | undefined,
): Result<PlanTemplate> {
	const record = asRecord(value);
	if (record === undefined) return fail("a plan must be an object");
	const { steps, threat } = record;
	if (!Array.isArray(steps) || steps.length === 0) {
		return fail("a plan needs at least one step");
	}
	if (steps.length > MAX_PLAN_STEPS) {
		return fail(`a plan has at most ${MAX_PLAN_STEPS} steps`);
	}
	const read: StepTemplate[] = [];
	for (const item of steps) {
		const s = asRecord(item);
		if (s?.kind === "move") {
			if (!isBound(s.piece) || !isBound(s.square)) {
				return fail("a move step needs a piece and a square every match gives");
			}
			const domain = domainOf(s.piece);
			if (domain !== "our-piece" && domain !== "our-king") {
				return fail("a move step moves one of the side to move's pieces");
			}
			read.push({ kind: "move", piece: s.piece, square: s.square });
		} else if (s?.kind === "goal") {
			if (typeof s.knowledgeSource !== "string") {
				return fail("a goal names a knowledge source");
			}
			if (!Array.isArray(s.arguments))
				return fail("a goal's arguments must be a list");
			const args: { parameter: string; variable: string }[] = [];
			for (const a of s.arguments) {
				const arg = asRecord(a);
				if (typeof arg?.parameter !== "string" || !isBound(arg.variable)) {
					return fail(
						"a goal gives each parameter a variable every match gives a piece or square",
					);
				}
				args.push({ parameter: arg.parameter, variable: arg.variable });
			}
			read.push({
				kind: "goal",
				knowledgeSource: s.knowledgeSource,
				arguments: args,
			});
		} else {
			return fail('a step is of kind "move" or "goal"');
		}
	}
	if (!Array.isArray(threat)) return fail("a plan's threat must be a list");
	if (threat.length > MAX_THREAT_TERMS) {
		return fail(`a threat has at most ${MAX_THREAT_TERMS} terms`);
	}
	const terms: ThreatTerm[] = [];
	for (const item of threat) {
		const t = asRecord(item);
		if (t?.kind === "constant") {
			if (!isCentipawns(t.centipawns)) return fail(centipawnsError());
			terms.push({ kind: "constant", centipawns: t.centipawns });
		} else if (t?.kind === "value-of") {
			if (!isBound(t.piece) || domainOf(t.piece) === "square") {
				return fail("value of needs a piece every match gives");
			}
			terms.push({ kind: "value-of", piece: t.piece });
		} else if (t?.kind === "exchange-on") {
			if (!isBound(t.square)) {
				return fail("exchange on needs a square every match gives");
			}
			terms.push({ kind: "exchange-on", square: t.square });
		} else {
			return fail('a threat term is "constant", "value-of" or "exchange-on"');
		}
	}
	return { ok: true, value: { steps: read, threat: terms } };
}

function parseSource(
	value: unknown,
	patterns: readonly Pattern[],
): Result<KnowledgeSource> {
	const record = asRecord(value);
	if (record === undefined) return fail("a knowledge source must be an object");
	const name = parseName(record.name, "a knowledge source");
	if (!name.ok) return name;
	const parameters = parseVariables(
		record.parameters ?? [],
		"parameters",
		MAX_PARAMETERS,
	);
	if (!parameters.ok) return parameters;
	const listed = record.patterns;
	if (!Array.isArray(listed) || !listed.every((p) => typeof p === "string")) {
		return fail("patterns must be a list of pattern names");
	}
	if (listed.length > MAX_PATTERNS)
		return fail(`at most ${MAX_PATTERNS} patterns`);
	for (const p of listed) {
		const pattern = patterns.find((x) => x.name === p);
		if (pattern === undefined) return fail(`no pattern is named ${p}`);
		for (const parameter of parameters.value) {
			const v = pattern.variables.find((x) => x.name === parameter.name);
			if (v !== undefined && v.domain !== parameter.domain) {
				return fail(
					`parameter ${parameter.name} is ${parameter.domain}, but pattern ${p} has it as ${v.domain}`,
				);
			}
		}
	}
	return {
		ok: true,
		value: {
			name: name.value,
			parameters: parameters.value,
			patterns: [...new Set(listed as string[])],
		},
	};
}

function goalError(
	pattern: Pattern,
	sources: readonly KnowledgeSource[],
): string | null {
	for (const step of pattern.plan?.steps ?? []) {
		if (step.kind !== "goal") continue;
		const source = sources.find((s) => s.name === step.knowledgeSource);
		if (source === undefined) {
			return `no knowledge source is named ${step.knowledgeSource}`;
		}
		const given = step.arguments.map((a) => a.parameter);
		const wanted = source.parameters.map((p) => p.name);
		if (
			given.length !== wanted.length ||
			!wanted.every((w) => given.includes(w))
		) {
			return `a goal of ${source.name} gives each of its parameters (${wanted.join(", ") || "none"}) once`;
		}
		for (const a of step.arguments) {
			const domain = pattern.variables.find(
				(v) => v.name === a.variable,
			)?.domain;
			const parameter = source.parameters.find((p) => p.name === a.parameter);
			if (domain !== parameter?.domain) {
				return `${a.variable} is not ${parameter?.domain}, as parameter ${a.parameter} of ${source.name} is`;
			}
		}
	}
	return null;
}

function isCentipawns(value: unknown): value is number {
	return (
		typeof value === "number" &&
		Number.isInteger(value) &&
		Math.abs(value) <= MAX_BOUND
	);
}

function centipawnsError(): string {
	return `centipawns must be a whole number from -${MAX_BOUND} to ${MAX_BOUND}`;
}

function isOneOf<T extends string>(
	kinds: readonly T[],
	value: unknown,
): value is T {
	return (kinds as readonly unknown[]).includes(value);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

function fail<T = never>(error: string): Result<T> & { ok: false } {
	return { ok: false, error };
}
