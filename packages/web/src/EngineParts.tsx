import {
	DOMAINS,
	type Domain,
	type Engine,
	type KnowledgeSource,
	MAX_KNOWLEDGE_SOURCES,
	MAX_PARAMETERS,
	MAX_PATTERNS,
	NAMED_KNOWLEDGE_SOURCES,
	NAMED_PATTERNS,
	parseEngine,
	parsePosition,
	runKnowledgeSource,
} from "@chessalyzer/core";
import { useState } from "react";
import { START_FEN } from "./App.tsx";
import {
	addNamedKnowledgeSource,
	addNamedPattern,
	newKnowledgeSource,
	newPattern,
	removeKnowledgeSource,
	removePattern,
	renameKnowledgeSource,
	replaceKnowledgeSource,
	uniqueName,
} from "./engineEdit.ts";
import { InlineEdit } from "./InlineEdit.tsx";
import { Link } from "./navigation.tsx";
import { DOMAIN_LABELS, patternText, planText } from "./patternText.ts";
import { patternHref } from "./routes.ts";

type PanelProps = {
	readonly engine: Engine;
	/** Held still while the engine is being stepped through or run. */
	readonly locked: boolean;
	readonly onChange: (engine: Engine) => void;
};

/** The engine's knowledge sources, each a name, its parameters and the patterns it runs, edited in place. */
export function KnowledgeSourcesPanel({
	engine,
	locked,
	onChange,
}: PanelProps) {
	const [error, setError] = useState<string | null>(null);
	const [named, setNamed] = useState(NAMED_KNOWLEDGE_SOURCES[0]?.name ?? "");
	const [preview, setPreview] = useState(START_FEN);
	const full = engine.knowledgeSources.length >= MAX_KNOWLEDGE_SOURCES;

	function rename(from: string, to: string | null): Promise<string | null> {
		if (to === null || to === from) return Promise.resolve(null);
		if (engine.knowledgeSources.some((s) => s.name === to)) {
			return Promise.resolve(`a knowledge source is already named ${to}`);
		}
		onChange(renameKnowledgeSource(engine, from, to));
		return Promise.resolve(null);
	}

	return (
		<section className="panel" aria-labelledby="sources-heading">
			<div className="panel-heading">
				<h2 id="sources-heading">Knowledge sources</h2>
			</div>
			<p className="panel-body muted engine-help">
				A rule runs a knowledge source on the current node, matching every one
				of its patterns there. A knowledge source with parameters is run by
				goals in plans instead, with the pieces and squares the goal gives it.
			</p>
			{engine.knowledgeSources.length === 0 ? (
				<p className="panel-body muted">No knowledge sources yet.</p>
			) : (
				<>
					<div className="panel-body field preview-field">
						<label htmlFor="source-preview">Preview on FEN</label>
						<input
							id="source-preview"
							value={preview}
							spellCheck={false}
							onChange={(e) => setPreview(e.target.value)}
						/>
					</div>
					<ul className="part-cards" aria-label="Knowledge sources">
						{engine.knowledgeSources.map((source) => (
							<li key={source.name} className="part-card">
								<div className="part-card-heading">
									<h3>
										<InlineEdit
											label={`Name of knowledge source ${source.name}`}
											value={source.name}
											emptyText=""
											required
											maxLength={40}
											onSave={(to) => rename(source.name, to)}
										/>
									</h3>
									<button
										className="link-button"
										type="button"
										aria-label={`Delete knowledge source ${source.name}`}
										disabled={locked}
										onClick={() => {
											const removed = removeKnowledgeSource(
												engine,
												source.name,
											);
											if (removed.ok) {
												setError(null);
												onChange(removed.engine);
											} else setError(removed.message);
										}}
									>
										Delete
									</button>
								</div>
								<SourceEditor
									engine={engine}
									source={source}
									locked={locked}
									onChange={(next) =>
										onChange(replaceKnowledgeSource(engine, source.name, next))
									}
								/>
								<SourcePreview engine={engine} source={source} fen={preview} />
							</li>
						))}
					</ul>
				</>
			)}
			{error !== null && (
				<p className="panel-body error" role="alert">
					{error}
				</p>
			)}
			<div className="add-checks">
				<button
					className="secondary"
					type="button"
					disabled={locked || full}
					onClick={() => onChange(newKnowledgeSource(engine))}
				>
					Add knowledge source
				</button>
				<span className="add-named">
					<select
						aria-label="Named knowledge source"
						value={named}
						onChange={(e) => setNamed(e.target.value)}
					>
						{NAMED_KNOWLEDGE_SOURCES.map((s) => (
							<option key={s.name} value={s.name}>
								{s.name}
							</option>
						))}
					</select>
					<button
						className="secondary"
						type="button"
						disabled={locked || full}
						onClick={() => onChange(addNamedKnowledgeSource(engine, named))}
					>
						Add named knowledge source
					</button>
				</span>
			</div>
		</section>
	);
}

