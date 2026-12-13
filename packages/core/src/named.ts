import { type Engine, rule } from "./engine.ts";
import type { KnowledgeSource, Pattern } from "./pattern.ts";

/**
 * Minimax to depth 3, as rules: an engine an editor can start from. Each node is expanded, its children
 * visited in move order, and its evaluation taken from theirs, or statically at depth 0 or game over. The
 * last rule needs children, or a root with no moves would match it for ever.
 */
export const MINIMAX: Engine = {
	rules: [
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
	],
	patterns: [],
	knowledgeSources: [],
};

/** A mate threat is worth more than any material, short of a mate evaluation. */
const MATE_THREAT = 20_000;

/**
 * The patterns chessalyzer comes with, after PARADISE's (Wilkins, 1979): an editor adds a copy of one to an
 * engine, and may change it there.
 */
export const NAMED_PATTERNS: readonly Pattern[] = [
	{
		name: "mate in one",
		variables: [
			{ name: "P", domain: "our-piece" },
			{ name: "SQ", domain: "square" },
		],
		relations: [{ kind: "mates", piece: "P", square: "SQ", negated: false }],
		assertions: [{ claim: "threatens-mate", subject: null }],
		plan: {
			steps: [{ kind: "move", piece: "P", square: "SQ" }],
			threat: [{ kind: "constant", centipawns: MATE_THREAT }],
		},
	},
	{
		name: "en prise",
		variables: [
			{ name: "X", domain: "their-piece" },
			{ name: "P", domain: "our-piece" },
		],
		relations: [
			{ kind: "en-prise", piece: "X", negated: false },
			{ kind: "can-move-to", piece: "P", square: "X", negated: false },
		],
		assertions: [{ claim: "en-prise", subject: "X" }],
		plan: {
			steps: [{ kind: "move", piece: "P", square: "X" }],
			threat: [{ kind: "exchange-on", square: "X" }],
		},
	},
	{
		name: "trapped piece",
		variables: [
			{ name: "X", domain: "their-piece" },
			{ name: "A", domain: "our-piece" },
			{ name: "SQ", domain: "square" },
		],
		relations: [
			{ kind: "attacks", piece: "A", square: "X", negated: false },
			{ kind: "can-move-to", piece: "X", square: "SQ", negated: true },
			{ kind: "safe-for", piece: "X", square: "SQ", negated: true },
			{ kind: "safe-for", piece: "X", square: "X", negated: true },
		],
		assertions: [{ claim: "trapped", subject: "X" }],
		plan: {
			steps: [
				{
					kind: "goal",
					knowledgeSource: "safe capture of",
					arguments: [{ parameter: "X", variable: "X" }],
				},
			],
			threat: [{ kind: "value-of", piece: "X" }],
		},
	},
	{
		name: "safe capture",
		variables: [
			{ name: "P", domain: "our-piece" },
			{ name: "X", domain: "their-piece" },
		],
		relations: [
			{ kind: "can-move-to", piece: "P", square: "X", negated: false },
			{ kind: "safe-for", piece: "P", square: "X", negated: false },
		],
		assertions: [],
		plan: {
			steps: [{ kind: "move", piece: "P", square: "X" }],
			threat: [{ kind: "value-of", piece: "X" }],
		},
	},
	{
		name: "safe move",
		variables: [
			{ name: "P", domain: "our-piece" },
			{ name: "SQ", domain: "square" },
		],
		relations: [
			{ kind: "can-move-to", piece: "P", square: "SQ", negated: false },
			{ kind: "safe-for", piece: "P", square: "SQ", negated: false },
		],
		assertions: [],
		plan: {
			steps: [{ kind: "move", piece: "P", square: "SQ" }],
			threat: [],
		},
	},
	{
		name: "pin to king",
		variables: [
			{ name: "P", domain: "our-piece" },
			{ name: "X", domain: "their-piece" },
			{ name: "K", domain: "their-king" },
		],
		relations: [
			{ kind: "pins", piece: "P", pinned: "X", behind: "K", negated: false },
		],
		assertions: [{ claim: "pinned", subject: "X" }],
		plan: null,
	},
];

