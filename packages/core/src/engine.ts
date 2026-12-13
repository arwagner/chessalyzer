import type { Claim, KnowledgeSource, Pattern } from "./pattern.ts";
import { CLAIMS } from "./pattern.ts";
import { parsePatterns } from "./patternParse.ts";
import type { Side } from "./position.ts";

/** What a rule matches against the current node. Every one is about that node alone. */
export type Prerequisite =
	| { readonly kind: "is-root" }
	| { readonly kind: "depth-unset" }
	| { readonly kind: "depth-is"; readonly depth: number }
	| { readonly kind: "depth-more-than"; readonly depth: number }
	| { readonly kind: "game-ongoing" }
	| { readonly kind: "game-over" }
	| { readonly kind: "no-children" }
	| { readonly kind: "has-children" }
	| { readonly kind: "evaluated" }
	| { readonly kind: "not-evaluated" }
	| { readonly kind: "every-child-evaluated" }
	| { readonly kind: "some-child-not-evaluated" }
	| { readonly kind: "side-to-move"; readonly side: Side }
	| { readonly kind: "chosen-move-set" }
	| { readonly kind: "chosen-move-not-set" }
	| { readonly kind: "knowledge-source-run"; readonly knowledgeSource: string }
	| {
			readonly kind: "knowledge-source-not-run";
			readonly knowledgeSource: string;
	  }
	| { readonly kind: "has-assertion"; readonly claim: Claim }
	| { readonly kind: "has-untried-plan" }
	| { readonly kind: "no-untried-plan" }
	| { readonly kind: "following-plan" }
	| { readonly kind: "not-following-plan" }
	/** Following a plan, with the plan's side to move: the offense. */
	| { readonly kind: "plan-side-to-move" }
	/** Following a plan, with the other side to move: the defense. */
	| { readonly kind: "other-side-to-move" }
	| { readonly kind: "plan-step-left" }
	| { readonly kind: "no-plan-step-left" }
	/**
	 * The child proven best for the side to move is proven at least as good as every other child, and every
	 * untried plan, could still turn out: nothing else can beat it.
	 */
	| { readonly kind: "best-child-separated" };

/** What a rule does when it matches, to the current node unless it says otherwise. */
export type AnalysisAction =
	| { readonly kind: "set-depth"; readonly depth: number }
	| { readonly kind: "expand" }
	| { readonly kind: "evaluate-statically" }
	| { readonly kind: "evaluate-from-children" }
	| { readonly kind: "go-to-first-unevaluated-child" }
	| { readonly kind: "go-to-parent" }
	| { readonly kind: "choose-best-child" }
	| { readonly kind: "run-knowledge-source"; readonly knowledgeSource: string }
	| { readonly kind: "follow-best-untried-plan" }
	| { readonly kind: "take-plan-step" }
	| { readonly kind: "evaluate-with-threats" }
	| { readonly kind: "go-to-root" }
	| { readonly kind: "go-to-most-promising-child" }
	| { readonly kind: "go-to-second-most-promising-child" }
	| { readonly kind: "back-up-to-root" };

export type Rule = {
	readonly kind: "rule";
	/** All must match. */
	readonly prerequisites: readonly Prerequisite[];
	/** Run in order. */
	readonly actions: readonly AnalysisAction[];
};

/** Its rules in order, the first that matches winning, and the patterns and knowledge sources they use. */
export type Engine = {
	readonly rules: readonly Rule[];
	readonly patterns: readonly Pattern[];
	readonly knowledgeSources: readonly KnowledgeSource[];
};

export const PREREQUISITE_KINDS = [
	"is-root",
	"depth-unset",
	"depth-is",
	"depth-more-than",
	"game-ongoing",
	"game-over",
	"no-children",
	"has-children",
	"evaluated",
	"not-evaluated",
	"every-child-evaluated",
	"some-child-not-evaluated",
	"side-to-move",
	"chosen-move-set",
	"chosen-move-not-set",
	"knowledge-source-run",
	"knowledge-source-not-run",
	"has-assertion",
	"has-untried-plan",
	"no-untried-plan",
	"following-plan",
	"not-following-plan",
	"plan-side-to-move",
	"other-side-to-move",
	"plan-step-left",
	"no-plan-step-left",
	"best-child-separated",
] as const satisfies readonly Prerequisite["kind"][];

export const ACTION_KINDS = [
	"set-depth",
	"expand",
	"evaluate-statically",
	"evaluate-from-children",
	"go-to-first-unevaluated-child",
	"go-to-parent",
	"choose-best-child",
	"run-knowledge-source",
	"follow-best-untried-plan",
	"take-plan-step",
	"evaluate-with-threats",
	"go-to-root",
	"go-to-most-promising-child",
	"go-to-second-most-promising-child",
	"back-up-to-root",
] as const satisfies readonly AnalysisAction["kind"][];

// Bounds on editor input. A depth past 20 could never be reached within an analysis budget.
export const MAX_RULES = 100;
export const MAX_PARTS_PER_RULE = 10;
export const MAX_DEPTH_SETTING = 20;

export function rule(
	prerequisites: readonly Prerequisite[],
	actions: readonly AnalysisAction[],
): Rule {
	return { kind: "rule", prerequisites, actions };
}

export type EngineResult =
	| { readonly ok: true; readonly engine: Engine }
	| { readonly ok: false; readonly error: string };

