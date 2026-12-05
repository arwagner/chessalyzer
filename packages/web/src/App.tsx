import {
	type Analysis,
	analysisDepth,
	type Engine,
	findNode,
	stateAfter,
	visitedNodeCount,
} from "@chessalyzer/core";
import { type FormEvent, useEffect, useState } from "react";
import { AddToSuite } from "./AddToSuite.tsx";
import { requestAnalysis } from "./analyzeClient.ts";
import { Board } from "./Board.tsx";
import { type EngineSummary, listEngines } from "./enginesClient.ts";
import type { FetchFn } from "./http.ts";
import { IterationTree } from "./IterationTree.tsx";
import {
	type Expanded,
	initialExpanded,
	selectNode,
	toggleNode,
} from "./iterationTree.ts";
import { Link } from "./navigation.tsx";
import { ENGINES_HREF } from "./routes.ts";
import { ruleText } from "./ruleText.ts";

export const START_FEN =
	"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

// In milliseconds. The server rejects a longer budget: the analysis grows too big to send or draw.
const BUDGETS = [100, 250, 500, 1000, 2000, 5000] as const;

type Shown = {
	readonly analysis: Analysis;
	/** The engine's components as the analysis ran them. */
	readonly components: Engine;
	/** How many of the analysis's iterations the tree shows done: from 0, before any, to all of them. */
	readonly step: number;
	readonly expanded: Expanded;
	readonly selected: number;
};

/** What happened in the `step`th iteration, counting from 1, in words. */
function iterationText(shown: Shown): string {
	const { analysis, components, step } = shown;
	if (step === 0)
		return "Before the first iteration: the root is the current node.";
	const iteration = analysis.iterations[step - 1];
	if (iteration === undefined) return "";
	const at = findNode(analysis.root, iteration.node)?.move ?? "the root";
	if (iteration.rule === null) {
		return `No rule matched at ${at}, so the analysis is done.`;
	}
	const rule = components[iteration.rule];
	return `Rule ${iteration.rule + 1} matched at ${at}${rule ? `: ${ruleText(rule)}` : ""}`;
}

export type AppProps = {
	/** The network, passed in so tests can stand in for the server. */
	readonly fetchFn: FetchFn;
	/** The position set up when the workspace opens. */
	readonly initialFen?: string;
};

