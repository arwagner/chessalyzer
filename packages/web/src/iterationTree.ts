import {
	type Evaluation,
	findNode,
	type Node,
	type Position,
} from "@chessalyzer/core";

/**
 * The ids of the nodes whose children are shown. Kept apart from the tree so stepping through iterations
 * does not lose what is open, and so a collapsed node remembers what was open beneath it when reopened.
 */
export type Expanded = ReadonlySet<number>;

/** What the tree marks, besides the nodes themselves. */
export type Marks = {
	/** The analysis's chosen move, marked on the root's child it leads to. */
	readonly chosenMove: string | null;
	/** The current node, where the rules are tried next; null to mark none. */
	readonly current: number | null;
};

/** One line of the tree view. */
export type TreeRow = {
	readonly id: number;
	/** The node's ply, which the view indents by. Not its depth, which counts plies left to look ahead. */
	readonly ply: number;
	readonly move: string | null;
	readonly evaluation: Evaluation | null;
	/** The root's child the chosen move leads to. */
	readonly chosen: boolean;
	readonly current: boolean;
	readonly hasChildren: boolean;
	readonly expanded: boolean;
};

/** The root starts open so the first view shows the moves considered at the root, and nothing deeper. */
export function initialExpanded(root: Node): Expanded {
	return new Set([root.id]);
}

export function toggleNode(expanded: Expanded, id: number): Expanded {
	const next = new Set(expanded);
	if (!next.delete(id)) next.add(id);
	return next;
}

export function expandAll(root: Node): Expanded {
	const ids = new Set<number>();
	walk(root, (n) => {
		if (n.children.length > 0) ids.add(n.id);
	});
	return ids;
}

/** The root is always shown, so collapsing everything leaves just the root row. */
export function collapseAll(): Expanded {
	return new Set();
}

/**
 * Rows in display order: each node, then its children if it is expanded, depth first in move order. The
 * nodes on the way to the current node are opened too, so it is always on screen.
 */
export function visibleRows(
	root: Node,
	expanded: Expanded,
	marks: Marks,
): TreeRow[] {
	const open = new Set(expanded);
	if (marks.current !== null) {
		for (const id of pathTo(root, marks.current).slice(0, -1)) open.add(id);
	}
	const rows: TreeRow[] = [];
	function add(n: Node, ply: number): void {
		const isOpen = open.has(n.id);
		rows.push({
			id: n.id,
			ply,
			move: n.move,
			evaluation: n.evaluation,
			chosen: ply === 1 && n.move !== null && n.move === marks.chosenMove,
			current: n.id === marks.current,
			hasChildren: n.children.length > 0,
			expanded: isOpen,
		});
		if (!isOpen) return;
		for (const c of n.children) add(c, ply + 1);
	}
	add(root, 0);
	return rows;
}

/** The position to show on the board. An unknown id falls back to the root. */
export function selectNode(root: Node, id: number): Position {
	return findNode(root, id)?.fen ?? root.fen;
}

/** The ids from the root down to `id`, both included; empty if it is not in the tree. */
function pathTo(n: Node, id: number): number[] {
	if (n.id === id) return [n.id];
	for (const c of n.children) {
		const below = pathTo(c, id);
		if (below.length > 0) return [n.id, ...below];
	}
	return [];
}

function walk(n: Node, visit: (n: Node) => void): void {
	visit(n);
	for (const c of n.children) walk(c, visit);
}
