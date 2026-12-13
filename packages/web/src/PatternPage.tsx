import {
	type AssertionTemplate,
	type BoardRelation,
	CLAIMS,
	type Claim,
	DOMAINS,
	type Domain,
	type Engine,
	MAX_ASSERTIONS,
	MAX_PLAN_STEPS,
	MAX_RELATIONS,
	MAX_THREAT_TERMS,
	MAX_VARIABLES,
	type Match,
	matchPattern,
	type Pattern,
	type PatternVariable,
	parseEngine,
	parsePosition,
	RELATION_ARGUMENTS,
	RELATION_KINDS,
	type RelationKind,
	type StepTemplate,
	type ThreatTerm,
	tactics,
} from "@chessalyzer/core";
import { useEffect, useState } from "react";
import { START_FEN } from "./App.tsx";
import { BoardEditor } from "./BoardEditor.tsx";
import { renamePattern, renameVariable, replacePattern } from "./engineEdit.ts";
import { getEngine, type NamedEngine } from "./enginesClient.ts";
import type { FetchFn } from "./http.ts";
import { InlineEdit } from "./InlineEdit.tsx";
import { Link, useNavigation } from "./navigation.tsx";
import {
	assertionText,
	bindingsText,
	CLAIM_LABELS,
	DOMAIN_LABELS,
	planText,
	RELATION_LABELS,
	relationText,
} from "./patternText.ts";
import { ENGINES_HREF, engineHref, patternHref } from "./routes.ts";
import { useAutosavedEngine } from "./useAutosavedEngine.ts";

export type PatternPageProps = {
	readonly engine: string;
	readonly name: string;
	readonly fetchFn: FetchFn;
};

type Loaded =
	| { readonly state: "loading" }
	| { readonly state: "failed"; readonly message: string }
	| { readonly state: "loaded"; readonly engine: NamedEngine };

