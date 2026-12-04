import {
	type Algorithm,
	type Analysis,
	deepestFinished,
	type Iteration,
} from "@chessalyzer/core";
import { type FormEvent, useState } from "react";
import { AddToSuite } from "./AddToSuite.tsx";
import { requestAnalysis } from "./analyzeClient.ts";
import { Board } from "./Board.tsx";
import type { FetchFn } from "./http.ts";
import { IterationTree } from "./IterationTree.tsx";
import {
	type Expanded,
	initialExpanded,
	selectNode,
	toggleNode,
} from "./iterationTree.ts";

export const START_FEN =
	"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

/** Only random for now, as the ticket asks, though analyze also runs minimax; more join in later tickets. */
const ALGORITHMS: readonly Algorithm[] = ["random"];

// In milliseconds. The server rejects a longer budget: the analysis grows too big to send or draw.
const BUDGETS = [100, 250, 500, 1000, 2000, 5000] as const;

type Shown = {
	readonly analysis: Analysis;
	readonly seed: number;
	/** Index into the analysis's iterations of the one the tree shows. */
	readonly iteration: number;
	readonly expanded: Expanded;
	readonly selected: number;
};

/** Opens an iteration fresh: node ids are only unique within an iteration, so nothing carries over. */
function showIteration(shown: Omit<Shown, "expanded" | "selected">): Shown {
	const iteration = iterationOf(shown);
	return {
		...shown,
		expanded: initialExpanded(iteration),
		selected: iteration.root.id,
	};
}

function iterationOf(shown: Pick<Shown, "analysis" | "iteration">): Iteration {
	const iteration = shown.analysis.iterations[shown.iteration];
	if (iteration === undefined) throw new Error("no such iteration");
	return iteration;
}

function iterationLabel(iteration: Iteration): string {
	const depth = `Depth ${iteration.root.depth}`;
	return iteration.finished ? depth : `${depth} (unfinished)`;
}

/** `fetchFn` is the network, passed in so tests can stand in for the server. */
export function App({ fetchFn }: { readonly fetchFn: FetchFn }) {
	const [fen, setFen] = useState(START_FEN);
	const [algorithm, setAlgorithm] = useState<Algorithm>("random");
	const [seedText, setSeedText] = useState("");
	const [budgetMs, setBudgetMs] = useState<number>(500);
	const [running, setRunning] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [shown, setShown] = useState<Shown | null>(null);

	async function run(event: FormEvent): Promise<void> {
		event.preventDefault();
		setRunning(true);
		const seed = seedText.trim() === "" ? undefined : Number(seedText);
		const outcome = await requestAnalysis(
			{ fen, algorithm, budgetMs, ...(seed === undefined ? {} : { seed }) },
			fetchFn,
		);
		setRunning(false);
		if (outcome.ok) {
			const { analysis, seed } = outcome;
			setError(null);
			// Opens on the iteration the engine's answer comes from.
			setShown(
				showIteration({
					analysis,
					seed,
					iteration: analysis.iterations.indexOf(deepestFinished(analysis)),
				}),
			);
		} else {
			setError(outcome.error.message);
			// An analysis left up would no longer match the form, so it goes with the failed run.
			setShown(null);
		}
	}

	// Before any analysis the board previews what the editor typed.
	const boardFen = shown ? selectNode(iterationOf(shown), shown.selected) : fen;

	return (
		<>
			<header className="masthead">
				<div className="masthead-inner">
					<a className="brand" href="#workspace">
						<span className="brand-mark" aria-hidden="true" />
						chessalyzer
					</a>
					<nav aria-label="Workspace sections">
						<a href="#position">Position</a>
						<a href="#setup">Setup</a>
						<a href="#analysis">Analysis</a>
					</nav>
				</div>
			</header>
			<main id="workspace" className="workspace">
				<h1>Workspace</h1>
				<div className="workspace-grid">
					<Board fen={boardFen} />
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
										<label htmlFor="algorithm">Algorithm</label>
										<select
											id="algorithm"
											value={algorithm}
											onChange={(e) =>
												setAlgorithm(e.target.value as Algorithm)
											}
										>
											{ALGORITHMS.map((a) => (
												<option key={a} value={a}>
													{a}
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
								<div className="field">
									<label htmlFor="seed">Seed</label>
									<input
										id="seed"
										value={seedText}
										onChange={(e) => setSeedText(e.target.value)}
										inputMode="numeric"
										placeholder="Automatic"
									/>
								</div>
								<button className="run" type="submit" disabled={running}>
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
							{shown ? (
								<>
									<section aria-label="Summary">
										<dl className="result">
											<div>
												<dt>Chosen move</dt>
												<dd>{shown.analysis.chosenMove ?? "None"}</dd>
											</div>
											<div>
												<dt>Evaluation</dt>
												<dd>{shown.analysis.evaluation} cp</dd>
											</div>
											<div>
												<dt>Analysis depth</dt>
												<dd>{deepestFinished(shown.analysis).root.depth}</dd>
											</div>
											<div>
												<dt>Seed</dt>
												<dd>{shown.seed}</dd>
											</div>
										</dl>
									</section>
									<div className="field">
										<label htmlFor="iteration">Iteration</label>
										<select
											id="iteration"
											value={shown.iteration}
											onChange={(e) =>
												setShown(
													showIteration({
														...shown,
														iteration: Number(e.target.value),
													}),
												)
											}
										>
											{shown.analysis.iterations.map((it, i) => (
												// One iteration per depth, so the depth is a unique key.
												<option key={it.root.depth} value={i}>
													{iterationLabel(it)}
												</option>
											))}
										</select>
									</div>
									<IterationTree
										iteration={iterationOf(shown)}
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
		</>
	);
}
