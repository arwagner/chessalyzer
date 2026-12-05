import {
	ACTION_KINDS,
	type AnalysisAction,
	type Component,
	PREREQUISITE_KINDS,
	type Prerequisite,
} from "@chessalyzer/core";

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
};

const ACTION_LABELS: Record<ActionKind, string> = {
	"set-depth": "set depth to N",
	expand: "expand",
	"evaluate-statically": "evaluate statically",
	"evaluate-from-children": "evaluate from children",
	"go-to-first-unevaluated-child": "go to the first child not evaluated",
	"go-to-parent": "go to parent",
	"choose-best-child": "choose the best child's move",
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
	return label;
}

export function actionText(a: AnalysisAction): string {
	return a.kind === "set-depth"
		? ACTION_LABELS[a.kind].replace("N", String(a.depth))
		: ACTION_LABELS[a.kind];
}

/** A rule as one sentence: its prerequisites, then what it does. */
export function ruleText(rule: Component): string {
	return `${rule.prerequisites.map(prerequisiteText).join(", ")} → ${rule.actions.map(actionText).join(", ")}`;
}

/** A part of the kind picked, with its setting at a starting value. */
export function newPrerequisite(kind: PrerequisiteKind): Prerequisite {
	if (kind === "depth-is" || kind === "depth-more-than") {
		return { kind, depth: 0 };
	}
	if (kind === "side-to-move") return { kind, side: "w" };
	return { kind };
}

export function newAction(kind: ActionKind): AnalysisAction {
	return kind === "set-depth" ? { kind, depth: 1 } : { kind };
}
