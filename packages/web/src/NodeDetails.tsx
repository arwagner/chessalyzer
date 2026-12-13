import type { Iteration, Node } from "@chessalyzer/core";
import {
	assertionText,
	bindingsText,
	planText,
	stepText,
} from "./patternText.ts";

/**
 * What the analysis holds at a node besides its evaluation: the plan it follows, the plans proposed there and
 * the assertions made there; and what the knowledge sources the iteration ran there matched. Shows nothing
 * for a node that has none of these, as every node of an engine without patterns.
 */
export function NodeDetails({
	node,
	iteration,
}: {
	readonly node: Node;
	/** The iteration last shown, whose knowledge source runs at this node are listed. */
	readonly iteration: Iteration | undefined;
}) {
	const runs = (iteration?.changes ?? []).flatMap((c) =>
		c.kind === "knowledge-source" && c.node === node.id ? [c] : [],
	);
	if (
		node.following === null &&
		node.plans.length === 0 &&
		node.assertions.length === 0 &&
		runs.length === 0
	) {
		return null;
	}
	return (
		<section className="node-details" aria-label="Node details">
			{node.following !== null && (
				<p>
					Following {node.following.side === "w" ? "White" : "Black"}'s plan{" "}
					{node.following.pattern}:{" "}
					{node.following.steps.length === 0
						? "no steps left"
						: node.following.steps.map(stepText).join(", then ")}
				</p>
			)}
			{node.plans.length > 0 && (
				<>
					<h3>Plans</h3>
					<ol>
						{node.plans.map((plan, i) => (
							<li
								// biome-ignore lint/suspicious/noArrayIndexKey: plans keep their place once proposed
								key={i}
								className={plan.tried ? "tried" : undefined}
							>
								{planText(plan)}
								{plan.tried && " (tried)"}
							</li>
						))}
					</ol>
				</>
			)}
			{node.assertions.length > 0 && (
				<>
					<h3>Assertions</h3>
					<ul>
						{node.assertions.map((a, i) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: the same assertion may be made twice
							<li key={i}>{assertionText(a)}</li>
						))}
					</ul>
				</>
			)}
			{runs.map((run, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: runs keep their order within the iteration
				<div key={i}>
					<h3>
						This iteration ran {run.knowledgeSource}
						{run.arguments.length > 0 &&
							` (${run.arguments.map((a) => `${a.parameter} = ${a.square}`).join(", ")})`}
					</h3>
					{run.matches.length === 0 ? (
						<p className="muted">No pattern matched.</p>
					) : (
						<ul>
							{run.matches.map((m, j) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: matches keep their order
								<li key={j}>
									{m.pattern}: {bindingsText(m)}
								</li>
							))}
						</ul>
					)}
				</div>
			))}
		</section>
	);
}
