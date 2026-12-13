import { type FormEvent, useEffect, useState } from "react";
import {
	createEngine,
	deleteEngine,
	type EngineSummary,
	listEngines,
} from "./enginesClient.ts";
import type { FetchFn } from "./http.ts";
import { Link, useNavigation } from "./navigation.tsx";
import { engineHref } from "./routes.ts";

/** Deleting an engine cannot be undone, so it always asks, saying how many rules go with it. */
export function confirmEngineDeletion(
	name: string,
	componentCount: number,
	confirm: (message: string) => boolean,
): boolean {
	return confirm(
		componentCount === 0
			? `Delete ${name}?`
			: `Delete ${name} and its ${componentsText(componentCount)}?`,
	);
}

export function componentsText(count: number): string {
	return `${count} ${count === 1 ? "component" : "components"}`;
}

export type EnginesPageProps = {
	readonly fetchFn: FetchFn;
	readonly confirm: (message: string) => boolean;
};

export function EnginesPage({ fetchFn, confirm }: EnginesPageProps) {
	const navigation = useNavigation();
	// null until the first listing comes back.
	const [engines, setEngines] = useState<readonly EngineSummary[] | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [newName, setNewName] = useState("");
	const [creating, setCreating] = useState(false);
	const [createError, setCreateError] = useState<string | null>(null);
	const [deleting, setDeleting] = useState(false);
	const [deleteError, setDeleteError] = useState<string | null>(null);

	useEffect(() => {
		let current = true;
		listEngines(fetchFn).then((outcome) => {
			if (!current) return;
			if (outcome.ok) setEngines(outcome.value);
			else setLoadError(`Could not load engines: ${outcome.message}`);
		});
		return () => {
			current = false;
		};
	}, [fetchFn]);

	async function remove(engine: EngineSummary): Promise<void> {
		if (!confirmEngineDeletion(engine.name, engine.componentCount, confirm)) {
			return;
		}
		setDeleting(true);
		const deleted = await deleteEngine(engine.name, fetchFn);
		setDeleting(false);
		if (!deleted.ok) {
			setDeleteError(deleted.message);
			return;
		}
		setDeleteError(null);
		setEngines(
			(listed) => listed?.filter((e) => e.name !== engine.name) ?? null,
		);
	}

	async function create(event: FormEvent): Promise<void> {
		event.preventDefault();
		setCreating(true);
		const created = await createEngine(newName.trim(), fetchFn);
		setCreating(false);
		if (created.ok) navigation.push(engineHref(created.value.name));
		else setCreateError(created.message);
	}

	return (
		<main className="page">
			<h1>Engines</h1>
			<div className="suites-layout">
				<section className="panel" aria-labelledby="engines-heading">
					<div className="panel-heading">
						<h2 id="engines-heading">All engines</h2>
					</div>
					{loadError !== null ? (
						<p className="error panel-body" role="alert">
							{loadError}
						</p>
					) : engines === null ? (
						<p className="panel-body muted">Loading engines…</p>
					) : engines.length === 0 ? (
						<p className="panel-body muted">No engines yet. Create one here.</p>
					) : (
						<ul className="suite-list" aria-label="Engines">
							{engines.map((engine) => (
								<li key={engine.name}>
									<span className="suite-summary">
										<Link href={engineHref(engine.name)}>{engine.name}</Link>
										<span className="muted">
											{componentsText(engine.componentCount)}
										</span>
									</span>
									<button
										className="link-button"
										type="button"
										disabled={deleting}
										aria-label={`Delete ${engine.name}`}
										onClick={() => remove(engine)}
									>
										Delete
									</button>
								</li>
							))}
						</ul>
					)}
					{deleteError !== null && (
						<p className="error panel-body" role="alert">
							{deleteError}
						</p>
					)}
				</section>
				<section className="panel" aria-labelledby="new-engine-heading">
					<div className="panel-heading">
						<h2 id="new-engine-heading">New engine</h2>
					</div>
					<form onSubmit={create}>
						<div className="field">
							<label htmlFor="new-engine">Engine name</label>
							<input
								id="new-engine"
								value={newName}
								onChange={(e) => {
									setNewName(e.target.value);
									setCreateError(null);
								}}
								maxLength={80}
							/>
						</div>
						<button
							className="secondary"
							type="submit"
							disabled={creating || newName.trim() === ""}
						>
							{creating ? "Creating…" : "Create engine"}
						</button>
						{createError !== null && (
							<p className="error" role="alert">
								{createError}
							</p>
						)}
					</form>
				</section>
			</div>
		</main>
	);
}