/** Knowledge sources made of the named patterns, which an engine gets along with the patterns they list. */
export const NAMED_KNOWLEDGE_SOURCES: readonly KnowledgeSource[] = [
	{
		name: "threats",
		parameters: [],
		patterns: ["mate in one", "en prise", "trapped piece", "pin to king"],
	},
	{
		name: "safe capture of",
		parameters: [{ name: "X", domain: "their-piece" }],
		patterns: ["safe capture"],
	},
	{
		name: "safe move to",
		parameters: [
			{ name: "P", domain: "our-piece" },
			{ name: "SQ", domain: "square" },
		],
		patterns: ["safe move"],
	},
];

/**
 * A pattern-based engine after PARADISE, as rules: an engine an editor can start from. At the root it runs
 * the threats knowledge source, whose patterns propose plans, and follows them best threat first: each plan's
 * moves are played, every reply looked at, and the plan's next step taken against each, until the plan runs
 * out and the position is evaluated statically. It stops, choosing the move proven best, as soon as nothing
 * left could beat it (PARADISE's DISPROVE-REST), or when every plan has been tried. With no plan at all, it
 * looks one move ahead.
 */
export const PARADISE: Engine = {
	rules: [
		rule(
			[
				{ kind: "is-root" },
				{ kind: "chosen-move-not-set" },
				{ kind: "knowledge-source-not-run", knowledgeSource: "threats" },
			],
			[
				{ kind: "run-knowledge-source", knowledgeSource: "threats" },
				{ kind: "evaluate-with-threats" },
			],
		),
		rule(
			[
				{ kind: "is-root" },
				{ kind: "chosen-move-not-set" },
				{ kind: "best-child-separated" },
			],
			[{ kind: "evaluate-from-children" }, { kind: "choose-best-child" }],
		),
		rule(
			[
				{ kind: "is-root" },
				{ kind: "chosen-move-not-set" },
				{ kind: "has-untried-plan" },
			],
			[{ kind: "follow-best-untried-plan" }],
		),
		rule(
			[
				{ kind: "is-root" },
				{ kind: "chosen-move-not-set" },
				{ kind: "no-children" },
			],
			[{ kind: "expand" }],
		),
		rule(
			[
				{ kind: "is-root" },
				{ kind: "chosen-move-not-set" },
				{ kind: "some-child-not-evaluated" },
			],
			[{ kind: "go-to-first-unevaluated-child" }],
		),
		rule(
			[
				{ kind: "is-root" },
				{ kind: "chosen-move-not-set" },
				{ kind: "every-child-evaluated" },
			],
			[{ kind: "evaluate-from-children" }, { kind: "choose-best-child" }],
		),
		rule(
			[
				{ kind: "other-side-to-move" },
				{ kind: "game-ongoing" },
				{ kind: "no-children" },
			],
			[{ kind: "expand" }],
		),
		rule(
			[
				{ kind: "plan-side-to-move" },
				{ kind: "plan-step-left" },
				{ kind: "game-ongoing" },
				{ kind: "no-children" },
			],
			[{ kind: "take-plan-step" }],
		),
		rule(
			[{ kind: "not-evaluated" }, { kind: "some-child-not-evaluated" }],
			[{ kind: "go-to-first-unevaluated-child" }],
		),
		rule(
			[{ kind: "not-evaluated" }, { kind: "no-children" }],
			[{ kind: "evaluate-statically" }, { kind: "go-to-parent" }],
		),
		rule(
			[{ kind: "not-evaluated" }, { kind: "every-child-evaluated" }],
			[{ kind: "evaluate-from-children" }, { kind: "go-to-parent" }],
		),
	],
	patterns: NAMED_PATTERNS,
	knowledgeSources: NAMED_KNOWLEDGE_SOURCES,
};

/** The engines a new database starts with, by name. */
export const STARTER_ENGINES: readonly { name: string; engine: Engine }[] = [
	{ name: "minimax", engine: MINIMAX },
	{ name: "paradise", engine: PARADISE },
];