/** One of an engine's patterns, edited beside a board that shows every way it matches as it changes. */
export function PatternPage({ engine, name, fetchFn }: PatternPageProps) {
	const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });

	useEffect(() => {
		let current = true;
		getEngine(engine, fetchFn).then((outcome) => {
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
	}, [engine, fetchFn]);

	if (loaded.state === "loading") {
		return (
			<main className="page">
				<p className="muted">Loading the pattern…</p>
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
	return <PatternView initial={loaded.engine} name={name} fetchFn={fetchFn} />;
}

function PatternView({
	initial,
	name: initialName,
	fetchFn,
}: {
	readonly initial: NamedEngine;
	readonly name: string;
	readonly fetchFn: FetchFn;
}) {
	const navigation = useNavigation();
	const saved = useAutosavedEngine(initial, fetchFn);
	const [name, setName] = useState(initialName);
	const [fen, setFen] = useState(START_FEN);
	const [picked, setPicked] = useState(0);
	const engine = saved.engine;
	const pattern = engine.patterns.find((p) => p.name === name);

	if (pattern === undefined) {
		return (
			<main className="page">
				<p className="breadcrumb">
					<Link href={ENGINES_HREF}>Engines</Link> /{" "}
					<Link href={engineHref(initial.name)}>{initial.name}</Link>
				</p>
				<h1>{name}</h1>
				<p className="error" role="alert">
					{initial.name} has no pattern named {name}.
				</p>
			</main>
		);
	}

	const change = (next: Pattern) =>
		saved.edit(replacePattern(engine, name, next));

	function rename(to: string | null): Promise<string | null> {
		if (to === null || to === name) return Promise.resolve(null);
		if (engine.patterns.some((p) => p.name === to)) {
			return Promise.resolve(`a pattern is already named ${to}`);
		}
		saved.edit(renamePattern(engine, name, to));
		setName(to);
		navigation.push(patternHref(initial.name, to));
		return Promise.resolve(null);
	}

	const matched = matchesOn(engine, name, fen);
	const shown = matched.ok ? matched.matches[picked] : undefined;
	const highlights = new Map(
		(shown?.bindings ?? []).map((b) => [b.square, b.variable]),
	);

	return (
		<main className="page">
			<p className="breadcrumb">
				<Link href={ENGINES_HREF}>Engines</Link> /{" "}
				<Link href={engineHref(initial.name)}>{initial.name}</Link>
			</p>
			<div className="suite-heading">
				<h1>
					<InlineEdit
						label="Pattern name"
						value={name}
						emptyText=""
						required
						maxLength={40}
						onSave={rename}
					/>
				</h1>
				<p className="muted engine-status" role="status">
					{saved.status}
				</p>
			</div>
			<div className="pattern-layout">
				<section className="panel" aria-labelledby="pattern-heading">
					<div className="panel-heading">
						<h2 id="pattern-heading">Pattern</h2>
					</div>
					<PatternForm engine={engine} pattern={pattern} onChange={change} />
				</section>
				<section className="panel" aria-labelledby="matches-heading">
					<div className="panel-heading">
						<h2 id="matches-heading">Matches</h2>
					</div>
					<div className="panel-body">
						<BoardEditor
							fen={fen}
							highlights={highlights}
							onChange={(next) => {
								setFen(next);
								setPicked(0);
							}}
						/>
						<div className="field">
							<label htmlFor="pattern-fen">Position FEN</label>
							<input
								id="pattern-fen"
								value={fen}
								spellCheck={false}
								onChange={(e) => {
									setFen(e.target.value);
									setPicked(0);
								}}
							/>
						</div>
						{matched.ok ? (
							<MatchList
								matches={matched.matches}
								picked={picked}
								onPick={setPicked}
							/>
						) : (
							<p className="muted" role="status">
								{matched.message}
							</p>
						)}
					</div>
				</section>
			</div>
		</main>
	);
}

type Matched =
	| { readonly ok: true; readonly matches: readonly Match[] }
	| { readonly ok: false; readonly message: string };

/** The pattern's matches on the position, as the engine would find them, once both read. */
function matchesOn(engine: Engine, name: string, fen: string): Matched {
	const position = parsePosition(fen);
	if (!position.ok) return { ok: false, message: "Set up a legal position." };
	const read = parseEngine(engine);
	if (!read.ok) {
		return { ok: false, message: `Matches wait until it reads: ${read.error}` };
	}
	const pattern = read.engine.patterns.find((p) => p.name === name);
	if (pattern === undefined) return { ok: false, message: "" };
	return {
		ok: true,
		matches: matchPattern(tactics(position.position), pattern),
	};
}

function MatchList({
	matches,
	picked,
	onPick,
}: {
	readonly matches: readonly Match[];
	readonly picked: number;
	readonly onPick: (i: number) => void;
}) {
	if (matches.length === 0) {
		return <p className="muted">No match here.</p>;
	}
	return (
		<>
			<p className="muted">
				{matches.length} {matches.length === 1 ? "match" : "matches"}. Pick one
				to mark its pieces and squares on the board.
			</p>
			<ol className="match-list" aria-label="Matches">
				{matches.map((m, i) => (
					<li key={bindingsText(m)}>
						<button
							type="button"
							className="secondary"
							aria-pressed={i === picked}
							onClick={() => onPick(i)}
						>
							{bindingsText(m)}
						</button>
						{i === picked && (
							<ul>
								{m.assertions.map((a) => (
									<li key={assertionText(a)}>{assertionText(a)}</li>
								))}
								{m.plan !== null && <li>Plan: {planText(m.plan)}</li>}
							</ul>
						)}
					</li>
				))}
			</ol>
		</>
	);
}

const isPieceDomain = (d: Domain) => d !== "square";

function PatternForm({
	engine,
	pattern,
	onChange,
}: {
	readonly engine: Engine;
	readonly pattern: Pattern;
	readonly onChange: (pattern: Pattern) => void;
}) {
	const variables = pattern.variables;
	const pieces = variables.filter((v) => isPieceDomain(v.domain));
	const ours = variables.filter(
		(v) => v.domain === "our-piece" || v.domain === "our-king",
	);
	const firstName = (from: readonly PatternVariable[]) => from[0]?.name ?? "";

	const setVariables = (next: readonly PatternVariable[]) =>
		onChange({ ...pattern, variables: next });
	const setRelations = (next: readonly BoardRelation[]) =>
		onChange({ ...pattern, relations: next });
	const setAssertions = (next: readonly AssertionTemplate[]) =>
		onChange({ ...pattern, assertions: next });

	function newRelation(kind: RelationKind, negated = false): BoardRelation {
		const relation: Record<string, unknown> = { kind, negated };
		for (const a of RELATION_ARGUMENTS[kind]) {
			relation[a.name] = firstName(a.piece ? pieces : variables);
		}
		if (kind === "exchange-at-least") relation.centipawns = 1;
		return relation as BoardRelation;
	}

	return (
		<div className="pattern-form">
			<fieldset className="part-list">
				<legend>Pattern variables</legend>
				{variables.map((v, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a variable is renamed in place, so its place is its identity
					<div className="part" key={i}>
						<input
							aria-label={`Variable ${i + 1} name`}
							value={v.name}
							size={8}
							onChange={(e) =>
								onChange(renameVariable(pattern, v.name, e.target.value))
							}
						/>
						<select
							aria-label={`Variable ${i + 1} domain`}
							value={v.domain}
							onChange={(e) =>
								setVariables(
									variables.map((x, j) =>
										j === i ? { ...x, domain: e.target.value as Domain } : x,
									),
								)
							}
						>
							{DOMAINS.map((d) => (
								<option key={d} value={d}>
									{DOMAIN_LABELS[d]}
								</option>
							))}
						</select>
						<button
							className="link-button"
							type="button"
							aria-label={`Remove variable ${i + 1}`}
							onClick={() => setVariables(variables.filter((_, j) => j !== i))}
						>
							Remove
						</button>
					</div>
				))}
				<button
					className="link-button"
					type="button"
					disabled={variables.length >= MAX_VARIABLES}
					onClick={() =>
						setVariables([
							...variables,
							{ name: freeVariable(variables), domain: "square" },
						])
					}
				>
					Add variable
				</button>
			</fieldset>

			<fieldset className="part-list">
				<legend>Board relations</legend>
				<p className="muted">
					Every relation must hold. Negated relations sharing a variable no
					other relation has say there is no such piece or square for which they
					all hold.
				</p>
				{pattern.relations.map((r, i) => {
					const label = `Relation ${i + 1}`;
					const set = (next: BoardRelation) =>
						setRelations(pattern.relations.map((x, j) => (j === i ? next : x)));
					return (
						// biome-ignore lint/suspicious/noArrayIndexKey: relations have no identity besides their place
						<div className="part" key={i} title={relationText(r)}>
							<label className="checkbox-inline">
								<input
									type="checkbox"
									aria-label={`${label} negated`}
									checked={r.negated}
									onChange={(e) => set({ ...r, negated: e.target.checked })}
								/>{" "}
								not
							</label>
							<select
								aria-label={label}
								value={r.kind}
								onChange={(e) =>
									set(newRelation(e.target.value as RelationKind, r.negated))
								}
							>
								{RELATION_KINDS.map((k) => (
									<option key={k} value={k}>
										{RELATION_LABELS[k].replace(/\{(\w+)\}/g, "…")}
									</option>
								))}
							</select>
							{RELATION_ARGUMENTS[r.kind].map((a) => (
								<VariablePicker
									key={a.name}
									label={`${label} ${a.name}`}
									value={(r as unknown as Record<string, string>)[a.name] ?? ""}
									from={a.piece ? pieces : variables}
									onChange={(v) => set({ ...r, [a.name]: v } as BoardRelation)}
								/>
							))}
							{r.kind === "exchange-at-least" && (
								<input
									type="number"
									aria-label={`${label} centipawns`}
									value={r.centipawns}
									onChange={(e) =>
										set({
											...r,
											centipawns: Math.round(Number(e.target.value)),
										})
									}
								/>
							)}
							<button
								className="link-button"
								type="button"
								aria-label={`Remove relation ${i + 1}`}
								disabled={pattern.relations.length === 1}
								onClick={() =>
									setRelations(pattern.relations.filter((_, j) => j !== i))
								}
							>
								Remove
							</button>
						</div>
					);
				})}
				<button
					className="link-button"
					type="button"
					disabled={pattern.relations.length >= MAX_RELATIONS}
					onClick={() =>
						setRelations([...pattern.relations, newRelation("attacks")])
					}
				>
					Add relation
				</button>
			</fieldset>

			<fieldset className="part-list">
				<legend>Assertions</legend>
				{pattern.assertions.length === 0 && (
					<p className="muted">It asserts nothing.</p>
				)}
				{pattern.assertions.map((a, i) => {
					const label = `Assertion ${i + 1}`;
					const set = (next: AssertionTemplate) =>
						setAssertions(
							pattern.assertions.map((x, j) => (j === i ? next : x)),
						);
					return (
						// biome-ignore lint/suspicious/noArrayIndexKey: assertions have no identity besides their place
						<div className="part" key={i}>
							<select
								aria-label={`${label} subject`}
								value={a.subject ?? ""}
								onChange={(e) =>
									set({
										...a,
										subject: e.target.value === "" ? null : e.target.value,
									})
								}
							>
								<option value="">the position</option>
								{variables.map((v) => (
									<option key={v.name} value={v.name}>
										{v.name}
									</option>
								))}
							</select>
							is
							<select
								aria-label={`${label} claim`}
								value={a.claim}
								onChange={(e) => set({ ...a, claim: e.target.value as Claim })}
							>
								{CLAIMS.map((c) => (
									<option key={c} value={c}>
										{CLAIM_LABELS[c]}
									</option>
								))}
							</select>
							<button
								className="link-button"
								type="button"
								aria-label={`Remove assertion ${i + 1}`}
								onClick={() =>
									setAssertions(pattern.assertions.filter((_, j) => j !== i))
								}
							>
								Remove
							</button>
						</div>
					);
				})}
				<button
					className="link-button"
					type="button"
					disabled={pattern.assertions.length >= MAX_ASSERTIONS}
					onClick={() =>
						setAssertions([
							...pattern.assertions,
							{ claim: "attacked", subject: firstName(variables) || null },
						])
					}
				>
					Add assertion
				</button>
			</fieldset>

			<PlanForm
				engine={engine}
				pattern={pattern}
				ours={ours}
				pieces={pieces}
				onChange={onChange}
			/>
		</div>
	);
}

function PlanForm({
	engine,
	pattern,
	ours,
	pieces,
	onChange,
}: {
	readonly engine: Engine;
	readonly pattern: Pattern;
	readonly ours: readonly PatternVariable[];
	readonly pieces: readonly PatternVariable[];
	readonly onChange: (pattern: Pattern) => void;
}) {
	const variables = pattern.variables;
	const plan = pattern.plan;
	const firstName = (from: readonly PatternVariable[]) => from[0]?.name ?? "";

	function newStep(kind: StepTemplate["kind"]): StepTemplate {
		if (kind === "move") {
			return { kind, piece: firstName(ours), square: firstName(variables) };
		}
		const source = engine.knowledgeSources[0];
		return {
			kind,
			knowledgeSource: source?.name ?? "",
			arguments: (source?.parameters ?? []).map((p) => ({
				parameter: p.name,
				variable: firstName(variables.filter((v) => v.domain === p.domain)),
			})),
		};
	}

	function newTerm(kind: ThreatTerm["kind"]): ThreatTerm {
		if (kind === "constant") return { kind, centipawns: 100 };
		if (kind === "value-of") return { kind, piece: firstName(pieces) };
		return { kind, square: firstName(variables) };
	}

	if (plan === null) {
		return (
			<fieldset className="part-list">
				<legend>Plan</legend>
				<p className="muted">It proposes no plan.</p>
				<button
					className="link-button"
					type="button"
					onClick={() =>
						onChange({
							...pattern,
							plan: { steps: [newStep("move")], threat: [] },
						})
					}
				>
					Propose a plan
				</button>
			</fieldset>
		);
	}

	const setSteps = (steps: readonly StepTemplate[]) =>
		onChange({ ...pattern, plan: { ...plan, steps } });
	const setThreat = (threat: readonly ThreatTerm[]) =>
		onChange({ ...pattern, plan: { ...plan, threat } });

	return (
		<fieldset className="part-list">
			<legend>Plan</legend>
			<p className="muted">
				The side to move's steps, in order; the other side may reply anything
				between them. A goal runs a knowledge source to fill in its moves.
			</p>
			{plan.steps.map((step, i) => {
				const label = `Step ${i + 1}`;
				const set = (next: StepTemplate) =>
					setSteps(plan.steps.map((x, j) => (j === i ? next : x)));
				const source = engine.knowledgeSources.find(
					(s) => step.kind === "goal" && s.name === step.knowledgeSource,
				);
				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: steps have no identity besides their place
					<div className="part" key={i}>
						<select
							aria-label={`${label} kind`}
							value={step.kind}
							onChange={(e) =>
								set(newStep(e.target.value as StepTemplate["kind"]))
							}
						>
							<option value="move">move</option>
							<option value="goal">goal</option>
						</select>
						{step.kind === "move" ? (
							<>
								<VariablePicker
									label={`${label} piece`}
									value={step.piece}
									from={ours}
									onChange={(piece) => set({ ...step, piece })}
								/>
								to
								<VariablePicker
									label={`${label} square`}
									value={step.square}
									from={variables}
									onChange={(square) => set({ ...step, square })}
								/>
							</>
						) : (
							<>
								<select
									aria-label={`${label} knowledge source`}
									value={step.knowledgeSource}
									onChange={(e) => {
										const picked = engine.knowledgeSources.find(
											(s) => s.name === e.target.value,
										);
										set({
											...step,
											knowledgeSource: e.target.value,
											arguments: (picked?.parameters ?? []).map((p) => ({
												parameter: p.name,
												variable: firstName(
													variables.filter((v) => v.domain === p.domain),
												),
											})),
										});
									}}
								>
									{source === undefined && (
										<option value={step.knowledgeSource}>
											{step.knowledgeSource || "none"}
										</option>
									)}
									{engine.knowledgeSources.map((s) => (
										<option key={s.name} value={s.name}>
											{s.name}
										</option>
									))}
								</select>
								{step.arguments.map((a, k) => (
									<span key={a.parameter}>
										{a.parameter} ={" "}
										<VariablePicker
											label={`${label} ${a.parameter}`}
											value={a.variable}
											from={variables}
											onChange={(variable) =>
												set({
													...step,
													arguments: step.arguments.map((x, j) =>
														j === k ? { ...x, variable } : x,
													),
												})
											}
										/>
									</span>
								))}
							</>
						)}
						<button
							className="link-button"
							type="button"
							aria-label={`Remove step ${i + 1}`}
							disabled={plan.steps.length === 1}
							onClick={() => setSteps(plan.steps.filter((_, j) => j !== i))}
						>
							Remove
						</button>
					</div>
				);
			})}
			<button
				className="link-button"
				type="button"
				disabled={plan.steps.length >= MAX_PLAN_STEPS}
				onClick={() => setSteps([...plan.steps, newStep("move")])}
			>
				Add step
			</button>
			<p className="muted">Threat: the sum of</p>
			{plan.threat.map((term, i) => {
				const label = `Threat term ${i + 1}`;
				const set = (next: ThreatTerm) =>
					setThreat(plan.threat.map((x, j) => (j === i ? next : x)));
				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: terms have no identity besides their place
					<div className="part" key={i}>
						<select
							aria-label={`${label} kind`}
							value={term.kind}
							onChange={(e) =>
								set(newTerm(e.target.value as ThreatTerm["kind"]))
							}
						>
							<option value="constant">centipawns</option>
							<option value="value-of">the value of</option>
							<option value="exchange-on">what capturing on it wins</option>
						</select>
						{term.kind === "constant" ? (
							<input
								type="number"
								aria-label={`${label} centipawns`}
								value={term.centipawns}
								onChange={(e) =>
									set({
										...term,
										centipawns: Math.round(Number(e.target.value)),
									})
								}
							/>
						) : term.kind === "value-of" ? (
							<VariablePicker
								label={`${label} piece`}
								value={term.piece}
								from={pieces}
								onChange={(piece) => set({ ...term, piece })}
							/>
						) : (
							<VariablePicker
								label={`${label} square`}
								value={term.square}
								from={variables}
								onChange={(square) => set({ ...term, square })}
							/>
						)}
						<button
							className="link-button"
							type="button"
							aria-label={`Remove threat term ${i + 1}`}
							onClick={() => setThreat(plan.threat.filter((_, j) => j !== i))}
						>
							Remove
						</button>
					</div>
				);
			})}
			<button
				className="link-button"
				type="button"
				disabled={plan.threat.length >= MAX_THREAT_TERMS}
				onClick={() => setThreat([...plan.threat, newTerm("constant")])}
			>
				Add threat term
			</button>
			<button
				className="link-button"
				type="button"
				onClick={() => onChange({ ...pattern, plan: null })}
			>
				Propose no plan
			</button>
		</fieldset>
	);
}

function VariablePicker({
	label,
	value,
	from,
	onChange,
}: {
	readonly label: string;
	readonly value: string;
	readonly from: readonly PatternVariable[];
	readonly onChange: (name: string) => void;
}) {
	const known = from.some((v) => v.name === value);
	return (
		<select
			aria-label={label}
			value={value}
			onChange={(e) => onChange(e.target.value)}
		>
			{!known && <option value={value}>{value || "pick a variable"}</option>}
			{from.map((v) => (
				<option key={v.name} value={v.name}>
					{v.name}
				</option>
			))}
		</select>
	);
}

/** The first of A, B, C, ... no variable has yet. */
function freeVariable(variables: readonly PatternVariable[]): string {
	const taken = new Set(variables.map((v) => v.name));
	for (const letter of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
		if (!taken.has(letter)) return letter;
	}
	return `V${variables.length + 1}`;
}
