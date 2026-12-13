import { DatabaseSync } from "node:sqlite";
import { type Engine, parseEngine, STARTER_ENGINES } from "@chessalyzer/core";

export const MAX_ENGINES = 100;

export type EngineSummary = {
	readonly name: string;
	readonly componentCount: number;
};

export type NamedEngine = Engine & { readonly name: string };

export type EngineChange = {
	readonly name?: string;
	/** All of its components, replacing what it had. */
	readonly engine?: Engine;
};

type Refused<R extends string> = { readonly ok: false; readonly reason: R };
export type EngineResult<R extends string> = { readonly ok: true } | Refused<R>;

export type EngineStore = {
	/** By name. */
	readonly list: () => EngineSummary[];
	/** A new engine has no components. */
	readonly create: (name: string) => EngineResult<"exists" | "full">;
	readonly get: (name: string) => NamedEngine | undefined;
	/** `engine` must already be read, as core's `parseEngine` does. */
	readonly edit: (
		name: string,
		change: EngineChange,
	) => EngineResult<"no-engine" | "exists">;
	readonly remove: (name: string) => EngineResult<"no-engine">;
	readonly close: () => void;
};

/** `path` is a file, created if missing, or `:memory:`. */
export function openEngineStore(path: string): EngineStore {
	const db = new DatabaseSync(path);
	const isNew =
		db
			.prepare(
				"SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'engines'",
			)
			.get() === undefined;
	db.exec(`
		CREATE TABLE IF NOT EXISTS engines (
			id INTEGER PRIMARY KEY,
			name TEXT NOT NULL UNIQUE,
			-- The engine's rules, patterns and knowledge sources as JSON, already read by parseEngine. Engines
			-- kept before they had patterns are a bare list of rules, which parseEngine still reads.
			components TEXT NOT NULL
		);
		-- The starter engines already given, so one an editor deletes is not given back.
		CREATE TABLE IF NOT EXISTS starters (name TEXT PRIMARY KEY);
	`);
	const insert = db.prepare(
		"INSERT INTO engines (name, components) VALUES (?, ?)",
	);
	const given = db.prepare("SELECT 1 FROM starters WHERE name = ?");
	const give = db.prepare("INSERT INTO starters (name) VALUES (?)");
	// A database from before starters were recorded was given minimax when it was made.
	if (!isNew && given.get("minimax") === undefined) give.run("minimax");

	const all = db.prepare("SELECT name, components FROM engines ORDER BY name");
	const count = db.prepare("SELECT COUNT(*) AS n FROM engines");
	const find = db.prepare(
		"SELECT name, components FROM engines WHERE name = ?",
	);
	const rename = db.prepare("UPDATE engines SET name = ? WHERE name = ?");
	const update = db.prepare("UPDATE engines SET components = ? WHERE name = ?");
	const remove = db.prepare("DELETE FROM engines WHERE name = ?");

	for (const starter of STARTER_ENGINES) {
		if (given.get(starter.name) !== undefined) continue;
		give.run(starter.name);
		if (find.get(starter.name) === undefined) {
			insert.run(starter.name, JSON.stringify(starter.engine));
		}
	}

	const components = (row: Record<string, unknown>): Engine => {
		const read = parseEngine(JSON.parse(String(row.components)));
		// Only what parseEngine accepted is ever kept, so this is a corrupt database, not an editor's mistake.
		if (!read.ok) throw new Error(`engine ${String(row.name)}: ${read.error}`);
		return read.engine;
	};
	const size = (e: Engine) =>
		e.rules.length + e.patterns.length + e.knowledgeSources.length;

	return {
		list() {
			return all.all().map((row) => ({
				name: String(row.name),
				componentCount: size(components(row)),
			}));
		},
		create(name) {
			if (find.get(name) !== undefined) return refuse("exists");
			if (Number(count.get()?.n) >= MAX_ENGINES) return refuse("full");
			insert.run(
				name,
				JSON.stringify({ rules: [], patterns: [], knowledgeSources: [] }),
			);
			return { ok: true };
		},
		get(name) {
			const row = find.get(name);
			return row === undefined
				? undefined
				: { ...components(row), name: String(row.name) };
		},
		edit(name, change) {
			if (find.get(name) === undefined) return refuse("no-engine");
			const to = change.name ?? name;
			if (to !== name && find.get(to) !== undefined) return refuse("exists");
			if (change.engine !== undefined) {
				const { rules, patterns, knowledgeSources } = change.engine;
				update.run(JSON.stringify({ rules, patterns, knowledgeSources }), name);
			}
			if (to !== name) rename.run(to, name);
			return { ok: true };
		},
		remove(name) {
			return remove.run(name).changes === 0
				? refuse("no-engine")
				: { ok: true };
		},
		close() {
			db.close();
		},
	};
}

function refuse<R extends string>(reason: R): Refused<R> {
	return { ok: false, reason };
}
