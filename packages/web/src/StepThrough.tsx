import {
	type Analysis,
	type Check,
	checkPasses,
	createStepper,
	type Engine,
	findNode,
	MAX_ITERATIONS,
	parsePosition,
	type Stepper,
	stateAfter,
} from "@chessalyzer/core";
import { useEffect, useState } from "react";
import { START_FEN } from "./App.tsx";
import { BoardSquares } from "./Board.tsx";
import { BoardEditor } from "./BoardEditor.tsx";
import { checkText } from "./checkText.ts";
import type { FetchFn } from "./http.ts";
import { IterationTree } from "./IterationTree.tsx";
import {
	type Expanded,
	initialExpanded,
	selectNode,
	toggleNode,
} from "./iterationTree.ts";
import { NodeDetails } from "./NodeDetails.tsx";
import { iterationText } from "./replayText.ts";
import {
	type Exemplar,
	getSuite,
	listSuites,
	type SuiteSummary,
} from "./suitesClient.ts";

/** An exemplar to step through, from the loader here or from a suite run's results. */
export type LoadedExemplar = {
	readonly suite: string;
	readonly number: number;
	readonly fen: string;
	readonly checks: readonly Check[];
};

type Session = {
	readonly stepper: Stepper;
	/** The analysis as far as the stepper has gone. */
	readonly analysis: Analysis;
	/** How many of its iterations are shown done; Back and forward over ones already run only move this. */
	readonly view: number;
	readonly expanded: Expanded;
	readonly selected: number;
	/** Stopped sessions keep their tree on show, but no longer hold the rules still. */
	readonly stopped: boolean;
};

/** Which rules to mark in the engine's list while stepping. */
export type RuleMarks = {
	readonly last: number | null;
	readonly next: number | null;
};

export type StepThroughProps = {
	readonly components: Engine;
	readonly fetchFn: FetchFn;
	/** Asked for from elsewhere, such as a suite run's results; a new one replaces the position. */
	readonly load: LoadedExemplar | null;
	/** Whether stepping holds the rules still, and which rules to mark. */
	readonly onSession: (active: boolean, marks: RuleMarks) => void;
};

/** The engine's loop run by hand in the browser, one iteration at a time, with no budget. */
export function StepThrough({
	components,
	fetchFn,
	load,
	onSession,
}: StepThroughProps) {
	const [fen, setFen] = useState(START_FEN);
	const [exemplar, setExemplar] = useState<LoadedExemplar | null>(null);
	const [session, setSession] = useState<Session | null>(null);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (load === null) return;
		setFen(load.fen);
		setExemplar(load);
		setSession(null);
		setError(null);
	}, [load]);

	const active = session !== null && !session.stopped;
	const live = active ? session : null;
	const last = live
		? (live.analysis.iterations[live.view - 1]?.rule ?? null)
		: null;
	const next =
		live === null
			? null
			: live.view < live.analysis.iterations.length
				? (live.analysis.iterations[live.view]?.rule ?? null)
				: live.stepper.peek();
	useEffect(() => {
		onSession(active, { last, next });
	}, [active, last, next, onSession]);

	function start(): Session | null {
		const parsed = parsePosition(fen);
		if (!parsed.ok) {
			setError(parsed.error);
			return null;
		}
		setError(null);
		const stepper = createStepper(parsed.position, components);
		const analysis = stepper.analysis();
		return {
			stepper,
			analysis,
			view: 0,
			expanded: initialExpanded(analysis.root),
			selected: analysis.root.id,
			stopped: false,
		};
	}

	/** Shows `view` iterations done, running the stepper on as far as it needs to, with the board on the current node. */
	function show(from: Session, view: number): void {
		let analysis = from.analysis;
		if (view > analysis.iterations.length) {
			while (from.stepper.count() < view && from.stepper.step() !== null) {
				// Each step runs one iteration.
			}
			analysis = from.stepper.analysis();
		}
		const shown = Math.max(0, Math.min(view, analysis.iterations.length));
		const at = stateAfter(analysis, shown);
		setSession({ ...from, analysis, view: shown, selected: at.current });
	}

	function step(by: number): void {
		const from = session === null || session.stopped ? start() : session;
		if (from !== null) show(from, from.view + by);
	}

	function runToEnd(): void {
		const from = session === null || session.stopped ? start() : session;
		if (from !== null) show(from, MAX_ITERATIONS);
	}

	const state = session && stateAfter(session.analysis, session.view);
	const selectedNode =
		session && state ? findNode(state.root, session.selected) : undefined;
	const done =
		session?.analysis.finished &&
		session.view === session.analysis.iterations.length;

	return (
		<section className="panel" aria-labelledby="step-heading">
			<div className="panel-heading">
				<h2 id="step-heading">Step through</h2>
			</div>
			<div className="step-layout">
				<div className="step-board">
					{active && state && session ? (
						<BoardSquares
							key={session.selected}
							fen={selectNode(state.root, session.selected)}
						/>
					) : (
						<BoardEditor
							fen={fen}
							onChange={(next) => {
								setFen(next);
								setExemplar(null);
							}}
						/>
					)}
					<div className="field">
						<label htmlFor="step-fen">Position FEN</label>
						<input
							id="step-fen"
							value={fen}
							disabled={active}
							spellCheck={false}
							onChange={(e) => {
								setFen(e.target.value);
								setExemplar(null);
							}}
						/>
					</div>
					{!active && (
						<ExemplarLoader
							fetchFn={fetchFn}
							onLoad={(loaded) => {
								setFen(loaded.fen);
								setExemplar(loaded);
								setSession(null);
							}}
						/>
					)}
				</div>
				<div className="step-panel">
					<div className="step-controls">
						<button
							type="button"
							className="secondary"
							aria-label="Back one iteration"
							disabled={!active || session?.view === 0}
							onClick={() => step(-1)}
						>
							Back
						</button>
						<button
							type="button"
							className="run"
							disabled={active && done}
							onClick={() => step(1)}
						>
							Step
						</button>
						<button
							type="button"
							className="secondary"
							aria-label="Run to the end"
							disabled={active && done}
							onClick={runToEnd}
						>
							Run
						</button>
					</div>
					<div className="step-controls">
						<button
							type="button"
							className="link-button"
							disabled={!active}
							onClick={() => setSession(start())}
						>
							Reset
						</button>
						<button
							type="button"
							className="link-button"
							disabled={!active}
							onClick={() =>
								setSession((s) => (s === null ? s : { ...s, stopped: true }))
							}
						>
							Stop stepping
						</button>
					</div>
					{error !== null && (
						<p className="error" role="alert">
							{error}
						</p>
					)}
					{session && state ? (
						<>
							<p className="replay-text" aria-live="polite">
								Iteration {session.view}:{" "}
								{iterationText(session.analysis, components, session.view)}
							</p>
							{exemplar !== null && (
								<ul className="check-results" aria-label="Checks">
									{exemplar.checks.map((check) => {
										const passed = checkPasses(check, state);
										return (
											<li
												key={checkText(check)}
												className={passed ? "passed" : "failed"}
											>
												{passed ? "✓" : "✗"} {checkText(check)}
											</li>
										);
									})}
								</ul>
							)}
							{selectedNode !== undefined && (
								<NodeDetails
									node={selectedNode}
									iteration={session.analysis.iterations[session.view - 1]}
								/>
							)}
							<IterationTree
								root={state.root}
								marks={{
									chosenMove: state.chosenMove,
									current: done ? null : state.current,
								}}
								expanded={session.expanded}
								selected={session.selected}
								onToggle={(id) =>
									setSession({
										...session,
										expanded: toggleNode(session.expanded, id),
									})
								}
								onSelect={(id) => setSession({ ...session, selected: id })}
							/>
						</>
					) : (
						<p className="muted">
							Set up a position or load an exemplar, then Step. The rules are
							held still while you step.
						</p>
					)}
				</div>
			</div>
		</section>
	);
}

