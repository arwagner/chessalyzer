import {
	type Engine,
	type KnowledgeSource,
	NAMED_KNOWLEDGE_SOURCES,
	NAMED_PATTERNS,
	type Pattern,
} from "@chessalyzer/core";

/** Pure changes to an engine the editor makes on its page, kept apart from the page so they can be tested. */

export function componentCount(engine: Engine): number {
	return (
		engine.rules.length +
		engine.patterns.length +
		engine.knowledgeSources.length
	);
}

/** `base`, or `base 2`, `base 3`, ... whichever is first not taken. */
export function uniqueName(taken: readonly string[], base: string): string {
	if (!taken.includes(base)) return base;
	for (let i = 2; ; i++) {
		const name = `${base} ${i}`;
		if (!taken.includes(name)) return name;
	}
}

/** A pattern with a starting relation, so it reads as soon as it is added. */
export function newPattern(engine: Engine): Engine {
	const name = uniqueName(
		engine.patterns.map((p) => p.name),
		"new pattern",
	);
	return {
		...engine,
		patterns: [
			...engine.patterns,
			{
				name,
				variables: [{ name: "X", domain: "their-piece" }],
				relations: [{ kind: "en-prise", piece: "X", negated: false }],
				assertions: [],
				plan: null,
			},
		],
	};
}

export function newKnowledgeSource(engine: Engine): Engine {
	const name = uniqueName(
		engine.knowledgeSources.map((s) => s.name),
		"new knowledge source",
	);
	return {
		...engine,
		knowledgeSources: [
			...engine.knowledgeSources,
			{ name, parameters: [], patterns: [] },
		],
	};
}

/**
 * Copies a named pattern into the engine, with the named knowledge sources its goals run and their patterns,
 * so the copy reads. A pattern or knowledge source of the same name already there is kept and used instead,
 * except the pattern asked for, whose copy takes the next free name.
 */
export function addNamedPattern(engine: Engine, name: string): Engine {
	const pattern = NAMED_PATTERNS.find((p) => p.name === name);
	if (pattern === undefined) return engine;
	const copy = {
		...pattern,
		name: uniqueName(
			engine.patterns.map((p) => p.name),
			pattern.name,
		),
	};
	return withGoalsOf(
		{ ...engine, patterns: [...engine.patterns, copy] },
		pattern,
	);
}

/** Copies a named knowledge source into the engine, with the patterns it lists, kept as in `addNamedPattern`. */
export function addNamedKnowledgeSource(engine: Engine, name: string): Engine {
	const source = NAMED_KNOWLEDGE_SOURCES.find((s) => s.name === name);
	if (source === undefined) return engine;
	const copy = {
		...source,
		name: uniqueName(
			engine.knowledgeSources.map((s) => s.name),
			source.name,
		),
	};
	return withPatternsOf(
		{ ...engine, knowledgeSources: [...engine.knowledgeSources, copy] },
		source,
	);
}

function withGoalsOf(engine: Engine, pattern: Pattern): Engine {
	let next = engine;
	for (const step of pattern.plan?.steps ?? []) {
		if (step.kind !== "goal") continue;
		if (next.knowledgeSources.some((s) => s.name === step.knowledgeSource)) {
			continue;
		}
		const source = NAMED_KNOWLEDGE_SOURCES.find(
			(s) => s.name === step.knowledgeSource,
		);
		if (source === undefined) continue;
		next = withPatternsOf(
			{ ...next, knowledgeSources: [...next.knowledgeSources, source] },
			source,
		);
	}
	return next;
}

function withPatternsOf(engine: Engine, source: KnowledgeSource): Engine {
	let next = engine;
	for (const name of source.patterns) {
		if (next.patterns.some((p) => p.name === name)) continue;
		const pattern = NAMED_PATTERNS.find((p) => p.name === name);
		if (pattern === undefined) continue;
		next = withGoalsOf(
			{ ...next, patterns: [...next.patterns, pattern] },
			pattern,
		);
	}
	return next;
}

export function replacePattern(
	engine: Engine,
	name: string,
	pattern: Pattern,
): Engine {
	return {
		...engine,
		patterns: engine.patterns.map((p) => (p.name === name ? pattern : p)),
	};
}

export function replaceKnowledgeSource(
	engine: Engine,
	name: string,
	source: KnowledgeSource,
): Engine {
	return {
		...engine,
		knowledgeSources: engine.knowledgeSources.map((s) =>
			s.name === name ? source : s,
		),
	};
}

