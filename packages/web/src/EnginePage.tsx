import {
	type AnalysisAction,
	type Component,
	type Engine,
	MAX_COMPONENTS,
	MAX_DEPTH_SETTING,
	MAX_PARTS_PER_RULE,
	type Prerequisite,
} from "@chessalyzer/core";
import {
	type DragEvent,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { confirmEngineDeletion } from "./EnginesPage.tsx";
import {
	deleteEngine,
	editEngine,
	getEngine,
	type NamedEngine,
} from "./enginesClient.ts";
import type { FetchFn } from "./http.ts";
import { InlineEdit } from "./InlineEdit.tsx";
import { Link, useNavigation } from "./navigation.tsx";
import { ENGINES_HREF, engineHref } from "./routes.ts";
import {
	ACTION_CHOICES,
	type ActionKind,
	actionText,
	newAction,
	newPrerequisite,
	PREREQUISITE_CHOICES,
	type PrerequisiteKind,
	prerequisiteText,
	ruleText,
} from "./ruleText.ts";
import {
	type LoadedExemplar,
	type RuleMarks,
	StepThrough,
} from "./StepThrough.tsx";
import { SuiteRun } from "./SuiteRun.tsx";

export type EnginePageProps = {
	readonly name: string;
	readonly fetchFn: FetchFn;
	readonly confirm: (message: string) => boolean;
};

type Loaded =
	| { readonly state: "loading" }
	| { readonly state: "failed"; readonly message: string }
	| { readonly state: "loaded"; readonly engine: NamedEngine };

export function EnginePage({ name, fetchFn, confirm }: EnginePageProps) {
	const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });

	useEffect(() => {
		let current = true;
		getEngine(name, fetchFn).then((outcome) => {
			if (!current) return;
			setLoaded(
				outcome.ok
					? { state: "loaded", engine: outcome.value }
					: { state: "failed", message: outcome.message },
			);
		});
		return () => {
			current = false;
		};
	}, [name, fetchFn]);

	if (loaded.state === "loading") {
		return (
			<main className="page">
				<p className="muted">Loading the engine…</p>
			</main>
		);
	}
	if (loaded.state === "failed") {
		return (
			<main className="page">
				<h1>{name}</h1>
				<p className="error" role="alert">
					{loaded.message}
				</p>
				<p>
					<Link href={ENGINES_HREF}>Engines</Link>
				</p>
			</main>
		);
	}
	return (
		<EngineView initial={loaded.engine} fetchFn={fetchFn} confirm={confirm} />
	);
}

const RULE: Component = {
	kind: "rule",
	prerequisites: [{ kind: "is-root" }],
	actions: [{ kind: "expand" }],
};

