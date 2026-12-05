import { DatabaseSync } from "node:sqlite";
import { type Check, checkKey, type Position } from "@chessalyzer/core";

// Anyone who can reach the site can write suites for now, so these bound how much junk one visitor can leave.
export const MAX_SUITES = 100;
export const MAX_EXEMPLARS_PER_SUITE = 1000;
export const MAX_CHECKS_PER_EXEMPLAR = 50;

export type SuiteSummary = {
	readonly name: string;
	readonly exemplarCount: number;
};

export type CreateResult =
	| { readonly ok: true }
	| { readonly ok: false; readonly reason: "exists" | "full" };

export type StoredCheck = {
	readonly id: number;
	readonly check: Check;
};

export type Exemplar = {
	readonly position: Position;
	/** null when the editor has not given one. */
	readonly description: string | null;
	/** In the order they were added. */
	readonly checks: readonly StoredCheck[];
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

export type AddCheckResult =
	| { readonly ok: true; readonly id: number }
	| {
			readonly ok: false;
			readonly reason: "no-suite" | "no-exemplar" | "duplicate" | "full";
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
	/** Takes the exemplar's checks with it. */
	readonly removeExemplar: (
		suite: string,
		position: Position,
	) => ChangeResult<"no-suite" | "no-exemplar">;
	/** `check` must already be read against the exemplar's position, as core's `parseCheck` does. */
	readonly addCheck: (
		suite: string,
		position: Position,
		check: Check,
	) => AddCheckResult;
	readonly removeCheck: (
		suite: string,
		position: Position,
		id: number,
	) => ChangeResult<"no-suite" | "no-exemplar" | "no-check">;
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
	CREATE TABLE IF NOT EXISTS checks (
		id INTEGER PRIMARY KEY,
		exemplar_id INTEGER NOT NULL REFERENCES exemplars (id),
		-- The check as checkKey writes it: the same for the same check, so UNIQUE refuses duplicates.
		body TEXT NOT NULL,
		UNIQUE (exemplar_id, body)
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
		"SELECT id, fen, description FROM exemplars WHERE suite_id = ? ORDER BY id",
	);
	const renameSuite = db.prepare("UPDATE suites SET name = ? WHERE id = ?");
	const deleteExemplars = db.prepare(
		"DELETE FROM exemplars WHERE suite_id = ?",
	);
	const deleteSuite = db.prepare("DELETE FROM suites WHERE id = ?");
	const updateDescription = db.prepare(
		"UPDATE exemplars SET description = ? WHERE suite_id = ? AND fen = ?",
	);
	const deleteExemplar = db.prepare("DELETE FROM exemplars WHERE id = ?");
	const findExemplarId = db.prepare(
		"SELECT id FROM exemplars WHERE suite_id = ? AND fen = ?",
	);
	const listChecks = db.prepare(`
		SELECT c.id AS id, c.exemplar_id AS exemplarId, c.body AS body
		FROM checks c JOIN exemplars e ON e.id = c.exemplar_id
		WHERE e.suite_id = ? ORDER BY c.id
	`);
	const countChecks = db.prepare(
		"SELECT COUNT(*) AS n FROM checks WHERE exemplar_id = ?",
	);
	const findCheck = db.prepare(
		"SELECT 1 FROM checks WHERE exemplar_id = ? AND body = ?",
	);
	const insertCheck = db.prepare(
		"INSERT INTO checks (exemplar_id, body) VALUES (?, ?)",
	);
	const deleteCheck = db.prepare(
		"DELETE FROM checks WHERE exemplar_id = ? AND id = ?",
	);
	const deleteExemplarChecks = db.prepare(
		"DELETE FROM checks WHERE exemplar_id = ?",
	);
	const deleteSuiteChecks = db.prepare(
		"DELETE FROM checks WHERE exemplar_id IN (SELECT id FROM exemplars WHERE suite_id = ?)",
	);
	const suiteId = (name: string) => findSuite.get(name)?.id;
	/** The suite's id and the exemplar's, or why there is no such exemplar. */
	const exemplarId = (
		suite: string,
		position: Position,
	):
		| { ok: true; id: number }
		| { ok: false; reason: "no-suite" | "no-exemplar" } => {
		const id = suiteId(suite);
		if (id === undefined) return refuse("no-suite");
		const exemplar = findExemplarId.get(id, position)?.id;
		if (exemplar === undefined) return refuse("no-exemplar");
		return { ok: true, id: Number(exemplar) };
	};
	function transaction(work: () => void): void {
		db.exec("BEGIN");
		try {
			work();
			db.exec("COMMIT");
		} catch (error) {
			db.exec("ROLLBACK");
			throw error;
		}
	}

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
			const checks = new Map<number, StoredCheck[]>();
			for (const row of listChecks.all(id)) {
				const exemplar = Number(row.exemplarId);
				const stored = {
					id: Number(row.id),
					// Written by checkKey from a check that was already read, so it needs no checking again.
					check: JSON.parse(String(row.body)) as Check,
				};
				checks.set(exemplar, [...(checks.get(exemplar) ?? []), stored]);
			}
			return {
				name,
				exemplars: listExemplars.all(id).map((row) => ({
					position: String(row.fen) as Position,
					description:
						row.description === null ? null : String(row.description),
					checks: checks.get(Number(row.id)) ?? [],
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
			transaction(() => {
				deleteSuiteChecks.run(id);
				deleteExemplars.run(id);
				deleteSuite.run(id);
			});
			return { ok: true };
		},
		describeExemplar(suite, position, description) {
			const id = suiteId(suite);
			if (id === undefined) return refuse("no-suite");
			const { changes } = updateDescription.run(description, id, position);
			return changes === 0 ? refuse("no-exemplar") : { ok: true };
		},
		removeExemplar(suite, position) {
			const exemplar = exemplarId(suite, position);
			if (!exemplar.ok) return exemplar;
			transaction(() => {
				deleteExemplarChecks.run(exemplar.id);
				deleteExemplar.run(exemplar.id);
			});
			return { ok: true };
		},
		addCheck(suite, position, check) {
			const exemplar = exemplarId(suite, position);
			if (!exemplar.ok) return exemplar;
			const body = checkKey(check);
			if (findCheck.get(exemplar.id, body) !== undefined) {
				return refuse("duplicate");
			}
			if (Number(countChecks.get(exemplar.id)?.n) >= MAX_CHECKS_PER_EXEMPLAR) {
				return refuse("full");
			}
			const { lastInsertRowid } = insertCheck.run(exemplar.id, body);
			return { ok: true, id: Number(lastInsertRowid) };
		},
		removeCheck(suite, position, id) {
			const exemplar = exemplarId(suite, position);
			if (!exemplar.ok) return exemplar;
			const { changes } = deleteCheck.run(exemplar.id, id);
			return changes === 0 ? refuse("no-check") : { ok: true };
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
