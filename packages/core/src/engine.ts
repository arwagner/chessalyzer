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
	| { readonly kind: "chosen-move-not-set" };

/** What a rule does when it matches, to the current node unless it says otherwise. */
export type AnalysisAction =
	| { readonly kind: "set-depth"; readonly depth: number }
	| { readonly kind: "expand" }
	| { readonly kind: "evaluate-statically" }
	| { readonly kind: "evaluate-from-children" }
	| { readonly kind: "go-to-first-unevaluated-child" }
	| { readonly kind: "go-to-parent" }
	| { readonly kind: "choose-best-child" };

export type Rule = {
	readonly kind: "rule";
	/** All must match. */
	readonly prerequisites: readonly Prerequisite[];
	/** Run in order. */
	readonly actions: readonly AnalysisAction[];
};

/** Every component is a rule for now; the kind leaves room for others. */
export type Component = Rule;

/** An engine's components, in order: the first rule that matches wins. */
export type Engine = readonly Component[];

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
] as const satisfies readonly Prerequisite["kind"][];

export const ACTION_KINDS = [
	"set-depth",
	"expand",
	"evaluate-statically",
	"evaluate-from-children",
	"go-to-first-unevaluated-child",
	"go-to-parent",
	"choose-best-child",
] as const satisfies readonly AnalysisAction["kind"][];

// Bounds on editor input. A depth past 20 could never be reached within an analysis budget.
export const MAX_COMPONENTS = 100;
export const MAX_PARTS_PER_RULE = 10;
export const MAX_DEPTH_SETTING = 20;

/**
 * Minimax to depth 3, as rules: an engine an editor can start from. Each node is expanded, its children
 * visited in move order, and its evaluation taken from theirs, or statically at depth 0 or game over. The
 * last rule needs children, or a root with no moves would match it for ever.
 */
export const MINIMAX: Engine = [
	rule(
		[{ kind: "is-root" }, { kind: "depth-unset" }],
		[{ kind: "set-depth", depth: 3 }],
	),
	rule(
		[{ kind: "not-evaluated" }, { kind: "depth-is", depth: 0 }],
		[{ kind: "evaluate-statically" }, { kind: "go-to-parent" }],
	),
	rule(
		[{ kind: "not-evaluated" }, { kind: "game-over" }],
		[{ kind: "evaluate-statically" }, { kind: "go-to-parent" }],
	),
	rule(
		[{ kind: "not-evaluated" }, { kind: "no-children" }],
		[{ kind: "expand" }],
	),
	rule(
		[{ kind: "some-child-not-evaluated" }],
		[{ kind: "go-to-first-unevaluated-child" }],
	),
	rule(
		[{ kind: "every-child-evaluated" }, { kind: "not-evaluated" }],
		[{ kind: "evaluate-from-children" }, { kind: "go-to-parent" }],
	),
	rule(
		[
			{ kind: "is-root" },
			{ kind: "evaluated" },
			{ kind: "has-children" },
			{ kind: "chosen-move-not-set" },
		],
		[{ kind: "choose-best-child" }],
	),
];

function rule(
	prerequisites: readonly Prerequisite[],
	actions: readonly AnalysisAction[],
): Rule {
	return { kind: "rule", prerequisites, actions };
}

export type EngineResult =
	| { readonly ok: true; readonly engine: Engine }
	| { readonly ok: false; readonly error: string };

/** Reads an engine's components from parsed JSON, keeping only the fields each part needs. */
export function parseEngine(value: unknown): EngineResult {
	if (!Array.isArray(value)) return fail("components must be a list");
	if (value.length > MAX_COMPONENTS) {
		return fail(`an engine can have at most ${MAX_COMPONENTS} components`);
	}
	const engine: Rule[] = [];
	for (const [i, item] of value.entries()) {
		const read = parseRule(item);
		if (!read.ok) return fail(`component ${i + 1}: ${read.error}`);
		engine.push(read.rule);
	}
	return { ok: true, engine };
}

function parseRule(
	value: unknown,
): { ok: true; rule: Rule } | { ok: false; error: string } {
	const record = asRecord(value);
	if (record === undefined || record.kind !== "rule") {
		return fail('a component must be an object of kind "rule"');
	}
	const prerequisites = parseList(record.prerequisites, "prerequisite", (v) =>
		parsePrerequisite(v),
	);
	if (!prerequisites.ok) return prerequisites;
	const actions = parseList(record.actions, "analysis action", (v) =>
		parseAction(v),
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

function parsePrerequisite(value: unknown): Prerequisite | string {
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
		default:
			return { kind };
	}
}

function parseAction(value: unknown): AnalysisAction | string {
	const record = asRecord(value);
	const kind = record?.kind;
	if (!isOneOf(ACTION_KINDS, kind)) return "unknown analysis action";
	if (kind === "set-depth") {
		const depth = depthSetting(record?.depth);
		return typeof depth === "string" ? depth : { kind, depth };
	}
	return { kind };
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
