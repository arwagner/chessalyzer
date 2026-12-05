import { type FocusEvent, type KeyboardEvent, useRef, useState } from "react";

export type InlineEditProps = {
	/** The field's accessible name while editing. */
	readonly label: string;
	/** null shows `emptyText` instead. */
	readonly value: string | null;
	readonly emptyText: string;
	/** Blank is refused rather than saved as nothing: leaving the field blank abandons the edit. */
	readonly required?: boolean;
	readonly maxLength?: number;
	readonly className?: string;
	/** Saves the trimmed text, null when blank; resolves to why it could not, or null once saved. */
	readonly onSave: (value: string | null) => Promise<string | null>;
};

/** Text edited in place: click it, then Enter or leaving the field saves, and Escape abandons. */
export function InlineEdit({
	label,
	value,
	emptyText,
	required = false,
	maxLength,
	className = "",
	onSave,
}: InlineEditProps) {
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
		if (wanted === value || (required && wanted === null)) return;
		setBusy(true);
		const refused = await onSave(wanted);
		setBusy(false);
		setError(refused);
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
					className={`inline-edit ${value === null ? "empty" : ""} ${className}`}
					type="button"
					disabled={busy}
					onClick={() => {
						setDraft(value ?? "");
						setError(null);
					}}
				>
					{value ?? emptyText}
				</button>
			) : (
				<input
					aria-label={label}
					className={className}
					// biome-ignore lint/a11y/noAutofocus: the editor just asked to edit this field
					autoFocus
					value={draft}
					maxLength={maxLength}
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
