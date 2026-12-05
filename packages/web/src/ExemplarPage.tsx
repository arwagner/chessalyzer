import {
	boardMoves,
	type Check,
	type CheckIterations,
	MAX_CHECK_DEPTH,
	type Position,
	parsePosition,
	readMove,
} from "@chessalyzer/core";
import { type FormEvent, useEffect, useState } from "react";
import { BoardSquares } from "./Board.tsx";
import { checkText } from "./checkText.ts";
import { DescriptionEditor } from "./DescriptionEditor.tsx";
import { confirmRemoval } from "./ExemplarCard.tsx";
import type { FetchFn } from "./http.ts";
import { Link, useNavigation } from "./navigation.tsx";
import { suiteHref, workspaceHref } from "./routes.ts";
import {
	addCheck,
	deleteCheck,
	type Exemplar,
	getSuite,
	removeExemplar,
} from "./suitesClient.ts";

export type ExemplarPageProps = {
	readonly suite: string;
	readonly fen: string;
	readonly fetchFn: FetchFn;
	readonly confirm: (message: string) => boolean;
};

type Loaded =
	| { readonly state: "loading" }
	| { readonly state: "failed"; readonly message: string }
	| {
			readonly state: "loaded";
			readonly exemplar: Exemplar;
			readonly position: Position;
	  };

type Kind = Check["kind"];
type IterationsChoice = "every" | "deepest-finished" | "last" | "depth";

const ITERATIONS: readonly (readonly [IterationsChoice, string])[] = [
	["every", "Every iteration"],
	["deepest-finished", "Deepest finished"],
	["last", "Last"],
	["depth", "Depth…"],
];

