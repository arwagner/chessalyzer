import {
	type Check,
	checkPasses,
	type Engine,
	visitedNodeCount,
} from "@chessalyzer/core";
import { useEffect, useRef, useState } from "react";
import { requestAnalysis } from "./analyzeClient.ts";
import { checkText } from "./checkText.ts";
import type { FetchFn } from "./http.ts";
import { Link } from "./navigation.tsx";
import { exemplarHref } from "./routes.ts";
import type { LoadedExemplar } from "./StepThrough.tsx";
import { getSuite, listSuites, type SuiteSummary } from "./suitesClient.ts";

const BUDGETS = [100, 250, 500, 1000, 2000, 5000] as const;

type Row = {
	readonly number: number;
	readonly fen: string;
	readonly checks: readonly Check[];
	readonly outcome:
		| {
				readonly ok: true;
				readonly failed: readonly Check[];
				readonly finished: boolean;
				readonly visited: number;
		  }
		| { readonly ok: false; readonly message: string };
};

type SuiteResult = {
	readonly suite: string;
	readonly rows: readonly Row[];
	readonly error?: string;
};

export type SuiteRunProps = {
	/** The engine's name now, which the server analyzes by. */
	readonly engine: string;
	readonly components: Engine;
	readonly fetchFn: FetchFn;
	/** Waits for any edit not yet saved, so the server analyzes with the rules on screen. */
	readonly flush: () => Promise<void>;
	readonly onRunning: (running: boolean) => void;
	readonly onStepThrough: (exemplar: LoadedExemplar) => void;
};

/** Runs the engine over every exemplar of the suites picked, one at a time, checking each analysis. */
export function SuiteRun({
	engine,
	components,
	fetchFn,
	flush,
	onRunning,
	onStepThrough,
}: SuiteRunProps) {
	const [suites, setSuites] = useState<readonly SuiteSummary[] | null>(null);
	const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
	const [budgetMs, setBudgetMs] = useState(500);
	const [running, setRunning] = useState(false);
	const [progress, setProgress] = useState<string | null>(null);
	const [results, setResults] = useState<readonly SuiteResult[]>([]);
	// The rules the results came from, to say when they no longer match the engine.
	const [ranWith, setRanWith] = useState<Engine | null>(null);
	const stopping = useRef(false);

	useEffect(() => {
		let current = true;
		listSuites(fetchFn).then((outcome) => {
			if (current) setSuites(outcome.ok ? outcome.value : []);
		});
		return () => {
			current = false;
		};
	}, [fetchFn]);

	useEffect(() => onRunning(running), [running, onRunning]);

	async function run(): Promise<void> {
		setRunning(true);
		stopping.current = false;
		await flush();
		setRanWith(components);
		const names = [...picked].sort();
		const total = (suites ?? [])
			.filter((s) => picked.has(s.name))
			.reduce((sum, s) => sum + s.exemplarCount, 0);
		let done = 0;
		const collected: SuiteResult[] = [];
		const publish = () => setResults([...collected]);
		for (const name of names) {
			if (stopping.current) break;
			const suite = await getSuite(name, fetchFn);
			if (!suite.ok) {
				collected.push({ suite: name, rows: [], error: suite.message });
				publish();
				continue;
			}
			const rows: Row[] = [];
			collected.push({ suite: name, rows });
			for (const exemplar of suite.value.exemplars) {
				if (stopping.current) break;
				setProgress(
					`Analyzing ${name} #${exemplar.number} (${done + 1} of ${total})`,
				);
				const analyzed = await requestAnalysis(
					{ fen: exemplar.fen, engine, budgetMs },
					fetchFn,
				);
				done++;
				rows.push({
					number: exemplar.number,
					fen: exemplar.fen,
					checks: exemplar.checks,
					outcome: analyzed.ok
						? {
								ok: true,
								// An analysis the budget ran out on fails every check.
								failed: exemplar.checks.filter(
									(c) =>
										!analyzed.analysis.finished ||
										!checkPasses(c, analyzed.analysis),
								),
								finished: analyzed.analysis.finished,
								visited: visitedNodeCount(analyzed.analysis.root),
							}
						: { ok: false, message: analyzed.error.message },
				});
				publish();
			}
		}
		setProgress(stopping.current ? `Stopped after ${done} of ${total}` : null);
		setRunning(false);
	}

	const stale =
		ranWith !== null &&
		!running &&
		JSON.stringify(ranWith) !== JSON.stringify(components);

	return (
		<section className="panel" aria-labelledby="run-heading">
			<div className="panel-heading">
				<h2 id="run-heading">Run on suites</h2>
			</div>
			<div className="panel-body run-setup">
				{suites === null ? (
					<p className="muted">Loading suites…</p>
				) : suites.length === 0 ? (
					<p className="muted">No suites yet.</p>
				) : (
					<fieldset className="suite-picks">
						<legend>Suites</legend>
						{suites.map((s) => (
							<label key={s.name}>
								<input
									type="checkbox"
									checked={picked.has(s.name)}
									disabled={running}
									onChange={(e) => {
										const next = new Set(picked);
										if (e.target.checked) next.add(s.name);
										else next.delete(s.name);
										setPicked(next);
									}}
								/>
								{s.name} <span className="muted">({s.exemplarCount})</span>
							</label>
						))}
					</fieldset>
				)}
				<div className="run-actions">
					<div className="field">
						<label htmlFor="run-budget">Budget (ms)</label>
						<select
							id="run-budget"
							value={budgetMs}
							disabled={running}
							onChange={(e) => setBudgetMs(Number(e.target.value))}
						>
							{BUDGETS.map((b) => (
								<option key={b} value={b}>
									{b}
								</option>
							))}
						</select>
					</div>
					{running ? (
						<button
							type="button"
							className="secondary"
							onClick={() => {
								stopping.current = true;
							}}
						>
							Stop
						</button>
					) : (
						<button
							type="button"
							className="run"
							disabled={picked.size === 0}
							onClick={run}
						>
							Run
						</button>
					)}
				</div>
				{progress !== null && (
					<p className="muted" role="status">
						{progress}
					</p>
				)}
				{stale && (
					<p className="error" role="status">
						The rules have changed since this run.
					</p>
				)}
			</div>
			{results.map((result) => (
				<SuiteResultView
					key={result.suite}
					result={result}
					onStepThrough={onStepThrough}
				/>
			))}
		</section>
	);
}

