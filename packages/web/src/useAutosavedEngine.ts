import { type Engine, parseEngine } from "@chessalyzer/core";
import { useRef, useState } from "react";
import { editEngine, type NamedEngine } from "./enginesClient.ts";
import type { FetchFn } from "./http.ts";

export type AutosavedEngine = {
	/** As the editor has it, saved or not. */
	readonly engine: Engine;
	readonly edit: (engine: Engine) => void;
	/** Renames through the same queue, so it cannot cross a save of the engine on the way. */
	readonly rename: (
		to: string,
	) => Promise<
		{ ok: true; value: NamedEngine } | { ok: false; message: string }
	>;
	/** "Saved", or why not. Empty before the first edit. */
	readonly status: string;
	/** Settles once every edit so far has been sent. */
	readonly flush: () => Promise<void>;
};

/**
 * The engine, saved after every edit that leaves it readable. An edit part way to something, such as a
 * pattern variable not yet in a relation, is kept on screen and saved once a later edit makes the engine read
 * again; meanwhile the status says what is wrong. Saves go one at a time and only the latest waiting one is
 * sent, so a quick run of edits cannot end with an older engine saved.
 */
export function useAutosavedEngine(
	initial: NamedEngine,
	fetchFn: FetchFn,
): AutosavedEngine {
	const [engine, setEngine] = useState<Engine>({
		rules: initial.rules,
		patterns: initial.patterns,
		knowledgeSources: initial.knowledgeSources,
	});
	const [status, setStatus] = useState("");
	const name = useRef(initial.name);
	const queued = useRef<Engine | null>(null);
	const sending = useRef<Promise<void> | null>(null);

	async function drain(): Promise<void> {
		while (queued.current !== null) {
			const next = queued.current;
			queued.current = null;
			const saved = await editEngine(
				name.current,
				{
					rules: next.rules,
					patterns: next.patterns,
					knowledgeSources: next.knowledgeSources,
				},
				fetchFn,
			);
			if (queued.current !== null) continue;
			setStatus(saved.ok ? "Saved" : `Not saved: ${saved.message}`);
		}
	}

	function send(): Promise<void> {
		if (sending.current === null) {
			sending.current = drain().finally(() => {
				sending.current = null;
			});
		}
		return sending.current;
	}

	return {
		engine,
		status,
		edit(next) {
			setEngine(next);
			const read = parseEngine(next);
			if (!read.ok) {
				// A save already waiting would be of an older engine than the one on screen.
				queued.current = null;
				setStatus(`Not saved: ${read.error}`);
				return;
			}
			queued.current = read.engine;
			void send();
		},
		flush: async () => {
			await sending.current;
		},
		async rename(to) {
			await sending.current;
			const renamed = await editEngine(name.current, { name: to }, fetchFn);
			if (renamed.ok) name.current = renamed.value.name;
			return renamed;
		},
	};
}
