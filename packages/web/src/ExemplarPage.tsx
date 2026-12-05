import {
	boardMoves,
	type Check,
	type CheckIterations,
	MAX_CHECK_DEPTH,
	type Position,
	parsePosition,
	readMove,
} from "@chessalyzer/core";
import { useEffect, useRef, useState } from "react";
import { BoardSquares } from "./Board.tsx";
import { BoardEditor } from "./BoardEditor.tsx";
import { checkText } from "./checkText.ts";
import { confirmRemoval, DescriptionEdit } from "./ExemplarCard.tsx";
import type { FetchFn } from "./http.ts";
import { InlineEdit } from "./InlineEdit.tsx";
import { Link, useNavigation } from "./navigation.tsx";
import { suiteHref, workspaceHref } from "./routes.ts";
import {
	addCheck,
	deleteCheck,
	type Exemplar,
	editExemplar,
	getSuite,
	removeExemplar,
	type StoredCheck,
	updateCheck,
} from "./suitesClient.ts";

export type ExemplarPageProps = {
	readonly suite: string;
	readonly number: number;
	readonly fetchFn: FetchFn;
	readonly confirm: (message: string) => boolean;
};

type Loaded =
	| { readonly state: "loading" }
	| { readonly state: "failed"; readonly message: string }
	| { readonly state: "loaded"; readonly exemplar: Exemplar };

export function ExemplarPage({
	suite,
	number,
	fetchFn,
	confirm,
}: ExemplarPageProps) {
	const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });

	useEffect(() => {
		let current = true;
		getSuite(suite, fetchFn).then((outcome) => {
			if (!current) return;
			if (!outcome.ok) {
				setLoaded({ state: "failed", message: outcome.message });
				return;
			}
			const exemplar = outcome.value.exemplars.find((e) => e.number === number);
			setLoaded(
				exemplar === undefined
					? { state: "failed", message: `no exemplar ${number} in ${suite}` }
					: { state: "loaded", exemplar },
			);
		});
		return () => {
			current = false;
		};
	}, [suite, number, fetchFn]);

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
				<h1>Exemplar {number}</h1>
				<p className="error" role="alert">
					{loaded.message}
				</p>
				<p>
					<Link href={suiteHref(suite)}>{suite}</Link>
				</p>
			</main>
		);
	}
	return (
		<ExemplarView
			suite={suite}
			initial={loaded.exemplar}
			fetchFn={fetchFn}
			confirm={confirm}
		/>
	);
}

type Kind = Check["kind"];
type IterationsChoice = "every" | "deepest-finished" | "last" | "depth";

const ITERATIONS: readonly (readonly [IterationsChoice, string])[] = [
	["every", "Every iteration"],
	["deepest-finished", "Deepest finished"],
	["last", "Last"],
	["depth", "Depth…"],
];

/** A check being written on the board: a new one (`id` null), or a change to one the exemplar has. */
type CheckDraft = {
	readonly id: number | null;
	readonly kind: Kind;
	readonly line: readonly string[];
	readonly iterations: IterationsChoice;
	readonly depthText: string;
};

function draftOf(stored: StoredCheck): CheckDraft {
	const { iterations } = stored;
	return {
		id: stored.id,
		kind: stored.kind,
		line: stored.kind === "variation" ? stored.moves : [stored.move],
		iterations: typeof iterations === "string" ? iterations : "depth",
		depthText: typeof iterations === "string" ? "1" : String(iterations.depth),
	};
}