function SuiteResultView({
	result,
	onStepThrough,
}: {
	readonly result: SuiteResult;
	readonly onStepThrough: (exemplar: LoadedExemplar) => void;
}) {
	const checked = result.rows.filter((r) => r.checks.length > 0);
	const passedChecks = checked.reduce(
		(sum, r) =>
			sum + (r.outcome.ok ? r.checks.length - r.outcome.failed.length : 0),
		0,
	);
	const totalChecks = checked.reduce((sum, r) => sum + r.checks.length, 0);
	const passedExemplars = checked.filter(
		(r) => r.outcome.ok && r.outcome.failed.length === 0,
	).length;
	return (
		<section className="run-result" aria-label={`Results for ${result.suite}`}>
			<h3>
				{result.suite}{" "}
				<span className="run-total">
					{passedExemplars} of {checked.length} exemplars passed ·{" "}
					{passedChecks} of {totalChecks} checks
				</span>
			</h3>
			{result.error !== undefined && (
				<p className="error" role="alert">
					{result.error}
				</p>
			)}
			<table className="run-table">
				<thead>
					<tr>
						<th>Exemplar</th>
						<th>Checks</th>
						<th>Failed</th>
						<th>Visited nodes</th>
						<th />
					</tr>
				</thead>
				<tbody>
					{result.rows.map((row) => (
						<tr
							key={row.number}
							className={
								row.outcome.ok && row.outcome.failed.length === 0
									? "passed"
									: row.checks.length > 0
										? "failed"
										: undefined
							}
						>
							<td>
								<Link href={exemplarHref(result.suite, row.number)}>
									#{row.number}
								</Link>
							</td>
							<td>
								{row.checks.length === 0
									? "no checks"
									: row.outcome.ok
										? `${row.checks.length - row.outcome.failed.length} of ${row.checks.length}`
										: "–"}
							</td>
							<td className="failed-checks">
								{row.outcome.ok
									? [
											...(row.outcome.finished ? [] : ["unfinished"]),
											...row.outcome.failed.map(checkText),
										].join("; ")
									: row.outcome.message}
							</td>
							<td>{row.outcome.ok ? row.outcome.visited : "–"}</td>
							<td>
								<button
									type="button"
									className="link-button"
									aria-label={`Step through ${result.suite} #${row.number}`}
									onClick={() =>
										onStepThrough({
											suite: result.suite,
											number: row.number,
											fen: row.fen,
											checks: row.checks,
										})
									}
								>
									Step through
								</button>
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</section>
	);
}
