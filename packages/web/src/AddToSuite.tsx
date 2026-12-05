import { type FormEvent, useEffect, useState } from "react";
import type { FetchFn } from "./http.ts";
import {
	addExemplar,
	createSuite,
	listSuites,
	type SuiteSummary,
} from "./suitesClient.ts";

/** The picker's value for "New suite…": no suite's value can be this, since theirs all start "suite:". */
const NEW = "new";
const PREFIX = "suite:";
const optionValue = (name: string) => `${PREFIX}${name}`;

export type AddToSuiteProps = {
	/** The set-up position, as typed: the server validates it and says why if it is not a FEN. */
	readonly fen: string;
	readonly fetchFn: FetchFn;
};

export function AddToSuite({ fen, fetchFn }: AddToSuiteProps) {
	// null until the first listing comes back, so the picker does not offer a choice it may have to take away.
	const [suites, setSuites] = useState<readonly SuiteSummary[] | null>(null);
	const [choice, setChoice] = useState(NEW);
	const [newName, setNewName] = useState("");
	const [description, setDescription] = useState("");
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState<string | null>(null);

	useEffect(() => {
		let current = true;
		listSuites(fetchFn).then((outcome) => {
			if (!current) return;
			const listed = outcome.ok ? outcome.value : [];
			setSuites(listed);
			setChoice(listed[0] === undefined ? NEW : optionValue(listed[0].name));
			if (!outcome.ok) setMessage(`Could not load suites: ${outcome.message}`);
		});
		return () => {
			current = false;
		};
	}, [fetchFn]);

	const creating = choice === NEW;
	const ready =
		suites !== null && !busy && (!creating || newName.trim() !== "");

	async function add(event: FormEvent): Promise<void> {
		event.preventDefault();
		setBusy(true);
		const outcome = await addTo(creating ? null : choice.slice(PREFIX.length));
		setBusy(false);
		if (!outcome.ok) {
			setMessage(outcome.message);
			return;
		}
		const added = outcome.value;
		setSuites((listed) =>
			[...(listed ?? []).filter((s) => s.name !== added.name), added].sort(
				(a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
			),
		);
		setChoice(optionValue(added.name));
		setNewName("");
		setDescription("");
		const count = added.exemplarCount;
		setMessage(
			`Added to ${added.name} (${count} ${count === 1 ? "exemplar" : "exemplars"}).`,
		);
	}

	/** `null` creates the suite named in the form first. */
	async function addTo(suite: string | null) {
		const trimmed = description.trim();
		const exemplar = trimmed === "" ? { fen } : { fen, description: trimmed };
		if (suite !== null) return addExemplar(suite, exemplar, fetchFn);
		const created = await createSuite(newName.trim(), fetchFn);
		if (!created.ok) return created;
		return addExemplar(created.value.name, exemplar, fetchFn);
	}

	return (
		<form className="add-to-suite" onSubmit={add}>
			<div className="field-pair">
				<div className="field">
					<label htmlFor="suite">Suite</label>
					<select
						id="suite"
						value={suites === null ? "" : choice}
						disabled={suites === null}
						onChange={(e) => setChoice(e.target.value)}
					>
						{suites === null ? (
							<option value="">Loading suites…</option>
						) : (
							<>
								{suites.map((s) => (
									<option key={s.name} value={optionValue(s.name)}>
										{`${s.name} (${s.exemplarCount})`}
									</option>
								))}
								<option value={NEW}>New suite…</option>
							</>
						)}
					</select>
				</div>
				{suites !== null && creating && (
					<div className="field">
						<label htmlFor="suite-name">Suite name</label>
						<input
							id="suite-name"
							value={newName}
							onChange={(e) => setNewName(e.target.value)}
							maxLength={80}
						/>
					</div>
				)}
			</div>
			<div className="field">
				<label htmlFor="exemplar-description">Description (optional)</label>
				<input
					id="exemplar-description"
					value={description}
					onChange={(e) => setDescription(e.target.value)}
					maxLength={500}
					placeholder="Why this position is in the suite"
				/>
			</div>
			<button className="secondary" type="submit" disabled={!ready}>
				{busy ? "Adding…" : "Add to suite"}
			</button>
			{message !== null && (
				<p className="suite-message" role="status">
					{message}
				</p>
			)}
		</form>
	);
}
