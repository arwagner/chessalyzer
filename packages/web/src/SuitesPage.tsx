import { type FormEvent, useEffect, useState } from "react";
import type { FetchFn } from "./http.ts";
import { Link, useNavigation } from "./navigation.tsx";
import { suiteHref } from "./routes.ts";
import {
	createSuite,
	deleteSuite,
	listSuites,
	type SuiteSummary,
} from "./suitesClient.ts";

/** Deleting a suite takes its exemplars and their checks, so it always asks, saying how much goes. */
export function confirmDeletion(
	name: string,
	exemplarCount: number,
	confirm: (message: string) => boolean,
): boolean {
	const exemplars = `${exemplarCount} ${exemplarCount === 1 ? "exemplar" : "exemplars"}`;
	return confirm(`Delete ${name} and its ${exemplars}?`);
}

export type SuitesPageProps = {
	readonly fetchFn: FetchFn;
	readonly confirm: (message: string) => boolean;
};

export function SuitesPage({ fetchFn, confirm }: SuitesPageProps) {
	const navigation = useNavigation();
	// null until the first listing comes back.
	const [suites, setSuites] = useState<readonly SuiteSummary[] | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [newName, setNewName] = useState("");
	const [creating, setCreating] = useState(false);
	const [createError, setCreateError] = useState<string | null>(null);
	// The suite being deleted, so its button can wait.
	const [deleting, setDeleting] = useState<string | null>(null);
	const [deleteError, setDeleteError] = useState<string | null>(null);

	useEffect(() => {
		let current = true;
		listSuites(fetchFn).then((outcome) => {
			if (!current) return;
			if (outcome.ok) setSuites(outcome.value);
			else setLoadError(`Could not load suites: ${outcome.message}`);
		});
		return () => {
			current = false;
		};
	}, [fetchFn]);

	async function remove(suite: SuiteSummary): Promise<void> {
		if (!confirmDeletion(suite.name, suite.exemplarCount, confirm)) return;
		setDeleting(suite.name);
		const deleted = await deleteSuite(suite.name, fetchFn);
		setDeleting(null);
		if (!deleted.ok) {
			setDeleteError(deleted.message);
			return;
		}
		setDeleteError(null);
		setSuites((listed) => listed?.filter((s) => s.name !== suite.name) ?? null);
	}

	async function create(event: FormEvent): Promise<void> {
		event.preventDefault();
		setCreating(true);
		const created = await createSuite(newName.trim(), fetchFn);
		setCreating(false);
		if (created.ok) navigation.push(suiteHref(created.value.name));
		else setCreateError(created.message);
	}

	return (
		<main className="page">
			<h1>Suites</h1>
			<div className="suites-layout">
				<section className="panel" aria-labelledby="suites-heading">
					<div className="panel-heading">
						<h2 id="suites-heading">All suites</h2>
					</div>
					{loadError !== null ? (
						<p className="error panel-body" role="alert">
							{loadError}
						</p>
					) : suites === null ? (
						<p className="panel-body muted">Loading suites…</p>
					) : suites.length === 0 ? (
						<p className="panel-body muted">
							No suites yet. Create one here, or add a position to a new suite
							from the workspace.
						</p>
					) : (
						<ul className="suite-list" aria-label="Suites">
							{suites.map((suite) => (
								<li key={suite.name}>
									<span className="suite-summary">
										<Link href={suiteHref(suite.name)}>{suite.name}</Link>
										<span className="muted">
											{suite.exemplarCount}{" "}
											{suite.exemplarCount === 1 ? "exemplar" : "exemplars"}
										</span>
									</span>
									<button
										className="link-button"
										type="button"
										disabled={deleting !== null}
										aria-label={`Delete ${suite.name}`}
										onClick={() => remove(suite)}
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
				<section className="panel" aria-labelledby="new-suite-heading">
					<div className="panel-heading">
						<h2 id="new-suite-heading">New suite</h2>
					</div>
					<form onSubmit={create}>
						<div className="field">
							<label htmlFor="new-suite">Suite name</label>
							<input
								id="new-suite"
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
							{creating ? "Creating…" : "Create suite"}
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