function ExemplarView({
	suite,
	initial,
	fetchFn,
	confirm,
}: {
	readonly suite: string;
	readonly initial: Exemplar;
	readonly fetchFn: FetchFn;
	readonly confirm: (message: string) => boolean;
}) {
	const navigation = useNavigation();
	const { number } = initial;
	// As the server last kept it.
	const [exemplar, setExemplar] = useState(initial);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	// null while the board edits the position rather than a check.
	const [check, setCheck] = useState<CheckDraft | null>(null);
	const [checkError, setCheckError] = useState<string | null>(null);
	const position = useAutosavedPosition(suite, exemplar, setExemplar, fetchFn);

	const saved = readPosition(exemplar.fen);
	const unsaved = position.board !== exemplar.fen;
	const canWriteChecks = check === null && !unsaved && !busy;

	async function remove(): Promise<void> {
		if (!confirmRemoval(exemplar, confirm)) return;
		setBusy(true);
		const removed = await removeExemplar(suite, number, fetchFn);
		setBusy(false);
		if (removed.ok) navigation.push(suiteHref(suite));
		else setError(removed.message);
	}

	async function removeCheck(id: number): Promise<void> {
		setBusy(true);
		const removed = await deleteCheck(suite, number, id, fetchFn);
		setBusy(false);
		if (!removed.ok) {
			setError(removed.message);
			return;
		}
		setError(null);
		setExemplar((e) => ({ ...e, checks: e.checks.filter((c) => c.id !== id) }));
	}

	function start(draft: CheckDraft): void {
		setCheck(draft);
		setCheckError(null);
	}

	async function finish(written: Check, id: number | null): Promise<void> {
		setBusy(true);
		const stored =
			id === null
				? await addCheck(suite, number, written, fetchFn)
				: await updateCheck(suite, number, id, written, fetchFn);
		setBusy(false);
		if (!stored.ok) {
			setCheckError(stored.message);
			return;
		}
		setExemplar((e) => ({
			...e,
			checks:
				id === null
					? [...e.checks, stored.value]
					: e.checks.map((c) => (c.id === id ? stored.value : c)),
		}));
		setCheck(null);
	}

	return (
		<main className="page">
			<p className="breadcrumb">
				<Link href={suiteHref(suite)}>{suite}</Link>
			</p>
			<div className="suite-heading">
				<h1>Exemplar {number}</h1>
				<div className="suite-actions">
					<Link
						className="secondary button-link"
						href={workspaceHref(exemplar.fen)}
					>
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
			{error !== null && (
				<p className="error" role="alert">
					{error}
				</p>
			)}
			<div className="exemplar-layout">
				<div className="exemplar-board">
					{check === null ? (
						<>
							<BoardEditor fen={position.board} onChange={position.edit} />
							<p className="position-status muted" role="status">
								{position.status}
							</p>
						</>
					) : (
						<CheckBoard position={saved} draft={check} onChange={setCheck} />
					)}
					<InlineEdit
						label="FEN"
						value={position.board}
						emptyText=""
						required
						className="exemplar-fen"
						onSave={async (fen) => {
							if (fen !== null && check === null) position.edit(fen);
							return null;
						}}
					/>
					<DescriptionEdit
						suite={suite}
						exemplar={exemplar}
						fetchFn={fetchFn}
						onEdited={(edited) =>
							setExemplar((e) => ({ ...e, description: edited.description }))
						}
					/>
				</div>
				<div className="inspector">
					{check !== null && (
						<CheckForm
							draft={check}
							busy={busy}
							error={checkError}
							onChange={setCheck}
							onDone={finish}
							onCancel={() => setCheck(null)}
						/>
					)}
					<section className="panel" aria-labelledby="checks-heading">
						<div className="panel-heading">
							<h2 id="checks-heading">Checks</h2>
						</div>
						{exemplar.checks.length === 0 ? (
							<p className="panel-body muted">No checks yet.</p>
						) : (
							<ul className="check-list" aria-label="Checks">
								{exemplar.checks.map((stored) => {
									const text = checkText(stored);
									const editing = check?.id === stored.id;
									return (
										<li
											key={stored.id}
											className={editing ? "editing" : undefined}
											aria-current={editing ? "true" : undefined}
										>
											<span className="check-text">{text}</span>
											<span className="check-actions">
												<button
													className="link-button"
													type="button"
													disabled={!canWriteChecks}
													aria-label={`Edit check: ${text}`}
													onClick={() => start(draftOf(stored))}
												>
													Edit
												</button>
												<button
													className="link-button"
													type="button"
													disabled={busy || check !== null}
													aria-label={`Delete check: ${text}`}
													onClick={() => removeCheck(stored.id)}
												>
													Delete
												</button>
											</span>
										</li>
									);
								})}
							</ul>
						)}
						<div className="add-checks">
							{(["variation", "chosen-move"] as const).map((kind) => (
								<button
									key={kind}
									className="secondary"
									type="button"
									disabled={!canWriteChecks}
									onClick={() =>
										start({
											id: null,
											kind,
											line: [],
											iterations: "every",
											depthText: "1",
										})
									}
								>
									{kind === "variation" ? "Add variation" : "Add chosen move"}
								</button>
							))}
						</div>
					</section>
				</div>
			</div>
		</main>
	);
}

type AutosavedPosition = {
	/** The position on the board, saved or not. */
	readonly board: string;
	readonly edit: (fen: string) => void;
	/** "Saved", or why the board is not. Empty before the first edit. */
	readonly status: string;
};

/**
 * The exemplar's position as the editor sets it up on the board, saved after every edit that leaves a legal
 * position. Saves go one at a time, and a reply is only shown if no edit has come since, so a quick run of
 * edits cannot end with an older position saved or reported.
 */