export function ExemplarPage({
	suite,
	fen,
	fetchFn,
	confirm,
}: ExemplarPageProps) {
	const navigation = useNavigation();
	const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
	const [kind, setKind] = useState<Kind>("variation");
	const [line, setLine] = useState<readonly string[]>([]);
	const [iterations, setIterations] = useState<IterationsChoice>("every");
	const [depthText, setDepthText] = useState("1");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let current = true;
		getSuite(suite, fetchFn).then((outcome) => {
			if (!current) return;
			if (!outcome.ok) {
				setLoaded({ state: "failed", message: outcome.message });
				return;
			}
			const exemplar = outcome.value.exemplars.find((e) => e.fen === fen);
			const parsed = parsePosition(fen);
			setLoaded(
				exemplar === undefined
					? { state: "failed", message: `that position is not in ${suite}` }
					: !parsed.ok
						? { state: "failed", message: parsed.error }
						: { state: "loaded", exemplar, position: parsed.position },
			);
		});
		return () => {
			current = false;
		};
	}, [suite, fen, fetchFn]);

	if (loaded.state === "loading") {
		return (
			<main className="page">
				<p className="muted">Loading the exemplar…</p>
			</main>
		);
	}
	if (loaded.state === "failed") {
		return (
			<main className="page">
				<h1>Exemplar</h1>
				<p className="error" role="alert">
					{loaded.message}
				</p>
				<p>
					<Link href={suiteHref(suite)}>{suite}</Link>
				</p>
			</main>
		);
	}

	const { exemplar, position } = loaded;
	const shown = after(position, line);
	// A chosen-move check is one move, so the board stops taking moves once it has it.
	const full = kind === "chosen-move" && line.length >= 1;
	const depth = Number(depthText);
	const depthValid =
		depthText.trim() !== "" &&
		Number.isInteger(depth) &&
		depth >= 0 &&
		depth <= MAX_CHECK_DEPTH;
	const ready =
		!busy && line.length > 0 && (iterations !== "depth" || depthValid);

	function update(change: Partial<Exemplar>): void {
		setLoaded({
			state: "loaded",
			position,
			exemplar: { ...exemplar, ...change },
		});
	}

	function chooseKind(next: Kind): void {
		setKind(next);
		if (next === "chosen-move") setLine((moves) => moves.slice(0, 1));
	}

	async function add(event: FormEvent): Promise<void> {
		event.preventDefault();
		const chosen: CheckIterations =
			iterations === "depth" ? { depth } : iterations;
		const [first = ""] = line;
		const check: Check =
			kind === "variation"
				? { kind, moves: line, iterations: chosen }
				: { kind, move: first, iterations: chosen };
		setBusy(true);
		const added = await addCheck(suite, fen, check, fetchFn);
		setBusy(false);
		if (!added.ok) {
			setError(added.message);
			return;
		}
		setError(null);
		setLine([]);
		update({ checks: [...exemplar.checks, added.value] });
	}

	async function removeCheck(id: number): Promise<void> {
		setBusy(true);
		const removed = await deleteCheck(suite, fen, id, fetchFn);
		setBusy(false);
		if (!removed.ok) {
			setError(removed.message);
			return;
		}
		update({ checks: exemplar.checks.filter((c) => c.id !== id) });
	}

	async function remove(): Promise<void> {
		if (!confirmRemoval(exemplar, confirm)) return;
		setBusy(true);
		const removed = await removeExemplar(suite, fen, fetchFn);
		setBusy(false);
		if (removed.ok) navigation.push(suiteHref(suite));
		else setError(removed.message);
	}

	return (
		<main className="page">
			<p className="breadcrumb">
				<Link href={suiteHref(suite)}>{suite}</Link>
			</p>
			<div className="suite-heading">
				<h1>Exemplar</h1>
				<div className="suite-actions">
					<Link className="secondary button-link" href={workspaceHref(fen)}>
						Open in workspace
					</Link>
					<button
						className="danger"
						type="button"
						disabled={busy}
						onClick={remove}
					>
						Remove exemplar
					</button>
				</div>
			</div>
			<div className="exemplar-layout">
				<div className="exemplar-board">
					{/* Keyed by the position, so a selection never carries over to a different board. */}
					<BoardSquares
						key={shown}
						fen={shown}
						play={
							full
								? undefined
								: {
										moves: boardMoves(shown),
										onMove: (san) => setLine((moves) => [...moves, san]),
									}
						}
					/>
					<code className="exemplar-fen">{fen}</code>
					<DescriptionEditor
						suite={suite}
						fen={fen}
						description={exemplar.description}
						fetchFn={fetchFn}
						onDescribed={(description) => update({ description })}
					/>
				</div>
				<div className="inspector">
					<section className="panel" aria-labelledby="add-check-heading">
						<div className="panel-heading">
							<h2 id="add-check-heading">Add a check</h2>
						</div>
						<form onSubmit={add}>
							<fieldset className="kind">
								<legend>Kind</legend>
								<label>
									<input
										type="radio"
										name="kind"
										checked={kind === "variation"}
										onChange={() => chooseKind("variation")}
									/>
									Variation
								</label>
								<label>
									<input
										type="radio"
										name="kind"
										checked={kind === "chosen-move"}
										onChange={() => chooseKind("chosen-move")}
									/>
									Chosen move
								</label>
							</fieldset>
							<div className="field">
								<span className="label">
									{kind === "variation"
										? "Play the variation on the board"
										: "Play the move on the board"}
								</span>
								<output className="line" aria-label="Line">
									{line.join(" ")}
								</output>
								<div className="line-actions">
									<button
										className="link-button"
										type="button"
										disabled={line.length === 0}
										onClick={() => setLine((moves) => moves.slice(0, -1))}
									>
										Back
									</button>
									<button
										className="link-button"
										type="button"
										disabled={line.length === 0}
										onClick={() => setLine([])}
									>
										Reset
									</button>
								</div>
							</div>
							<div className="field-pair">
								<div className="field">
									<label htmlFor="check-iterations">Iterations</label>
									<select
										id="check-iterations"
										value={iterations}
										onChange={(e) =>
											setIterations(e.target.value as IterationsChoice)
										}
									>
										{ITERATIONS.map(([value, label]) => (
											<option key={value} value={value}>
												{label}
											</option>
										))}
									</select>
								</div>
								{iterations === "depth" && (
									<div className="field">
										<label htmlFor="check-depth">Depth</label>
										<input
											id="check-depth"
											type="number"
											min={0}
											max={MAX_CHECK_DEPTH}
											step={1}
											value={depthText}
											onChange={(e) => setDepthText(e.target.value)}
										/>
									</div>
								)}
							</div>
							<button className="run" type="submit" disabled={!ready}>
								Add check
							</button>
							{error !== null && (
								<p className="error" role="alert">
									{error}
								</p>
							)}
						</form>
					</section>
					<section className="panel" aria-labelledby="checks-heading">
						<div className="panel-heading">
							<h2 id="checks-heading">Checks</h2>
						</div>
						{exemplar.checks.length === 0 ? (
							<p className="panel-body muted">No checks yet.</p>
						) : (
							<ul className="check-list" aria-label="Checks">
								{exemplar.checks.map((check) => {
									const text = checkText(check);
									return (
										<li key={check.id}>
											<span className="check-text">{text}</span>
											<button
												className="link-button"
												type="button"
												disabled={busy}
												aria-label={`Delete check: ${text}`}
												onClick={() => removeCheck(check.id)}
											>
												Delete
											</button>
										</li>
									);
								})}
							</ul>
						)}
					</section>
				</div>
			</div>
		</main>
	);
}

/** The position after `line`, which the board built from legal moves, so every move reads. */
function after(position: Position, line: readonly string[]): Position {
	let at = position;
	for (const san of line) {
		const read = readMove(at, san);
		if (!read.ok) throw new Error(read.error);
		at = read.position;
	}
	return at;
}
