import { useState } from "react";
import { BoardSquares } from "./Board.tsx";
import { checkText } from "./checkText.ts";
import { DescriptionEditor } from "./DescriptionEditor.tsx";
import type { FetchFn } from "./http.ts";
import { Link } from "./navigation.tsx";
import { exemplarHref, workspaceHref } from "./routes.ts";
import { type Exemplar, removeExemplar } from "./suitesClient.ts";

// More would make cards in one row very different heights; the exemplar's page lists them all.
const CHECKS_SHOWN = 3;

export type ExemplarCardProps = {
	/** The card's accessible name. */
	readonly label: string;
	readonly suite: string;
	readonly exemplar: Exemplar;
	readonly fetchFn: FetchFn;
	readonly confirm: (message: string) => boolean;
	readonly onDescribed: (description: string | null) => void;
	readonly onRemoved: () => void;
};

/**
 * Whether to go ahead with removing an exemplar. One without checks is cheap to add again, so only one
 * with checks asks.
 */
export function confirmRemoval(
	exemplar: Exemplar,
	confirm: (message: string) => boolean,
): boolean {
	const count = exemplar.checks.length;
	return (
		count === 0 ||
		confirm(
			`Remove this exemplar and its ${count} ${count === 1 ? "check" : "checks"}?`,
		)
	);
}

export function ExemplarCard({
	label,
	suite,
	exemplar,
	fetchFn,
	confirm,
	onDescribed,
	onRemoved,
}: ExemplarCardProps) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function remove(): Promise<void> {
		if (!confirmRemoval(exemplar, confirm)) return;
		setBusy(true);
		const removed = await removeExemplar(suite, exemplar.fen, fetchFn);
		setBusy(false);
		if (removed.ok) onRemoved();
		else setError(removed.message);
	}

	const shown = exemplar.checks.slice(0, CHECKS_SHOWN);
	const more = exemplar.checks.length - shown.length;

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
			<DescriptionEditor
				suite={suite}
				fen={exemplar.fen}
				description={exemplar.description}
				fetchFn={fetchFn}
				onDescribed={onDescribed}
			/>
			<div className="checks">
				{shown.length === 0 ? (
					<p className="muted">No checks</p>
				) : (
					<ul aria-label="Checks">
						{shown.map((check) => (
							<li key={check.id}>{checkText(check)}</li>
						))}
					</ul>
				)}
				{more > 0 && <p className="muted">+{more} more</p>}
			</div>
			<div className="card-actions">
				<Link href={exemplarHref(suite, exemplar.fen)}>Checks</Link>
				<button
					className="link-button"
					type="button"
					disabled={busy}
					onClick={remove}
				>
					Remove
				</button>
			</div>
			{error !== null && (
				<p className="error" role="alert">
					{error}
				</p>
			)}
		</li>
	);
}
