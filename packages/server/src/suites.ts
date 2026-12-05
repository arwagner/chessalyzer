import { DatabaseSync } from "node:sqlite";
import type { Position } from "@chessalyzer/core";

// Anyone who can reach the site can write suites for now, so these bound how much junk one visitor can leave.
export const MAX_SUITES = 100;
export const MAX_EXEMPLARS_PER_SUITE = 1000;

export type SuiteSummary = {
	readonly name: string;
	readonly exemplarCount: number;
};

export type CreateResult =
	| { readonly ok: true }
	| { readonly ok: false; readonly reason: "exists" | "full" };

export type Exemplar = {
	readonly position: Position;
	/** null when the editor has not given one. */
	readonly description: string | null;
};

export type Suite = {
	readonly name: string;
	/** In the order they were added. */
	readonly exemplars: readonly Exemplar[];
};

export type ChangeResult<R extends string> =
	| { readonly ok: true }
	| { readonly ok: false; readonly reason: R };

export type AddResult =
	| { readonly ok: true; readonly suite: SuiteSummary }
	| {
			readonly ok: false;
			readonly reason: "no-suite" | "duplicate" | "full";
	  };

/** Where suites are kept. The server is handed one, so tests can give it a throwaway in-memory database. */
export type SuiteStore = {
	/** By name. */
	readonly list: () => SuiteSummary[];
	readonly create: (name: string) => CreateResult;
	readonly get: (name: string) => Suite | undefined;
	readonly rename: (
		from: string,
		to: string,
	) => ChangeResult<"no-suite" | "exists">;
	/** Takes the suite's exemplars with it. */
	readonly remove: (name: string) => ChangeResult<"no-suite">;
	/** An exemplar starts as its position and an optional description; checks come later. */
	readonly addExemplar: (
		suite: string,
		position: Position,
		description?: string | null,
	) => AddResult;
	/** `null` clears the description. */
	readonly describeExemplar: (
		suite: string,
		position: Position,
		description: string | null,
	) => ChangeResult<"no-suite" | "no-exemplar">;
	readonly removeExemplar: (
		suite: string,
		position: Position,
	) => ChangeResult<"no-suite" | "no-exemplar">;
	readonly close: () => void;
};

const SCHEMA = `
	CREATE TABLE IF NOT EXISTS suites (
		id INTEGER PRIMARY KEY,
		name TEXT NOT NULL UNIQUE
	);
	CREATE TABLE IF NOT EXISTS exemplars (
		id INTEGER PRIMARY KEY,
		suite_id INTEGER NOT NULL REFERENCES suites (id),
		fen TEXT NOT NULL,
		description TEXT,
		UNIQUE (suite_id, fen)
	);
`;

/** `path` is a file, created if missing, or `:memory:`. */
export function openSuiteStore(path: string): SuiteStore {
	const db = new DatabaseSync(path);
	db.exec("PRAGMA foreign_keys = ON;");
	db.exec(SCHEMA);
	// Files made before exemplars had descriptions keep their old table, which CREATE IF NOT EXISTS leaves be.
	const columns = db.prepare("PRAGMA table_info(exemplars)").all();
	if (!columns.some((column) => column.name === "description")) {
		db.exec("ALTER TABLE exemplars ADD COLUMN description TEXT");
	}

	const listSuites = db.prepare(`
		SELECT s.name AS name, COUNT(e.id) AS exemplarCount
		FROM suites s LEFT JOIN exemplars e ON e.suite_id = s.id
		GROUP BY s.id ORDER BY s.name
	`);
	const countSuites = db.prepare("SELECT COUNT(*) AS n FROM suites");
	const findSuite = db.prepare("SELECT id FROM suites WHERE name = ?");
	const insertSuite = db.prepare("INSERT INTO suites (name) VALUES (?)");
	const countExemplars = db.prepare(
		"SELECT COUNT(*) AS n FROM exemplars WHERE suite_id = ?",
	);
	const findExemplar = db.prepare(
		"SELECT 1 FROM exemplars WHERE suite_id = ? AND fen = ?",
	);
	const insertExemplar = db.prepare(
		"INSERT INTO exemplars (suite_id, fen, description) VALUES (?, ?, ?)",
	);
	const listExemplars = db.prepare(
		"SELECT fen, description FROM exemplars WHERE suite_id = ? ORDER BY id",
	);
	const renameSuite = db.prepare("UPDATE suites SET name = ? WHERE id = ?");
	const deleteExemplars = db.prepare(
		"DELETE FROM exemplars WHERE suite_id = ?",
	);
	const deleteSuite = db.prepare("DELETE FROM suites WHERE id = ?");
	const updateDescription = db.prepare(
		"UPDATE exemplars SET description = ? WHERE suite_id = ? AND fen = ?",
	);
	const deleteExemplar = db.prepare(
		"DELETE FROM exemplars WHERE suite_id = ? AND fen = ?",
	);
	const suiteId = (name: string) => findSuite.get(name)?.id;

	// One server process is the only writer, and node:sqlite is synchronous, so a check followed by its write
	// cannot interleave with another request's.
	return {
		list: () =>
			listSuites.all().map((row) => ({
				name: String(row.name),
				exemplarCount: Number(row.exemplarCount),
			})),
		create(name) {
			if (findSuite.get(name) !== undefined) return refuse("exists");
			if (Number(countSuites.get()?.n) >= MAX_SUITES) return refuse("full");
			insertSuite.run(name);
			return { ok: true };
		},
		get(name) {
			const id = suiteId(name);
			if (id === undefined) return undefined;
			return {
				name,
				exemplars: listExemplars.all(id).map((row) => ({
					position: String(row.fen) as Position,
					description:
						row.description === null ? null : String(row.description),
				})),
			};
		},
		rename(from, to) {
			const id = suiteId(from);
			if (id === undefined) return refuse("no-suite");
			if (from === to) return { ok: true };
			if (suiteId(to) !== undefined) return refuse("exists");
			renameSuite.run(to, id);
			return { ok: true };
		},
		remove(name) {
			const id = suiteId(name);
			if (id === undefined) return refuse("no-suite");
			db.exec("BEGIN");
			try {
				deleteExemplars.run(id);
				deleteSuite.run(id);
				db.exec("COMMIT");
			} catch (error) {
				db.exec("ROLLBACK");
				throw error;
			}
			return { ok: true };
		},
		describeExemplar(suite, position, description) {
			const id = suiteId(suite);
			if (id === undefined) return refuse("no-suite");
			const { changes } = updateDescription.run(description, id, position);
			return changes === 0 ? refuse("no-exemplar") : { ok: true };
		},
		removeExemplar(suite, position) {
			const id = suiteId(suite);
			if (id === undefined) return refuse("no-suite");
			const { changes } = deleteExemplar.run(id, position);
			return changes === 0 ? refuse("no-exemplar") : { ok: true };
		},
		addExemplar(suite, position, description = null) {
			const id = suiteId(suite);
			if (id === undefined) return refuse("no-suite");
			if (findExemplar.get(id, position) !== undefined)
				return refuse("duplicate");
			const count = Number(countExemplars.get(id)?.n);
			if (count >= MAX_EXEMPLARS_PER_SUITE) return refuse("full");
			insertExemplar.run(id, position, description);
			return { ok: true, suite: { name: suite, exemplarCount: count + 1 } };
		},
		close: () => db.close(),
	};
}

function refuse<R extends string>(reason: R): { ok: false; reason: R } {
	return { ok: false, reason };
}
