import type { Node } from "@chessalyzer/core";
import { evaluationText } from "./evaluationText.ts";
import { type Expanded, type Marks, visibleRows } from "./iterationTree.ts";

export type IterationTreeProps = {
	/** The tree as the iteration being shown left it. */
	readonly root: Node;
	readonly marks: Marks;
	readonly expanded: Expanded;
	readonly selected: number;
	readonly onToggle: (id: number) => void;
	readonly onSelect: (id: number) => void;
};

const ROOT_LABEL = "start";

/** Draws the rows the tree model gives it; which rows show, and which are marked, is decided there. */
export function IterationTree({
	root,
	marks,
	expanded,
	selected,
	onToggle,
	onSelect,
}: IterationTreeProps) {
	return (
		<ul aria-label="Variations" className="analysis-tree">
			{visibleRows(root, expanded, marks).map((row) => {
				const label = row.move ?? ROOT_LABEL;
				return (
					<li
						key={row.id}
						className={
							[row.chosen && "chosen", row.current && "current"]
								.filter(Boolean)
								.join(" ") || undefined
						}
						style={{ paddingLeft: `${row.ply * 0.75}rem` }}
					>
						{row.hasChildren ? (
							<button
								type="button"
								className="toggle"
								aria-label={`${row.expanded ? "Collapse" : "Expand"} ${label}`}
								aria-expanded={row.expanded}
								onClick={() => onToggle(row.id)}
							>
								{row.expanded ? "▾" : "▸"}
							</button>
						) : (
							// Keeps leaves' moves lined up with their siblings that have a toggle.
							<span className="toggle-space" />
						)}{" "}
						<button
							type="button"
							className="move"
							aria-pressed={row.id === selected}
							onClick={() => onSelect(row.id)}
						>
							{label}
						</button>{" "}
						{row.chosen && <span className="chosen-label">Chosen</span>}
						{row.current && <span className="current-label">Current</span>}
						<span className="node-evaluation">
							{evaluationText(row.evaluation)}
						</span>
					</li>
				);
			})}
		</ul>
	);
}