/** Picks an exemplar: a suite, then one of its exemplars by number. */
function ExemplarLoader({
	fetchFn,
	onLoad,
}: {
	readonly fetchFn: FetchFn;
	readonly onLoad: (exemplar: LoadedExemplar) => void;
}) {
	const [suites, setSuites] = useState<readonly SuiteSummary[]>([]);
	const [suite, setSuite] = useState("");
	const [exemplars, setExemplars] = useState<readonly Exemplar[]>([]);
	const [number, setNumber] = useState("");

	useEffect(() => {
		let current = true;
		listSuites(fetchFn).then((outcome) => {
			if (current && outcome.ok) setSuites(outcome.value);
		});
		return () => {
			current = false;
		};
	}, [fetchFn]);

	useEffect(() => {
		if (suite === "") return;
		let current = true;
		getSuite(suite, fetchFn).then((outcome) => {
			if (!current || !outcome.ok) return;
			setExemplars(outcome.value.exemplars);
			setNumber(String(outcome.value.exemplars[0]?.number ?? ""));
		});
		return () => {
			current = false;
		};
	}, [suite, fetchFn]);

	const picked = exemplars.find((e) => String(e.number) === number);
	return (
		<div className="exemplar-loader">
			<div className="field">
				<label htmlFor="load-suite">Suite</label>
				<select
					id="load-suite"
					value={suite}
					onChange={(e) => {
						setExemplars([]);
						setSuite(e.target.value);
					}}
				>
					<option value="">Pick a suite</option>
					{suites.map((s) => (
						<option key={s.name} value={s.name}>
							{s.name}
						</option>
					))}
				</select>
			</div>
			<div className="field">
				<label htmlFor="load-exemplar">Exemplar</label>
				<select
					id="load-exemplar"
					value={number}
					disabled={exemplars.length === 0}
					onChange={(e) => setNumber(e.target.value)}
				>
					{exemplars.map((e) => (
						<option key={e.number} value={e.number}>
							{e.number}
							{e.description ? `: ${e.description}` : ""}
						</option>
					))}
				</select>
			</div>
			<button
				type="button"
				className="secondary"
				disabled={picked === undefined}
				onClick={() =>
					picked &&
					onLoad({
						suite,
						number: picked.number,
						fen: picked.fen,
						checks: picked.checks,
					})
				}
			>
				Load exemplar
			</button>
		</div>
	);
}