function EngineView({
	initial,
	fetchFn,
	confirm,
}: {
	readonly initial: NamedEngine;
	readonly fetchFn: FetchFn;
	readonly confirm: (message: string) => boolean;
}) {
	const navigation = useNavigation();
	const [name, setName] = useState(initial.name);
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	// The rule open for editing, by its place in the list.
	const [editing, setEditing] = useState<number | null>(null);
	// The rule being dragged to a new place.
	const [dragging, setDragging] = useState<number | null>(null);
	const engine = useAutosavedEngine(initial, fetchFn);
	const [stepping, setStepping] = useState(false);
	const [marks, setMarks] = useState<RuleMarks>({ last: null, next: null });
	const [running, setRunning] = useState(false);
	const [load, setLoad] = useState<LoadedExemplar | null>(null);
	// Stepping and running both read the rules as they stand, so the rules hold still while either goes on.
	const locked = stepping || running;
	const onSession = useCallback((active: boolean, next: RuleMarks) => {
		setStepping(active);
		setMarks(next);
	}, []);

	async function rename(to: string | null): Promise<string | null> {
		if (to === null) return null;
		const renamed = await engine.rename(to);
		if (!renamed.ok) return renamed.message;
		setName(renamed.value.name);
		navigation.push(engineHref(renamed.value.name));
		return null;
	}

	async function remove(): Promise<void> {
		if (!confirmEngineDeletion(name, engine.components.length, confirm)) {
			return;
		}
		setBusy(true);
		const deleted = await deleteEngine(name, fetchFn);
		setBusy(false);
		if (deleted.ok) navigation.push(ENGINES_HREF);
		else setError(deleted.message);
	}

	const change = (next: Engine) => {
		if (!locked) engine.edit(next);
	};
	const replace = (i: number, rule: Component) =>
		change(engine.components.map((r, j) => (j === i ? rule : r)));

	function move(from: number, to: number): void {
		const rule = engine.components[from];
		if (rule === undefined || to < 0 || to >= engine.components.length) return;
		const next = engine.components.filter((_, j) => j !== from);
		next.splice(to, 0, rule);
		change(next);
		setEditing(null);
	}

	function drop(event: DragEvent<HTMLLIElement>, to: number): void {
		event.preventDefault();
		if (dragging !== null) move(dragging, to);
		setDragging(null);
	}

	return (
		<main className="page">
			<p className="breadcrumb">
				<Link href={ENGINES_HREF}>Engines</Link>
			</p>
			<div className="suite-heading">
				<h1>
					<InlineEdit
						label="Name"
						value={name}
						emptyText=""
						required
						maxLength={80}
						onSave={rename}
					/>
				</h1>
				<div className="suite-actions">
					<button
						className="danger"
						type="button"
						disabled={busy}
						onClick={remove}
					>
						Delete engine
					</button>
				</div>
			</div>
			{error !== null && (
				<p className="error" role="alert">
					{error}
				</p>
			)}
			<section className="panel" aria-labelledby="rules-heading">
				<div className="panel-heading">
					<h2 id="rules-heading">Rules</h2>
					<p className="muted engine-status" role="status">
						{engine.status}
					</p>
				</div>
				<p className="panel-body muted engine-help">
					The engine tries its rules on the current node, again and again, and
					the first that matches acts. When none matches, the analysis is done.
					{locked &&
						(stepping
							? " The rules are held still while you step through."
							: " The rules are held still while the engine runs on suites.")}
				</p>
				{engine.components.length === 0 ? (
					<p className="panel-body muted">No rules yet.</p>
				) : (
					<ol className="rule-list" aria-label="Rules">
						{engine.components.map((rule, i) => (
							<li
								// The list is the engine's own order, edited only here.
								// biome-ignore lint/suspicious/noArrayIndexKey: rules have no identity besides their place
								key={i}
								draggable={editing === null && !locked}
								className={
									[
										dragging === i && "dragging",
										marks.last === i && "matched-last",
										marks.next === i && "matches-next",
									]
										.filter(Boolean)
										.join(" ") || undefined
								}
								onDragStart={(event) => {
									event.dataTransfer?.setData("text/plain", String(i + 1));
									setDragging(i);
								}}
								onDragOver={(event) => event.preventDefault()}
								onDrop={(event) => drop(event, i)}
								onDragEnd={() => setDragging(null)}
							>
								<span className="rule-number">{i + 1}</span>
								<div className="rule-body">
									{editing === i ? (
										<RuleEditor
											number={i + 1}
											rule={rule}
											onChange={(next) => replace(i, next)}
										/>
									) : (
										<span className="rule-text">{ruleText(rule)}</span>
									)}
									{marks.last === i && (
										<span className="rule-mark last">Matched last</span>
									)}
									{marks.next === i && (
										<span className="rule-mark next">Matches next</span>
									)}
								</div>
								<span className="rule-actions">
									<button
										className="link-button"
										type="button"
										aria-label={`${editing === i ? "Done with" : "Edit"} rule ${i + 1}`}
										disabled={locked || (editing !== null && editing !== i)}
										onClick={() => setEditing(editing === i ? null : i)}
									>
										{editing === i ? "Done" : "Edit"}
									</button>
									<button
										className="link-button"
										type="button"
										aria-label={`Move rule ${i + 1} up`}
										disabled={locked || i === 0}
										onClick={() => move(i, i - 1)}
									>
										↑
									</button>
									<button
										className="link-button"
										type="button"
										aria-label={`Move rule ${i + 1} down`}
										disabled={locked || i === engine.components.length - 1}
										onClick={() => move(i, i + 1)}
									>
										↓
									</button>
									<button
										className="link-button"
										type="button"
										aria-label={`Delete rule ${i + 1}`}
										disabled={locked}
										onClick={() => {
											change(engine.components.filter((_, j) => j !== i));
											setEditing(null);
										}}
									>
										Delete
									</button>
								</span>
							</li>
						))}
					</ol>
				)}
				<div className="add-checks">
					<button
						className="secondary"
						type="button"
						disabled={locked || engine.components.length >= MAX_COMPONENTS}
						onClick={() => {
							change([...engine.components, RULE]);
							setEditing(engine.components.length);
						}}
					>
						Add rule
					</button>
				</div>
			</section>
			<StepThrough
				components={engine.components}
				fetchFn={fetchFn}
				load={load}
				onSession={onSession}
			/>
			<SuiteRun
				engine={name}
				components={engine.components}
				fetchFn={fetchFn}
				flush={engine.flush}
				onRunning={setRunning}
				onStepThrough={(exemplar) => {
					setLoad(exemplar);
					document
						.getElementById("step-heading")
						?.scrollIntoView?.({ behavior: "smooth" });
				}}
			/>
		</main>
	);
}

