import { DatabaseSync } from "node:sqlite";
import { type Engine, MINIMAX } from "@chessalyzer/core";

export const MAX_ENGINES = 100;

export type EngineSummary = {
	readonly name: string;
	readonly componentCount: number;
};

export type NamedEngine = {
	readonly name: string;
	readonly components: Engine;
};

export type EngineChange = {
	readonly name?: string;
	readonly components?: Engine;
};

type Refused<R extends string> = { readonly ok: false; readonly reason: R };
export type EngineResult<R extends string> = { readonly ok: true } | Refused<R>;

export type EngineStore = {
	/** By name. */
	readonly list: () => EngineSummary[];
	/** A new engine has no components. */
	readonly create: (name: string) => EngineResult<"exists" | "full">;
	readonly get: (name: string) => NamedEngine | undefined;
	/** `components` must already be read, as core's `parseEngine` does. */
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
			-- The components as JSON, already read by parseEngine.
			components TEXT NOT NULL
		);
	`);
	const insert = db.prepare(
		"INSERT INTO engines (name, components) VALUES (?, ?)",
	);
	// Only once, when the table is made, so an editor who deletes or changes it is not given it back.
	if (isNew) insert.run("minimax", JSON.stringify(MINIMAX));

	const all = db.prepare("SELECT name, components FROM engines ORDER BY name");
	const count = db.prepare("SELECT COUNT(*) AS n FROM engines");
	const find = db.prepare(
		"SELECT name, components FROM engines WHERE name = ?",
	);
	const rename = db.prepare("UPDATE engines SET name = ? WHERE name = ?");
	const update = db.prepare("UPDATE engines SET components = ? WHERE name = ?");
	const remove = db.prepare("DELETE FROM engines WHERE name = ?");

	const components = (row: Record<string, unknown>): Engine =>
		JSON.parse(String(row.components)) as Engine;

	return {
		list() {
			return all.all().map((row) => ({
				name: String(row.name),
				componentCount: components(row).length,
			}));
		},
		create(name) {
			if (find.get(name) !== undefined) return refuse("exists");
			if (Number(count.get()?.n) >= MAX_ENGINES) return refuse("full");
			insert.run(name, "[]");
			return { ok: true };
		},
		get(name) {
			const row = find.get(name);
			return row === undefined
				? undefined
				: { name: String(row.name), components: components(row) };
		},
		edit(name, change) {
			if (find.get(name) === undefined) return refuse("no-engine");
			const to = change.name ?? name;
			if (to !== name && find.get(to) !== undefined) return refuse("exists");
			if (change.components !== undefined) {
				update.run(JSON.stringify(change.components), name);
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