function useAutosavedPosition(
	suite: string,
	exemplar: Exemplar,
	onSaved: (exemplar: Exemplar) => void,
	fetchFn: FetchFn,
): AutosavedPosition {
	const [board, setBoard] = useState(exemplar.fen);
	const [status, setStatus] = useState("");
	const edits = useRef(0);
	const queued = useRef<{ fen: string; edit: number } | null>(null);
	const sending = useRef(false);

	async function send(): Promise<void> {
		if (sending.current) return;
		sending.current = true;
		while (queued.current !== null) {
			const { fen, edit } = queued.current;
			queued.current = null;
			const saved = await editExemplar(
				suite,
				exemplar.number,
				{ fen },
				fetchFn,
			);
			if (saved.ok) onSaved(saved.value);
			if (edit !== edits.current) continue;
			if (saved.ok) {
				setBoard(saved.value.fen);
				setStatus("Saved");
			} else {
				setStatus(`Not saved: ${saved.message}`);
			}
		}
		sending.current = false;
	}

	function edit(fen: string): void {
		edits.current += 1;
		setBoard(fen);
		const parsed = parsePosition(fen);
		if (!parsed.ok) {
			queued.current = null;
			setStatus(`Not saved: ${parsed.error}`);
			return;
		}
		queued.current = { fen: parsed.position, edit: edits.current };
		void send();
	}

	return { board, edit, status };
}

/** The exemplar's saved position with the draft's moves played on it, taking the next move by click. */
function CheckBoard({
	position,
	draft,
	onChange,
}: {
	readonly position: Position;
	readonly draft: CheckDraft;
	readonly onChange: (draft: CheckDraft) => void;
}) {
	const shown = after(position, draft.line);
	// A chosen-move check is one move, so the board stops taking moves once it has it.
	const full = draft.kind === "chosen-move" && draft.line.length >= 1;
	return (
		// Keyed by the position, so a selection never carries over to a different board.
		<BoardSquares
			key={shown}
			fen={shown}
			play={
				full
					? undefined
					: {
							moves: boardMoves(shown),
							onMove: (san) =>
								onChange({ ...draft, line: [...draft.line, san] }),
						}
			}
		/>
	);
}

function CheckForm({
	draft,
	busy,
	error,
	onChange,
	onDone,
	onCancel,
}: {
	readonly draft: CheckDraft;
	readonly busy: boolean;
	readonly error: string | null;
	readonly onChange: (draft: CheckDraft) => void;
	readonly onDone: (check: Check, id: number | null) => void;
	readonly onCancel: () => void;
}) {
	const { kind, line, iterations, depthText } = draft;
	const depth = Number(depthText);
	const depthValid =
		depthText.trim() !== "" &&
		Number.isInteger(depth) &&
		depth >= 0 &&
		depth <= MAX_CHECK_DEPTH;
	const ready =
		!busy && line.length > 0 && (iterations !== "depth" || depthValid);
	const heading =
		draft.id !== null
			? "Edit check"
			: kind === "variation"
				? "New variation"
				: "New chosen move";

	function done(): void {
		const chosen: CheckIterations =
			iterations === "depth" ? { depth } : iterations;
		const [first = ""] = line;
		onDone(
			kind === "variation"
				? { kind, moves: line, iterations: chosen }
				: { kind, move: first, iterations: chosen },
			draft.id,
		);
	}

	return (
		<section className="panel" aria-labelledby="check-form-heading">
			<div className="panel-heading">
				<h2 id="check-form-heading">{heading}</h2>
			</div>
			<div className="check-form">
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
							onClick={() => onChange({ ...draft, line: line.slice(0, -1) })}
						>
							Back
						</button>
						<button
							className="link-button"
							type="button"
							disabled={line.length === 0}
							onClick={() => onChange({ ...draft, line: [] })}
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
								onChange({
									...draft,
									iterations: e.target.value as IterationsChoice,
								})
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
								onChange={(e) =>
									onChange({ ...draft, depthText: e.target.value })
								}
							/>
						</div>
					)}
				</div>
				<div className="check-form-actions">
					<button
						className="run"
						type="button"
						disabled={!ready}
						onClick={done}
					>
						Done
					</button>
					<button className="link-button" type="button" onClick={onCancel}>
						Cancel
					</button>
				</div>
				{error !== null && (
					<p className="error" role="alert">
						{error}
					</p>
				)}
			</div>
		</section>
	);
}

/** The server only keeps valid positions, so failing to read one it gave back is a bug. */
function readPosition(fen: string): Position {
	const parsed = parsePosition(fen);
	if (!parsed.ok) throw new Error(parsed.error);
	return parsed.position;
}

/**
 * The position after `line`. A check written for an earlier position may no longer read from this one, so the
 * line stops at the first move that does not.
 */
function after(position: Position, line: readonly string[]): Position {
	let at = position;
	for (const san of line) {
		const read = readMove(at, san);
		if (!read.ok) break;
		at = read.position;
	}
	return at;
}