/** A rule's prerequisites and analysis actions, each picked from the vocabulary with its setting. */
function RuleEditor({
	number,
	rule,
	onChange,
}: {
	readonly number: number;
	readonly rule: Component;
	readonly onChange: (rule: Component) => void;
}) {
	return (
		<div className="rule-editor">
			<PartList
				legend="Prerequisites"
				part="prerequisite"
				rule={number}
				items={rule.prerequisites}
				choices={PREREQUISITE_CHOICES}
				text={prerequisiteText}
				make={(kind) => newPrerequisite(kind as PrerequisiteKind)}
				onChange={(prerequisites) => onChange({ ...rule, prerequisites })}
			/>
			<PartList
				legend="Analysis actions"
				part="action"
				rule={number}
				items={rule.actions}
				choices={ACTION_CHOICES}
				text={actionText}
				make={(kind) => newAction(kind as ActionKind)}
				onChange={(actions) => onChange({ ...rule, actions })}
			/>
		</div>
	);
}

type Part = Prerequisite | AnalysisAction;

const DEPTHS = Array.from({ length: MAX_DEPTH_SETTING + 1 }, (_, d) => d);

function PartList<T extends Part>({
	legend,
	part,
	rule,
	items,
	choices,
	text,
	make,
	onChange,
}: {
	readonly legend: string;
	readonly part: string;
	readonly rule: number;
	readonly items: readonly T[];
	readonly choices: readonly (readonly [string, string])[];
	readonly text: (item: T) => string;
	readonly make: (kind: string) => T;
	readonly onChange: (items: readonly T[]) => void;
}) {
	const set = (i: number, item: T) =>
		onChange(items.map((it, j) => (j === i ? item : it)));
	return (
		<fieldset className="part-list">
			<legend>{legend}</legend>
			{items.map((item, i) => {
				const label = `Rule ${rule} ${part} ${i + 1}`;
				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: parts have no identity besides their place
					<div className="part" key={i}>
						<select
							aria-label={label}
							title={text(item)}
							value={item.kind}
							onChange={(e) => set(i, make(e.target.value))}
						>
							{choices.map(([kind, choice]) => (
								<option key={kind} value={kind}>
									{choice}
								</option>
							))}
						</select>
						{"depth" in item && (
							<select
								aria-label={`${label} depth`}
								value={item.depth}
								onChange={(e) =>
									set(i, { ...item, depth: Number(e.target.value) })
								}
							>
								{DEPTHS.map((d) => (
									<option key={d} value={d}>
										{d}
									</option>
								))}
							</select>
						)}
						{"side" in item && (
							<select
								aria-label={`${label} side`}
								value={item.side}
								onChange={(e) =>
									set(i, { ...item, side: e.target.value as "w" | "b" })
								}
							>
								<option value="w">White</option>
								<option value="b">Black</option>
							</select>
						)}
						<button
							className="link-button"
							type="button"
							aria-label={`Remove ${label.toLowerCase()}`}
							// A rule needs at least one of each part.
							disabled={items.length === 1}
							onClick={() => onChange(items.filter((_, j) => j !== i))}
						>
							Remove
						</button>
					</div>
				);
			})}
			<button
				className="link-button"
				type="button"
				disabled={items.length >= MAX_PARTS_PER_RULE}
				onClick={() => {
					const [first] = choices;
					if (first !== undefined) onChange([...items, make(first[0])]);
				}}
			>
				Add {part === "action" ? "analysis action" : part}
			</button>
		</fieldset>
	);
}

type AutosavedEngine = {
	/** As the editor has them, saved or not. */
	readonly components: Engine;
	readonly edit: (components: Engine) => void;
	/** Renames through the same queue, so it cannot cross a save of the components on the way. */
	readonly rename: (
		to: string,
	) => Promise<
		{ ok: true; value: NamedEngine } | { ok: false; message: string }
	>;
	/** "Saved", or why not. Empty before the first edit. */
	readonly status: string;
	/** Settles once every edit so far has been sent. */
	readonly flush: () => Promise<void>;
};

/**
 * The engine's components, saved after every edit. Saves go one at a time and only the latest waiting one
 * is sent, so a quick run of edits cannot end with an older list saved.
 */
function useAutosavedEngine(
	initial: NamedEngine,
	fetchFn: FetchFn,
): AutosavedEngine {
	const [components, setComponents] = useState(initial.components);
	const [status, setStatus] = useState("");
	const name = useRef(initial.name);
	const queued = useRef<Engine | null>(null);
	const sending = useRef<Promise<void> | null>(null);

	async function drain(): Promise<void> {
		while (queued.current !== null) {
			const next = queued.current;
			queued.current = null;
			const saved = await editEngine(
				name.current,
				{ components: next },
				fetchFn,
			);
			if (queued.current !== null) continue;
			setStatus(saved.ok ? "Saved" : `Not saved: ${saved.message}`);
		}
	}

	function send(): Promise<void> {
		if (sending.current === null) {
			sending.current = drain().finally(() => {
				sending.current = null;
			});
		}
		return sending.current;
	}

	return {
		components,
		status,
		edit(next) {
			setComponents(next);
			queued.current = next;
			void send();
		},
		flush: async () => {
			await sending.current;
		},
		async rename(to) {
			await sending.current;
			const renamed = await editEngine(name.current, { name: to }, fetchFn);
			if (renamed.ok) name.current = renamed.value.name;
			return renamed;
		},
	};
}
