import { type FocusEvent, type KeyboardEvent, useRef, useState } from "react";
import type { FetchFn } from "./http.ts";
import { describeExemplar } from "./suitesClient.ts";

export type DescriptionEditorProps = {
	readonly suite: string;
	readonly fen: string;
	readonly description: string | null;
	readonly fetchFn: FetchFn;
	readonly onDescribed: (description: string | null) => void;
};

/** An exemplar's description, edited in place: click it, then Enter or leaving the field saves, Escape abandons. */
export function DescriptionEditor({
	suite,
	fen,
	description,
	fetchFn,
	onDescribed,
}: DescriptionEditorProps) {
	// null while not editing.
	const [draft, setDraft] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	// Enter and Escape both close the field by blurring it, so leaving it is the one place an edit ends; this
	// tells that blur whether to save.
	const abandoning = useRef(false);

	async function save(text: string): Promise<void> {
		setDraft(null);
		const trimmed = text.trim();
		const wanted = trimmed === "" ? null : trimmed;
		if (wanted === description) return;
		setBusy(true);
		const described = await describeExemplar(suite, fen, wanted, fetchFn);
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

	return (
		<>
			{draft === null ? (
				<button
					className={description === null ? "description empty" : "description"}
					type="button"
					disabled={busy}
					onClick={() => {
						setDraft(description ?? "");
						setError(null);
					}}
				>
					{description ?? "Add a description"}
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
			{error !== null && (
				<p className="error" role="alert">
					{error}
				</p>
			)}
		</>
	);
}