function SourceEditor({
	engine,
	source,
	locked,
	onChange,
}: {
	readonly engine: Engine;
	readonly source: KnowledgeSource;
	readonly locked: boolean;
	readonly onChange: (source: KnowledgeSource) => void;
}) {
	const label = `Knowledge source ${source.name}`;
	const setParameter = (i: number, name: string, domain: Domain) =>
		onChange({
			...source,
			parameters: source.parameters.map((p, j) =>
				j === i ? { name, domain } : p,
			),
		});
	return (
		<div className="source-editor">
			<fieldset className="part-list" disabled={locked}>
				<legend>Parameters</legend>
				{source.parameters.length === 0 && (
					<p className="muted">None: rules can run it.</p>
				)}
				{source.parameters.map((p, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: parameters have no identity besides their place
					<div className="part" key={i}>
						<input
							aria-label={`${label} parameter ${i + 1} name`}
							value={p.name}
							size={8}
							onChange={(e) => setParameter(i, e.target.value, p.domain)}
						/>
						<select
							aria-label={`${label} parameter ${i + 1} domain`}
							value={p.domain}
							onChange={(e) =>
								setParameter(i, p.name, e.target.value as Domain)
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
							aria-label={`Remove ${label.toLowerCase()} parameter ${i + 1}`}
							onClick={() =>
								onChange({
									...source,
									parameters: source.parameters.filter((_, j) => j !== i),
								})
							}
						>
							Remove
						</button>
					</div>
				))}
				<button
					className="link-button"
					type="button"
					disabled={source.parameters.length >= MAX_PARAMETERS}
					onClick={() =>
						onChange({
							...source,
							parameters: [
								...source.parameters,
								{
									name: uniqueName(
										source.parameters.map((p) => p.name),
										"P",
									).replace(" ", ""),
									domain: "our-piece",
								},
							],
						})
					}
				>
					Add parameter
				</button>
			</fieldset>
			<fieldset className="part-list" disabled={locked}>
				<legend>Patterns</legend>
				{engine.patterns.length === 0 && (
					<p className="muted">The engine has no patterns yet.</p>
				)}
				{engine.patterns.map((p) => (
					<label key={p.name} className="checkbox">
						<input
							type="checkbox"
							checked={source.patterns.includes(p.name)}
							onChange={(e) =>
								onChange({
									...source,
									patterns: e.target.checked
										? [...source.patterns, p.name]
										: source.patterns.filter((x) => x !== p.name),
								})
							}
						/>{" "}
						{p.name}
					</label>
				))}
			</fieldset>
		</div>
	);
}

/** The plans the knowledge source proposes on the preview position, best first. */
function SourcePreview({
	engine,
	source,
	fen,
}: {
	readonly engine: Engine;
	readonly source: KnowledgeSource;
	readonly fen: string;
}) {
	if (source.parameters.length > 0) {
		return (
			<p className="muted source-preview">
				Has parameters: preview it on a pattern's page, through a goal.
			</p>
		);
	}
	const position = parsePosition(fen);
	const read = parseEngine(engine);
	if (!position.ok || !read.ok) {
		return (
			<p className="muted source-preview">
				{position.ok
					? "Preview waits until the engine reads."
					: "Preview needs a legal FEN."}
			</p>
		);
	}
	const run = runKnowledgeSource(
		position.position,
		read.engine.knowledgeSources.find((s) => s.name === source.name) ?? source,
		read.engine.patterns,
	);
	return (
		<section
			className="source-preview"
			aria-label={`Preview of ${source.name}`}
		>
			<p className="muted">
				{run.matches.length} {run.matches.length === 1 ? "match" : "matches"},{" "}
				{run.plans.length} {run.plans.length === 1 ? "plan" : "plans"}
			</p>
			{run.plans.length > 0 && (
				<ol className="plan-list">
					{run.plans.slice(0, 5).map((plan) => (
						<li key={JSON.stringify(plan.steps)}>{planText(plan)}</li>
					))}
				</ol>
			)}
		</section>
	);
}

/** The engine's patterns, each opening on its own page to be edited against a board. */
export function PatternsPanel({
	engineName,
	engine,
	locked,
	onChange,
}: PanelProps & { readonly engineName: string }) {
	const [error, setError] = useState<string | null>(null);
	const [named, setNamed] = useState(NAMED_PATTERNS[0]?.name ?? "");
	const full = engine.patterns.length >= MAX_PATTERNS;
	return (
		<section className="panel" aria-labelledby="patterns-heading">
			<div className="panel-heading">
				<h2 id="patterns-heading">Patterns</h2>
			</div>
			<p className="panel-body muted engine-help">
				A pattern matches pieces and squares in a node's position, asserts what
				it found, and may propose a plan. It runs only as part of a knowledge
				source.
			</p>
			{engine.patterns.length === 0 ? (
				<p className="panel-body muted">No patterns yet.</p>
			) : (
				<ul className="pattern-list" aria-label="Patterns">
					{engine.patterns.map((pattern) => (
						<li key={pattern.name}>
							<Link href={patternHref(engineName, pattern.name)}>
								{pattern.name}
							</Link>
							<span className="muted pattern-text">{patternText(pattern)}</span>
							<button
								className="link-button"
								type="button"
								aria-label={`Delete pattern ${pattern.name}`}
								disabled={locked}
								onClick={() => {
									const removed = removePattern(engine, pattern.name);
									if (removed.ok) {
										setError(null);
										onChange(removed.engine);
									} else setError(removed.message);
								}}
							>
								Delete
							</button>
						</li>
					))}
				</ul>
			)}
			{error !== null && (
				<p className="panel-body error" role="alert">
					{error}
				</p>
			)}
			<div className="add-checks">
				<button
					className="secondary"
					type="button"
					disabled={locked || full}
					onClick={() => onChange(newPattern(engine))}
				>
					Add pattern
				</button>
				<span className="add-named">
					<select
						aria-label="Named pattern"
						value={named}
						onChange={(e) => setNamed(e.target.value)}
					>
						{NAMED_PATTERNS.map((p) => (
							<option key={p.name} value={p.name}>
								{p.name}
							</option>
						))}
					</select>
					<button
						className="secondary"
						type="button"
						disabled={locked || full}
						onClick={() => onChange(addNamedPattern(engine, named))}
					>
						Add named pattern
					</button>
				</span>
			</div>
		</section>
	);
}
