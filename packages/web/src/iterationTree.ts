import {
	chosenChild,
	type Iteration,
	type Node,
	type Position,
} from "@chessalyzer/core";

/**
 * The ids of the nodes whose children are shown. Kept apart from the iteration so a new iteration can be
 * dropped in without the view model owning it, and so a collapsed node remembers what was open beneath it
 * when it is reopened.
 */
export type Expanded = ReadonlySet<number>;

/** One line of the tree view. */
export type TreeRow = {
	readonly id: number;
	/** The node's ply, which the view indents by. Not its depth, which counts plies left to look ahead. */
	readonly ply: number;
	readonly move: string | null;
	readonly evaluation: number | null;
	/** The move the engine settled on from the parent: see `chosenChild`. Never true for the root. */
	readonly chosen: boolean;
	readonly hasChildren: boolean;
	readonly expanded: boolean;
};

/** The root starts open so the first view shows the moves considered at the root, and nothing deeper. */
export function initialExpanded(iteration: Iteration): Expanded {
	return new Set([iteration.root.id]);
}

export function toggleNode(expanded: Expanded, id: number): Expanded {
	const next = new Set(expanded);
	if (!next.delete(id)) next.add(id);
	return next;
}

export function expandAll(iteration: Iteration): Expanded {
	const ids = new Set<number>();
	walk(iteration.root, (n) => {
		if (n.children.length > 0) ids.add(n.id);
	});
	return ids;
}

/** The root is always shown, so collapsing everything leaves just the root row. */
export function collapseAll(): Expanded {
	return new Set();
}

/** Rows in display order: each node, then its children if it is expanded, depth first in move order. */
export function visibleRows(
	iteration: Iteration,
	expanded: Expanded,
): TreeRow[] {
	const rows: TreeRow[] = [];
	function add(n: Node, ply: number, chosen: boolean): void {
		const open = expanded.has(n.id);
		rows.push({
			id: n.id,
			ply,
			move: n.move,
			evaluation: n.evaluation,
			chosen,
			hasChildren: n.children.length > 0,
			expanded: open,
		});
		if (!open) return;
		const pick = chosenChild(n);
		for (const c of n.children) add(c, ply + 1, c === pick);
	}
	add(iteration.root, 0, false);
	return rows;
}

/** The position to show on the board. An unknown id (say, from another iteration) falls back to the root. */
export function selectNode(iteration: Iteration, id: number): Position {
	return find(iteration.root, id)?.fen ?? iteration.root.fen;
}

function find(n: Node, id: number): Node | undefined {
	if (n.id === id) return n;
	for (const c of n.children) {
		const hit = find(c, id);
		if (hit) return hit;
	}
	return undefined;
}

function walk(n: Node, visit: (n: Node) => void): void {
	visit(n);
	for (const c of n.children) walk(c, visit);
}
