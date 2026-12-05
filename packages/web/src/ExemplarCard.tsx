import { useState } from "react";
import { BoardSquares } from "./Board.tsx";
import { checkText } from "./checkText.ts";
import type { FetchFn } from "./http.ts";
import { InlineEdit } from "./InlineEdit.tsx";
import { Link } from "./navigation.tsx";
import { exemplarHref, workspaceHref } from "./routes.ts";
import { type Exemplar, editExemplar, removeExemplar } from "./suitesClient.ts";

// More would make cards in one row very different heights; the exemplar's page lists them all.
const CHECKS_SHOWN = 3;

export type ExemplarCardProps = {
	readonly suite: string;
	readonly exemplar: Exemplar;
	readonly fetchFn: FetchFn;
	readonly confirm: (message: string) => boolean;
	readonly onEdited: (exemplar: Exemplar) => void;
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
	suite,
	exemplar,
	fetchFn,
	confirm,
	onEdited,
	onRemoved,
}: ExemplarCardProps) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function remove(): Promise<void> {
		if (!confirmRemoval(exemplar, confirm)) return;
		setBusy(true);
		const removed = await removeExemplar(suite, exemplar.number, fetchFn);
		setBusy(false);
		if (removed.ok) onRemoved();
		else setError(removed.message);
	}

	const shown = exemplar.checks.slice(0, CHECKS_SHOWN);
	const more = exemplar.checks.length - shown.length;

	return (
		<li
			className="exemplar-card panel"
			aria-label={`Exemplar ${exemplar.number}`}
		>
			<span className="exemplar-number">#{exemplar.number}</span>
			<Link
				className="thumbnail"
				href={exemplarHref(suite, exemplar.number)}
				aria-label={`Open exemplar ${exemplar.number}`}
			>
				<BoardSquares fen={exemplar.fen} />
			</Link>
			<code className="exemplar-fen">{exemplar.fen}</code>
			<DescriptionEdit
				suite={suite}
				exemplar={exemplar}
				fetchFn={fetchFn}
				onEdited={onEdited}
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
				{more > 0 && (
					<Link className="muted" href={exemplarHref(suite, exemplar.number)}>
						+{more} more
					</Link>
				)}
			</div>
			<div className="card-actions">
				<Link href={workspaceHref(exemplar.fen)}>Open in workspace</Link>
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

/** An exemplar's description, edited in place, on its card or its page. */
export function DescriptionEdit({
	suite,
	exemplar,
	fetchFn,
	onEdited,
}: {
	readonly suite: string;
	readonly exemplar: Exemplar;
	readonly fetchFn: FetchFn;
	readonly onEdited: (exemplar: Exemplar) => void;
}) {
	return (
		<InlineEdit
			label="Description"
			value={exemplar.description}
			emptyText="Add a description"
			maxLength={500}
			className="description"
			onSave={async (description) => {
				const edited = await editExemplar(
					suite,
					exemplar.number,
					{ description },
					fetchFn,
				);
				if (!edited.ok) return edited.message;
				onEdited(edited.value);
				return null;
			}}
		/>
	);
}
