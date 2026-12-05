import { type FormEvent, useEffect, useState } from "react";
import { ExemplarCard } from "./ExemplarCard.tsx";
import type { FetchFn } from "./http.ts";
import { Link, useNavigation } from "./navigation.tsx";
import { SUITES_HREF, suiteHref, workspaceHref } from "./routes.ts";
import {
	deleteSuite,
	type Exemplar,
	getSuite,
	renameSuite,
	type Suite,
} from "./suitesClient.ts";

export type SuitePageProps = {
	readonly name: string;
	readonly fetchFn: FetchFn;
	readonly confirm: (message: string) => boolean;
};

type Loaded =
	| { readonly state: "loading" }
	| { readonly state: "failed"; readonly message: string }
	| { readonly state: "loaded"; readonly suite: Suite };

export function SuitePage({ name, fetchFn, confirm }: SuitePageProps) {
	const navigation = useNavigation();
	const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
	// null while not renaming.
	const [newName, setNewName] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let current = true;
		getSuite(name, fetchFn).then((outcome) => {
			if (!current) return;
			setLoaded(
				outcome.ok
					? { state: "loaded", suite: outcome.value }
					: { state: "failed", message: outcome.message },
			);
		});
		return () => {
			current = false;
		};
	}, [name, fetchFn]);

	if (loaded.state !== "loaded") {
		return (
			<main className="page">
				<h1>{name}</h1>
				{loaded.state === "loading" ? (
					<p className="muted">Loading the suite…</p>
				) : (
					<>
						<p className="error" role="alert">
							{loaded.message}
						</p>
						<p>
							<Link href={SUITES_HREF}>All suites</Link>
						</p>
					</>
				)}
			</main>
		);
	}

	const { suite } = loaded;
	const count = suite.exemplars.length;

	function updateExemplars(
		change: (exemplars: readonly Exemplar[]) => readonly Exemplar[],
	): void {
		setLoaded({
			state: "loaded",
			suite: { ...suite, exemplars: change(suite.exemplars) },
		});
	}

	async function rename(event: FormEvent): Promise<void> {
		event.preventDefault();
		if (newName === null) return;
		setBusy(true);
		const renamed = await renameSuite(name, newName.trim(), fetchFn);
		setBusy(false);
		if (renamed.ok) navigation.push(suiteHref(renamed.value.name));
		else setError(renamed.message);
	}

	async function remove(): Promise<void> {
		const exemplars = `${count} ${count === 1 ? "exemplar" : "exemplars"}`;
		if (!confirm(`Delete ${name} and its ${exemplars}?`)) return;
		setBusy(true);
		const deleted = await deleteSuite(name, fetchFn);
		setBusy(false);
		if (deleted.ok) navigation.push(SUITES_HREF);
		else setError(deleted.message);
	}

	return (
		<main className="page">
			<p className="breadcrumb">
				<Link href={SUITES_HREF}>All suites</Link>
			</p>
			{newName === null ? (
				<div className="suite-heading">
					<h1>{name}</h1>
					<div className="suite-actions">
						<button
							className="secondary"
							type="button"
							onClick={() => {
								setNewName(name);
								setError(null);
							}}
						>
							Rename
						</button>
						<button
							className="danger"
							type="button"
							disabled={busy}
							onClick={remove}
						>
							Delete suite
						</button>
					</div>
				</div>
			) : (
				<form className="rename-suite" onSubmit={rename}>
					<div className="field">
						<label htmlFor="suite-name">Suite name</label>
						<input
							id="suite-name"
							value={newName}
							onChange={(e) => {
								setNewName(e.target.value);
								setError(null);
							}}
							maxLength={80}
						/>
					</div>
					<button
						className="secondary"
						type="submit"
						disabled={busy || newName.trim() === ""}
					>
						Save
					</button>
					<button
						className="link-button"
						type="button"
						onClick={() => {
							setNewName(null);
							setError(null);
						}}
					>
						Cancel
					</button>
				</form>
			)}
			{error !== null && (
				<p className="error" role="alert">
					{error}
				</p>
			)}
			{count === 0 ? (
				<p className="muted">
					No exemplars yet. Set up a position in the{" "}
					<Link href={workspaceHref()}>workspace</Link> and add it to this
					suite.
				</p>
			) : (
				<ul className="exemplar-grid" aria-label="Exemplars">
					{suite.exemplars.map((exemplar, i) => (
						<ExemplarCard
							key={exemplar.fen}
							label={`Exemplar ${i + 1}`}
							suite={name}
							exemplar={exemplar}
							fetchFn={fetchFn}
							confirm={confirm}
							onDescribed={(description) =>
								updateExemplars((all) =>
									all.map((e) =>
										e.fen === exemplar.fen ? { ...e, description } : e,
									),
								)
							}
							onRemoved={() =>
								updateExemplars((all) =>
									all.filter((e) => e.fen !== exemplar.fen),
								)
							}
						/>
					))}
				</ul>
			)}
		</main>
	);
}
