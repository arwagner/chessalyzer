import { type FocusEvent, type KeyboardEvent, useRef, useState } from "react";
import { BoardSquares } from "./Board.tsx";
import type { FetchFn } from "./http.ts";
import { Link } from "./navigation.tsx";
import { workspaceHref } from "./routes.ts";
import {
	describeExemplar,
	type Exemplar,
	removeExemplar,
} from "./suitesClient.ts";

export type ExemplarCardProps = {
	/** The card's accessible name. */
	readonly label: string;
	readonly suite: string;
	readonly exemplar: Exemplar;
	readonly fetchFn: FetchFn;
	readonly onDescribed: (exemplar: Exemplar) => void;
	readonly onRemoved: () => void;
};

export function ExemplarCard({
	label,
	suite,
	exemplar,
	fetchFn,
	onDescribed,
	onRemoved,
}: ExemplarCardProps) {
	// null while not editing the description.
	const [draft, setDraft] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	// Enter and Escape both close the field by blurring it, so leaving it is the one place an edit ends; this
	// tells that blur whether to save.
	const abandoning = useRef(false);

	async function save(text: string): Promise<void> {
		setDraft(null);
		const trimmed = text.trim();
		const description = trimmed === "" ? null : trimmed;
		if (description === exemplar.description) return;
		setBusy(true);
		const described = await describeExemplar(
			suite,
			exemplar.fen,
			description,
			fetchFn,
		);
		setBusy(false);
		if (described.ok) onDescribed(described.value);
		else setError(described.message);
	}

	function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
		if (event.key === "Enter") {
			event.preventDefault();
			event.currentTarget.blur();
		} else if (event.key === "Escape") {
			abandoning.current = true;
			event.currentTarget.blur();
		}
	}

	function onBlur(event: FocusEvent<HTMLInputElement>): void {
		if (abandoning.current) {
			abandoning.current = false;
			setDraft(null);
		} else {
			void save(event.currentTarget.value);
		}
	}

	async function remove(): Promise<void> {
		setBusy(true);
		const removed = await removeExemplar(suite, exemplar.fen, fetchFn);
		setBusy(false);
		if (removed.ok) onRemoved();
		else setError(removed.message);
	}

	return (
		<li className="exemplar-card panel" aria-label={label}>
			<Link
				className="thumbnail"
				href={workspaceHref(exemplar.fen)}
				aria-label="Open in workspace"
			>
				<BoardSquares fen={exemplar.fen} />
			</Link>
			<code className="exemplar-fen">{exemplar.fen}</code>
			{draft === null ? (
				<button
					className={
						exemplar.description === null ? "description empty" : "description"
					}
					type="button"
					disabled={busy}
					onClick={() => {
						setDraft(exemplar.description ?? "");
						setError(null);
					}}
				>
					{exemplar.description ?? "Add a description"}
				</button>
			) : (
				<input
					aria-label="Description"
					// biome-ignore lint/a11y/noAutofocus: the editor just asked to edit this field
					autoFocus
					value={draft}
					maxLength={500}
					onChange={(e) => setDraft(e.target.value)}
					onKeyDown={onKeyDown}
					onBlur={onBlur}
				/>
			)}
			<p className="checks muted">No checks</p>
			<button
				className="link-button"
				type="button"
				disabled={busy}
				onClick={remove}
			>
				Remove
			</button>
			{error !== null && (
				<p className="error" role="alert">
					{error}
				</p>
			)}
		</li>
	);
}
