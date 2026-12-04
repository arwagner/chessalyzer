import type { Iteration } from "@chessalyzer/core";
import { type Expanded, visibleRows } from "./iterationTree.ts";

export type IterationTreeProps = {
	readonly iteration: Iteration;
	readonly expanded: Expanded;
	readonly selected: number;
	readonly onToggle: (id: number) => void;
	readonly onSelect: (id: number) => void;
};

const ROOT_LABEL = "start";

/** Draws the rows the iteration tree model gives it; which rows show and which is chosen is decided there. */
export function IterationTree({
	iteration,
	expanded,
	selected,
	onToggle,
	onSelect,
}: IterationTreeProps) {
	return (
		<ul aria-label="Variations" className="analysis-tree">
			{visibleRows(iteration, expanded).map((row) => {
				const label = row.move ?? ROOT_LABEL;
				return (
					<li
						key={row.id}
						className={row.chosen ? "chosen" : undefined}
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
						<span className="node-evaluation">
							{row.evaluation === null ? "–" : `${row.evaluation} cp`}
						</span>
					</li>
				);
			})}
		</ul>
	);
}
