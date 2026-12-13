import {
	ACTION_KINDS,
	type AnalysisAction,
	type Engine,
	PREREQUISITE_KINDS,
	type Prerequisite,
	type Rule,
} from "@chessalyzer/core";
import { CLAIM_LABELS } from "./patternText.ts";

export type PrerequisiteKind = Prerequisite["kind"];
export type ActionKind = AnalysisAction["kind"];

/** How each part reads, `N` standing for its setting: the words the editor picks from. */
const PREREQUISITE_LABELS: Record<PrerequisiteKind, string> = {
	"is-root": "is the root",
	"depth-unset": "depth is unset",
	"depth-is": "depth is N",
	"depth-more-than": "depth is more than N",
	"game-ongoing": "game is ongoing",
	"game-over": "game is over",
	"no-children": "has no children",
	"has-children": "has children",
	evaluated: "is evaluated",
	"not-evaluated": "is not evaluated",
	"every-child-evaluated": "every child is evaluated",
	"some-child-not-evaluated": "some child is not evaluated",
	"side-to-move": "side to move is N",
	"chosen-move-set": "a chosen move is set",
	"chosen-move-not-set": "no chosen move is set",
	"knowledge-source-run": "knowledge source N has run here",
	"knowledge-source-not-run": "knowledge source N has not run here",
	"has-assertion": "has an assertion that something is N",
	"has-untried-plan": "has an untried plan",
	"no-untried-plan": "has no untried plan",
	"following-plan": "is following a plan",
	"not-following-plan": "is not following a plan",
	"plan-side-to-move": "the plan's side is to move",
	"other-side-to-move": "the plan's other side is to move",
	"plan-step-left": "the plan has a step left",
	"no-plan-step-left": "the plan has no step left",
	"best-child-separated": "the best child can no longer be beaten",
};

const ACTION_LABELS: Record<ActionKind, string> = {
	"set-depth": "set depth to N",
	expand: "expand",
	"evaluate-statically": "evaluate statically",
	"evaluate-from-children": "evaluate from children",
	"go-to-first-unevaluated-child": "go to the first child not evaluated",
	"go-to-parent": "go to parent",
	"choose-best-child": "choose the best child's move",
	"run-knowledge-source": "run knowledge source N",
	"follow-best-untried-plan": "follow the best untried plan",
	"take-plan-step": "take the plan's next step",
	"evaluate-with-threats":
		"evaluate statically, hoping for the best plan's threat",
	"go-to-root": "go to the root",
	"go-to-most-promising-child": "go to the most promising child",
	"go-to-second-most-promising-child": "go to the second most promising child",
	"back-up-to-root": "back up evaluations to the root",
};

/** The vocabulary in the order core lists it, each with what the picker shows for it. */
export const PREREQUISITE_CHOICES = PREREQUISITE_KINDS.map(
	(kind) => [kind, PREREQUISITE_LABELS[kind].replace(" N", " …")] as const,
);
export const ACTION_CHOICES = ACTION_KINDS.map(
	(kind) => [kind, ACTION_LABELS[kind].replace(" N", " …")] as const,
);

export function prerequisiteText(p: Prerequisite): string {
	const label = PREREQUISITE_LABELS[p.kind];
	if (p.kind === "depth-is" || p.kind === "depth-more-than") {
		return label.replace("N", String(p.depth));
	}
	if (p.kind === "side-to-move") {
		return label.replace("N", p.side === "w" ? "White" : "Black");
	}
	if (
		p.kind === "knowledge-source-run" ||
		p.kind === "knowledge-source-not-run"
	) {
		return label.replace("N", p.knowledgeSource);
	}
	if (p.kind === "has-assertion")
		return label.replace("N", CLAIM_LABELS[p.claim]);
	return label;
}

export function actionText(a: AnalysisAction): string {
	if (a.kind === "set-depth") {
		return ACTION_LABELS[a.kind].replace("N", String(a.depth));
	}
	if (a.kind === "run-knowledge-source") {
		return ACTION_LABELS[a.kind].replace("N", a.knowledgeSource);
	}
	return ACTION_LABELS[a.kind];
}

/** A rule as one sentence: its prerequisites, then what it does. */
export function ruleText(rule: Rule): string {
	return `${rule.prerequisites.map(prerequisiteText).join(", ")} → ${rule.actions.map(actionText).join(", ")}`;
}

/**
 * A part of the kind picked, with its setting at a starting value: for a knowledge source, the engine's first
 * one a rule may name, or none when it has none (which the engine will not save until one is picked).
 */
export function newPrerequisite(
	kind: PrerequisiteKind,
	engine: Engine,
): Prerequisite {
	if (kind === "depth-is" || kind === "depth-more-than") {
		return { kind, depth: 0 };
	}
	if (kind === "side-to-move") return { kind, side: "w" };
	if (kind === "knowledge-source-run" || kind === "knowledge-source-not-run") {
		return { kind, knowledgeSource: engine.knowledgeSources[0]?.name ?? "" };
	}
	if (kind === "has-assertion") return { kind, claim: "en-prise" };
	return { kind };
}

export function newAction(kind: ActionKind, engine: Engine): AnalysisAction {
	if (kind === "set-depth") return { kind, depth: 1 };
	if (kind === "run-knowledge-source") {
		return { kind, knowledgeSource: runnableSources(engine)[0] ?? "" };
	}
	return { kind };
}

/** The knowledge sources a rule may run: those with no parameters, which only goals can fill in. */
export function runnableSources(engine: Engine): string[] {
	return engine.knowledgeSources
		.filter((s) => s.parameters.length === 0)
		.map((s) => s.name);
}