export function App({ fetchFn, initialFen = START_FEN }: AppProps) {
	const [fen, setFen] = useState(initialFen);
	// null until the list comes back.
	const [engines, setEngines] = useState<readonly EngineSummary[] | null>(null);
	const [engine, setEngine] = useState("");
	const [budgetMs, setBudgetMs] = useState<number>(500);
	const [running, setRunning] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [shown, setShown] = useState<Shown | null>(null);

	useEffect(() => {
		let current = true;
		listEngines(fetchFn).then((outcome) => {
			if (!current) return;
			if (!outcome.ok) {
				setError(`Could not load engines: ${outcome.message}`);
				setEngines([]);
				return;
			}
			setEngines(outcome.value);
			const [first] = outcome.value;
			const preferred =
				outcome.value.find((e) => e.name === "minimax") ?? first;
			setEngine(preferred?.name ?? "");
		});
		return () => {
			current = false;
		};
	}, [fetchFn]);

	async function run(event: FormEvent): Promise<void> {
		event.preventDefault();
		setRunning(true);
		const outcome = await requestAnalysis({ fen, engine, budgetMs }, fetchFn);
		setRunning(false);
		if (outcome.ok) {
			const { analysis, components } = outcome;
			setError(null);
			// Opens on the analysis as its last iteration left it.
			setShown({
				analysis,
				components,
				step: analysis.iterations.length,
				expanded: initialExpanded(analysis.root),
				selected: analysis.root.id,
			});
		} else {
			setError(outcome.error.message);
			// An analysis left up would no longer match the form, so it goes with the failed run.
			setShown(null);
		}
	}

	const state = shown && stateAfter(shown.analysis, shown.step);
	// Before any analysis the board previews what the editor typed.
	const boardFen =
		shown && state ? selectNode(state.root, shown.selected) : fen;

	/** Steps through iterations with the board on the current node, so the editor can follow the engine. */
	function step(to: number): void {
		if (shown === null) return;
		const clamped = Math.max(0, Math.min(shown.analysis.iterations.length, to));
		const at = stateAfter(shown.analysis, clamped);
		setShown({ ...shown, step: clamped, selected: at.current });
	}

	return (
		<main id="workspace" className="workspace">
			<h1>Workspace</h1>
			<div className="workspace-grid">
				<Board
					fen={boardFen}
					onEdit={(edited) => {
						setFen(edited);
						// The analysis was of a position no longer set up.
						setShown(null);
					}}
				/>
				<div className="inspector">
					<section id="setup" className="panel">
						<div className="panel-heading">
							<h2>Setup</h2>
						</div>
						<form onSubmit={run}>
							<div className="field">
								<label htmlFor="fen">FEN</label>
								<textarea
									id="fen"
									rows={2}
									value={fen}
									onChange={(e) => setFen(e.target.value)}
									spellCheck={false}
									autoCapitalize="none"
								/>
							</div>
							<div className="field-pair">
								<div className="field">
									<label htmlFor="engine">Engine</label>
									<select
										id="engine"
										value={engine}
										disabled={engines === null || engines.length === 0}
										onChange={(e) => setEngine(e.target.value)}
									>
										{engines?.length === 0 && (
											<option value="">No engines</option>
										)}
										{engines?.map((e) => (
											<option key={e.name} value={e.name}>
												{e.name}
											</option>
										))}
									</select>
								</div>
								<div className="field">
									<label htmlFor="budget">Budget (ms)</label>
									<select
										id="budget"
										value={budgetMs}
										onChange={(e) => setBudgetMs(Number(e.target.value))}
									>
										{BUDGETS.map((b) => (
											<option key={b} value={b}>
												{b}
											</option>
										))}
									</select>
								</div>
							</div>
							{engines?.length === 0 && (
								<p className="muted">
									<Link href={ENGINES_HREF}>Make an engine</Link> to analyze
									with.
								</p>
							)}
							<button
								className="run"
								type="submit"
								disabled={running || engine === ""}
							>
								<span className="play" aria-hidden="true" />
								{running ? "Analyzing…" : "Analyze"}
							</button>
							{error !== null && (
								<p className="error" role="alert">
									{error}
								</p>
							)}
						</form>
						<AddToSuite fen={fen} fetchFn={fetchFn} />
					</section>
					<section id="analysis" className="panel">
						<div className="panel-heading">
							<h2>Analysis</h2>
						</div>
						{shown && state ? (
							<>
								<section aria-label="Summary">
									<dl className="result">
										<div>
											<dt>Chosen move</dt>
											<dd>{shown.analysis.chosenMove ?? "None"}</dd>
										</div>
										<div>
											<dt>Evaluation</dt>
											<dd>
												{shown.analysis.evaluation === null
													? "None"
													: `${shown.analysis.evaluation} cp`}
											</dd>
										</div>
										<div>
											<dt>Analysis depth</dt>
											<dd>{analysisDepth(shown.analysis.root) ?? "None"}</dd>
										</div>
										<div>
											<dt>Visited nodes</dt>
											<dd>{visitedNodeCount(shown.analysis.root)}</dd>
										</div>
									</dl>
									{!shown.analysis.finished && (
										<p className="error" role="status">
											Unfinished: the analysis budget ran out.
										</p>
									)}
								</section>
								<div className="replay">
									<div className="replay-heading">
										<label htmlFor="iteration">
											Iteration {shown.step} of{" "}
											{shown.analysis.iterations.length}
										</label>
										<span className="replay-buttons">
											<button
												type="button"
												className="link-button"
												aria-label="First iteration"
												disabled={shown.step === 0}
												onClick={() => step(0)}
											>
												⏮
											</button>
											<button
												type="button"
												className="link-button"
												aria-label="Previous iteration"
												disabled={shown.step === 0}
												onClick={() => step(shown.step - 1)}
											>
												◀
											</button>
											<button
												type="button"
												className="link-button"
												aria-label="Next iteration"
												disabled={
													shown.step === shown.analysis.iterations.length
												}
												onClick={() => step(shown.step + 1)}
											>
												▶
											</button>
											<button
												type="button"
												className="link-button"
												aria-label="Last iteration"
												disabled={
													shown.step === shown.analysis.iterations.length
												}
												onClick={() => step(shown.analysis.iterations.length)}
											>
												⏭
											</button>
										</span>
									</div>
									<input
										id="iteration"
										type="range"
										min={0}
										max={shown.analysis.iterations.length}
										value={shown.step}
										onChange={(e) => step(Number(e.target.value))}
									/>
									<p className="muted replay-text" aria-live="polite">
										{iterationText(shown)}
									</p>
								</div>
								<IterationTree
									root={state.root}
									marks={{
										chosenMove: state.chosenMove,
										current:
											shown.step === shown.analysis.iterations.length
												? null
												: state.current,
									}}
									expanded={shown.expanded}
									selected={shown.selected}
									onToggle={(id) =>
										setShown({
											...shown,
											expanded: toggleNode(shown.expanded, id),
										})
									}
									onSelect={(id) => setShown({ ...shown, selected: id })}
								/>
							</>
						) : (
							<div className="empty-analysis">
								<svg
									aria-hidden="true"
									viewBox="0 0 32 32"
									fill="none"
									stroke="currentColor"
									strokeWidth="1.7"
								>
									<path d="M8 9v14m0-6h10a6 6 0 0 0 6-6V9" />
									<circle cx="8" cy="6" r="3" />
									<circle cx="8" cy="26" r="3" />
									<circle cx="24" cy="6" r="3" />
								</svg>
								<p>
									{running
										? "Analyzing the position…"
										: "Analyze a position to explore its variations."}
								</p>
							</div>
						)}
					</section>
				</div>
			</div>
		</main>
	);
}