/** Renames a pattern, and every knowledge source that lists it. */
export function renamePattern(
	engine: Engine,
	from: string,
	to: string,
): Engine {
	return {
		...engine,
		patterns: engine.patterns.map((p) =>
			p.name === from ? { ...p, name: to } : p,
		),
		knowledgeSources: engine.knowledgeSources.map((s) => ({
			...s,
			patterns: s.patterns.map((p) => (p === from ? to : p)),
		})),
	};
}

/** Renames a knowledge source, and every rule and goal that names it. */
export function renameKnowledgeSource(
	engine: Engine,
	from: string,
	to: string,
): Engine {
	const named = <T extends object>(part: T): T =>
		"knowledgeSource" in part && part.knowledgeSource === from
			? { ...part, knowledgeSource: to }
			: part;
	return {
		rules: engine.rules.map((r) => ({
			...r,
			prerequisites: r.prerequisites.map(named),
			actions: r.actions.map(named),
		})),
		patterns: engine.patterns.map((p) =>
			p.plan === null
				? p
				: { ...p, plan: { ...p.plan, steps: p.plan.steps.map(named) } },
		),
		knowledgeSources: engine.knowledgeSources.map((s) =>
			s.name === from ? { ...s, name: to } : s,
		),
	};
}

/** The knowledge sources that list the pattern. */
export function patternUsers(engine: Engine, name: string): string[] {
	return engine.knowledgeSources
		.filter((s) => s.patterns.includes(name))
		.map((s) => `knowledge source ${s.name}`);
}

/** The rules and patterns that name the knowledge source, in words. */
export function knowledgeSourceUsers(engine: Engine, name: string): string[] {
	const rules = engine.rules.flatMap((r, i) =>
		[...r.prerequisites, ...r.actions].some(
			(part) => "knowledgeSource" in part && part.knowledgeSource === name,
		)
			? [`rule ${i + 1}`]
			: [],
	);
	const patterns = engine.patterns
		.filter((p) =>
			(p.plan?.steps ?? []).some(
				(s) => s.kind === "goal" && s.knowledgeSource === name,
			),
		)
		.map((p) => `pattern ${p.name}`);
	return [...rules, ...patterns];
}

export type Removal =
	| { readonly ok: true; readonly engine: Engine }
	| { readonly ok: false; readonly message: string };

/** Refused while a knowledge source still lists the pattern, so nothing is left naming what is gone. */
export function removePattern(engine: Engine, name: string): Removal {
	const users = patternUsers(engine, name);
	if (users.length > 0) {
		return { ok: false, message: `${name} is used by ${users.join(", ")}` };
	}
	return {
		ok: true,
		engine: {
			...engine,
			patterns: engine.patterns.filter((p) => p.name !== name),
		},
	};
}

/** Refused while a rule or goal still names the knowledge source. */
export function removeKnowledgeSource(engine: Engine, name: string): Removal {
	const users = knowledgeSourceUsers(engine, name);
	if (users.length > 0) {
		return { ok: false, message: `${name} is used by ${users.join(", ")}` };
	}
	return {
		ok: true,
		engine: {
			...engine,
			knowledgeSources: engine.knowledgeSources.filter((s) => s.name !== name),
		},
	};
}

/** Renames a pattern variable everywhere the pattern uses it. */
export function renameVariable(
	pattern: Pattern,
	from: string,
	to: string,
): Pattern {
	const swap = (v: string) => (v === from ? to : v);
	const fields = <T extends object>(part: T, names: readonly string[]): T => {
		const record = { ...part } as Record<string, unknown>;
		for (const n of names) {
			if (typeof record[n] === "string") record[n] = swap(record[n] as string);
		}
		return record as T;
	};
	return {
		...pattern,
		variables: pattern.variables.map((v) => ({ ...v, name: swap(v.name) })),
		relations: pattern.relations.map((r) =>
			fields(r, ["piece", "square", "pinned", "behind"]),
		),
		assertions: pattern.assertions.map((a) => ({
			...a,
			subject: a.subject === null ? null : swap(a.subject),
		})),
		plan:
			pattern.plan === null
				? null
				: {
						steps: pattern.plan.steps.map((s) =>
							s.kind === "move"
								? fields(s, ["piece", "square"])
								: {
										...s,
										arguments: s.arguments.map((a) => ({
											...a,
											variable: swap(a.variable),
										})),
									},
						),
						threat: pattern.plan.threat.map((t) =>
							fields(t, ["piece", "square"]),
						),
					},
	};
}