/**
 * Reads an engine from parsed JSON, keeping only the fields each part needs, and refusing one whose rules
 * or goals name a knowledge source or pattern it does not have. A bare list is read as an engine's rules,
 * as engines were kept before they had patterns.
 */
export function parseEngine(value: unknown): EngineResult {
	const record = Array.isArray(value)
		? { rules: value, patterns: [], knowledgeSources: [] }
		: asRecord(value);
	if (record === undefined) return fail("an engine must be an object");
	const read = parsePatterns(
		record.patterns ?? [],
		record.knowledgeSources ?? [],
	);
	if (!read.ok) return read;
	const rules = parseRules(record.rules ?? [], read.knowledgeSources);
	if (!rules.ok) return rules;
	return {
		ok: true,
		engine: {
			rules: rules.rules,
			patterns: read.patterns,
			knowledgeSources: read.knowledgeSources,
		},
	};
}

function parseRules(
	value: unknown,
	sources: readonly KnowledgeSource[],
): { ok: true; rules: Rule[] } | { ok: false; error: string } {
	if (!Array.isArray(value)) return fail("rules must be a list");
	if (value.length > MAX_RULES) {
		return fail(`an engine can have at most ${MAX_RULES} rules`);
	}
	const rules: Rule[] = [];
	for (const [i, item] of value.entries()) {
		const read = parseRule(item, sources);
		if (!read.ok) return fail(`rule ${i + 1}: ${read.error}`);
		rules.push(read.rule);
	}
	return { ok: true, rules };
}

function parseRule(
	value: unknown,
	sources: readonly KnowledgeSource[],
): { ok: true; rule: Rule } | { ok: false; error: string } {
	const record = asRecord(value);
	if (record === undefined || record.kind !== "rule") {
		return fail('a rule must be an object of kind "rule"');
	}
	const prerequisites = parseList(record.prerequisites, "prerequisite", (v) =>
		parsePrerequisite(v, sources),
	);
	if (!prerequisites.ok) return prerequisites;
	const actions = parseList(record.actions, "analysis action", (v) =>
		parseAction(v, sources),
	);
	if (!actions.ok) return actions;
	return {
		ok: true,
		rule: rule(prerequisites.items, actions.items),
	};
}

function parseList<T>(
	value: unknown,
	name: string,
	parse: (value: unknown) => T | string,
): { ok: true; items: T[] } | { ok: false; error: string } {
	if (!Array.isArray(value) || value.length === 0) {
		return fail(`a rule needs at least one ${name}`);
	}
	if (value.length > MAX_PARTS_PER_RULE) {
		return fail(`a rule can have at most ${MAX_PARTS_PER_RULE} of each part`);
	}
	const items: T[] = [];
	for (const item of value) {
		const read = parse(item);
		if (typeof read === "string") return fail(read);
		items.push(read);
	}
	return { ok: true, items };
}

function parsePrerequisite(
	value: unknown,
	sources: readonly KnowledgeSource[],
): Prerequisite | string {
	const record = asRecord(value);
	const kind = record?.kind;
	if (!isOneOf(PREREQUISITE_KINDS, kind)) return "unknown prerequisite";
	switch (kind) {
		case "depth-is":
		case "depth-more-than": {
			const depth = depthSetting(record?.depth);
			return typeof depth === "string" ? depth : { kind, depth };
		}
		case "side-to-move": {
			const side = record?.side;
			return side === "w" || side === "b"
				? { kind, side }
				: 'side must be "w" or "b"';
		}
		case "knowledge-source-run":
		case "knowledge-source-not-run": {
			const name = knowledgeSourceSetting(record?.knowledgeSource, sources);
			return name.ok ? { kind, knowledgeSource: name.name } : name.error;
		}
		case "has-assertion": {
			const claim = record?.claim;
			return isOneOf(CLAIMS, claim) ? { kind, claim } : "unknown claim";
		}
		default:
			return { kind };
	}
}

function parseAction(
	value: unknown,
	sources: readonly KnowledgeSource[],
): AnalysisAction | string {
	const record = asRecord(value);
	const kind = record?.kind;
	if (!isOneOf(ACTION_KINDS, kind)) return "unknown analysis action";
	if (kind === "set-depth") {
		const depth = depthSetting(record?.depth);
		return typeof depth === "string" ? depth : { kind, depth };
	}
	if (kind === "run-knowledge-source") {
		const name = knowledgeSourceSetting(record?.knowledgeSource, sources);
		if (!name.ok) return name.error;
		const source = sources.find((s) => s.name === name.name);
		if (source !== undefined && source.parameters.length > 0) {
			return `knowledge source ${name.name} has parameters, so only a goal can run it`;
		}
		return { kind, knowledgeSource: name.name };
	}
	return { kind };
}

function knowledgeSourceSetting(
	value: unknown,
	sources: readonly KnowledgeSource[],
): { ok: true; name: string } | { ok: false; error: string } {
	if (typeof value !== "string") {
		return fail("knowledgeSource must be the name of a knowledge source");
	}
	if (!sources.some((s) => s.name === value)) {
		return fail(`no knowledge source is named ${value}`);
	}
	return { ok: true, name: value };
}

function depthSetting(value: unknown): number | string {
	return typeof value === "number" &&
		Number.isInteger(value) &&
		value >= 0 &&
		value <= MAX_DEPTH_SETTING
		? value
		: `depth must be a whole number from 0 to ${MAX_DEPTH_SETTING}`;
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

function fail(error: string): { ok: false; error: string } {
	return { ok: false, error };
}
