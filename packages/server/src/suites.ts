import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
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
	/** Its exemplar number: given when it was added, and never given again in its suite. */
	readonly number: number;
	readonly position: Position;
	/** null when the editor has not given one. */
	readonly description: string | null;
	/** In the order they were added. */
	readonly checks: readonly StoredCheck[];
};

export type Suite = {
	readonly name: string;
	/** By number, which is the order they were added. */
	readonly exemplars: readonly Exemplar[];
};

export type ChangeResult<R extends string> =
	| { readonly ok: true }
	| { readonly ok: false; readonly reason: R };

export type Missing = "no-suite" | "no-exemplar";

export type AddResult =
	| {
			readonly ok: true;
			readonly number: number;
			readonly suite: SuiteSummary;
	  }
	| {
			readonly ok: false;
			readonly reason: "no-suite" | "duplicate" | "full";
	  };

export type GetExemplarResult =
	| { readonly ok: true; readonly exemplar: Exemplar }
	| { readonly ok: false; readonly reason: Missing };

/** What to change; a field left out stays as it is. */
export type ExemplarChange = {
	readonly position?: Position;
	/** `null` clears it. */
	readonly description?: string | null;
};

export type AddCheckResult =
	| { readonly ok: true; readonly id: number }
	| {
			readonly ok: false;
			readonly reason: Missing | "duplicate" | "full";
	  };

/**
 * Where suites are kept. The server is handed one, so tests can give it a throwaway in-memory database.
 * Exemplars are found by their suite's name and their exemplar number.
 */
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
	readonly getExemplar: (suite: string, number: number) => GetExemplarResult;
	/** Checks stay as they are when the position changes: keeping them consistent is up to the editor. */
	readonly editExemplar: (
		suite: string,
		number: number,
		change: ExemplarChange,
	) => ChangeResult<Missing | "duplicate">;
	/** Takes the exemplar's checks with it. */
	readonly removeExemplar: (
		suite: string,
		number: number,
	) => ChangeResult<Missing>;
	/** `check` must already be read against the exemplar's position, as core's `parseCheck` does. */
	readonly addCheck: (
		suite: string,
		number: number,
		check: Check,
	) => AddCheckResult;
	/** Keeps the check's id and its place among the exemplar's checks. */
	readonly replaceCheck: (
		suite: string,
		number: number,
		id: number,
		check: Check,
	) => ChangeResult<Missing | "no-check" | "duplicate">;
	readonly removeCheck: (
		suite: string,
		number: number,
		id: number,
	) => ChangeResult<Missing | "no-check">;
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

/**
 * Brings a file up to date with columns added since it was made. Every database goes through here, new ones
 * included, so there is one way the tables come to have them.
 */
function migrate(db: DatabaseSync): void {
	const has = (table: string, column: string) =>
		db
			.prepare(`PRAGMA table_info(${table})`)
			.all()
			.some((row) => row.name === column);
	if (!has("exemplars", "description")) {
		db.exec("ALTER TABLE exemplars ADD COLUMN description TEXT");
	}
	if (!has("exemplars", "number")) {
		// Exemplars already there are numbered in each suite in the order they were added, which is id order.
		db.exec(`
			ALTER TABLE exemplars ADD COLUMN number INTEGER;
			UPDATE exemplars SET number = (
				SELECT COUNT(*) FROM exemplars e
				WHERE e.suite_id = exemplars.suite_id AND e.id <= exemplars.id
			);
		`);
	}
	if (!has("suites", "next_number")) {
		// A counter rather than one more than the highest number held, so removing the last exemplar does not
		// free its number to be given again.
		db.exec(`
			ALTER TABLE suites ADD COLUMN next_number INTEGER NOT NULL DEFAULT 1;
			UPDATE suites SET next_number = 1 + COALESCE(
				(SELECT MAX(number) FROM exemplars WHERE suite_id = suites.id), 0
			);
		`);
	}
	db.exec(
		"CREATE UNIQUE INDEX IF NOT EXISTS exemplar_numbers ON exemplars (suite_id, number)",
	);
	dropCheckIterations(db);
}

/**
 * Checks once named the iterations they looked at; now every check looks at the analysis as its last iteration
 * left it. Two checks that differed only in their iterations become the same check, so the later one goes.
 */
function dropCheckIterations(db: DatabaseSync): void {
	const old = db
		.prepare(
			`SELECT id, exemplar_id AS exemplarId, body FROM checks WHERE body LIKE '%"iterations"%' ORDER BY id`,
		)
		.all();
	const taken = db.prepare(
		"SELECT 1 FROM checks WHERE exemplar_id = ? AND body = ?",
	);
	const rewrite = db.prepare("UPDATE checks SET body = ? WHERE id = ?");
	const drop = db.prepare("DELETE FROM checks WHERE id = ?");
	for (const row of old) {
		const { iterations: _, ...check } = JSON.parse(
			String(row.body),
		) as Check & {
			readonly iterations: unknown;
		};
		const body = checkKey(check as Check);
		if (taken.get(Number(row.exemplarId), body) === undefined) {
			rewrite.run(body, Number(row.id));
		} else {
			drop.run(Number(row.id));
		}
	}
}

/** `path` is a file, created if missing, or `:memory:`. */
export function openSuiteStore(path: string): SuiteStore {
	const db = new DatabaseSync(path);
	db.exec("PRAGMA foreign_keys = ON;");
	transaction(db, () => {
		db.exec(SCHEMA);
		migrate(db);
	});

	const listSuites = db.prepare(`
		SELECT s.name AS name, COUNT(e.id) AS exemplarCount
		FROM suites s LEFT JOIN exemplars e ON e.suite_id = s.id
		GROUP BY s.id ORDER BY s.name
	`);
	const countSuites = db.prepare("SELECT COUNT(*) AS n FROM suites");
	const findSuite = db.prepare(
		"SELECT id, next_number AS nextNumber FROM suites WHERE name = ?",
	);
	const insertSuite = db.prepare("INSERT INTO suites (name) VALUES (?)");
	const renameSuite = db.prepare("UPDATE suites SET name = ? WHERE id = ?");
	const advanceNumber = db.prepare(
		"UPDATE suites SET next_number = next_number + 1 WHERE id = ?",
	);
	const deleteSuite = db.prepare("DELETE FROM suites WHERE id = ?");
	const countExemplars = db.prepare(
		"SELECT COUNT(*) AS n FROM exemplars WHERE suite_id = ?",
	);
	const findByPosition = db.prepare(
		"SELECT id FROM exemplars WHERE suite_id = ? AND fen = ?",
	);
	const findByNumber = db.prepare(
		"SELECT id, number, fen, description FROM exemplars WHERE suite_id = ? AND number = ?",
	);
	const insertExemplar = db.prepare(
		"INSERT INTO exemplars (suite_id, number, fen, description) VALUES (?, ?, ?, ?)",
	);
	const listExemplars = db.prepare(
		"SELECT id, number, fen, description FROM exemplars WHERE suite_id = ? ORDER BY number",
	);
	const updatePosition = db.prepare(
		"UPDATE exemplars SET fen = ? WHERE id = ?",
	);
	const updateDescription = db.prepare(
		"UPDATE exemplars SET description = ? WHERE id = ?",
	);
	const deleteExemplar = db.prepare("DELETE FROM exemplars WHERE id = ?");
	const deleteExemplars = db.prepare(
		"DELETE FROM exemplars WHERE suite_id = ?",
	);
	const listSuiteChecks = db.prepare(`
		SELECT c.id AS id, c.exemplar_id AS exemplarId, c.body AS body
		FROM checks c JOIN exemplars e ON e.id = c.exemplar_id
		WHERE e.suite_id = ? ORDER BY c.id
	`);
	const listExemplarChecks = db.prepare(
		"SELECT id, exemplar_id AS exemplarId, body FROM checks WHERE exemplar_id = ? ORDER BY id",
	);
	const countChecks = db.prepare(
		"SELECT COUNT(*) AS n FROM checks WHERE exemplar_id = ?",
	);
	const findCheck = db.prepare(
		"SELECT id FROM checks WHERE exemplar_id = ? AND body = ?",
	);
	const findCheckById = db.prepare(
		"SELECT 1 FROM checks WHERE exemplar_id = ? AND id = ?",
	);
	const updateCheck = db.prepare(
		"UPDATE checks SET body = ? WHERE exemplar_id = ? AND id = ?",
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

	const suiteId = (name: string) => {
		const id = findSuite.get(name)?.id;
		return id === undefined ? undefined : Number(id);
	};

	type Row = Record<string, SQLOutputValue>;

	/** Checks by the id of the exemplar they belong to. */
	function checksOf(rows: readonly Row[]): Map<number, StoredCheck[]> {
		const checks = new Map<number, StoredCheck[]>();
		for (const row of rows) {
			const exemplar = Number(row.exemplarId);
			const stored = {
				id: Number(row.id),
				// Written by checkKey from a check that was already read, so it needs no checking again.
				check: JSON.parse(String(row.body)) as Check,
			};
			checks.set(exemplar, [...(checks.get(exemplar) ?? []), stored]);
		}
		return checks;
	}

	function exemplarOf(row: Row, checks: Map<number, StoredCheck[]>): Exemplar {
		return {
			number: Number(row.number),
			position: String(row.fen) as Position,
			description: row.description === null ? null : String(row.description),
			checks: checks.get(Number(row.id)) ?? [],
		};
	}

	/** The exemplar's row id and suite's, or why there is no such exemplar. */
	function locate(
		suite: string,
		number: number,
	):
		| { ok: true; id: number; suiteId: number; row: Row }
		| { ok: false; reason: Missing } {
		const id = suiteId(suite);
		if (id === undefined) return refuse("no-suite");
		const row = findByNumber.get(id, number);
		if (row === undefined) return refuse("no-exemplar");
		return { ok: true, id: Number(row.id), suiteId: id, row };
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
			if (suiteId(name) !== undefined) return refuse("exists");
			if (Number(countSuites.get()?.n) >= MAX_SUITES) return refuse("full");
			insertSuite.run(name);
			return { ok: true };
		},
		get(name) {
			const id = suiteId(name);
			if (id === undefined) return undefined;
			const checks = checksOf(listSuiteChecks.all(id));
			return {
				name,
				exemplars: listExemplars.all(id).map((row) => exemplarOf(row, checks)),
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
			transaction(db, () => {
				deleteSuiteChecks.run(id);
				deleteExemplars.run(id);
				deleteSuite.run(id);
			});
			return { ok: true };
		},
		addExemplar(suite, position, description = null) {
			const found = findSuite.get(suite);
			if (found === undefined) return refuse("no-suite");
			const id = Number(found.id);
			if (findByPosition.get(id, position) !== undefined) {
				return refuse("duplicate");
			}
			const count = Number(countExemplars.get(id)?.n);
			if (count >= MAX_EXEMPLARS_PER_SUITE) return refuse("full");
			const number = Number(found.nextNumber);
			transaction(db, () => {
				insertExemplar.run(id, number, position, description);
				advanceNumber.run(id);
			});
			return {
				ok: true,
				number,
				suite: { name: suite, exemplarCount: count + 1 },
			};
		},
		getExemplar(suite, number) {
			const found = locate(suite, number);
			if (!found.ok) return found;
			const checks = checksOf(listExemplarChecks.all(found.id));
			return { ok: true, exemplar: exemplarOf(found.row, checks) };
		},
		editExemplar(suite, number, { position, description }) {
			const found = locate(suite, number);
			if (!found.ok) return found;
			if (position !== undefined) {
				const holder = findByPosition.get(found.suiteId, position)?.id;
				if (holder !== undefined && Number(holder) !== found.id) {
					return refuse("duplicate");
				}
			}
			transaction(db, () => {
				if (position !== undefined) updatePosition.run(position, found.id);
				if (description !== undefined) {
					updateDescription.run(description, found.id);
				}
			});
			return { ok: true };
		},
		removeExemplar(suite, number) {
			const found = locate(suite, number);
			if (!found.ok) return found;
			transaction(db, () => {
				deleteExemplarChecks.run(found.id);
				deleteExemplar.run(found.id);
			});
			return { ok: true };
		},
		addCheck(suite, number, check) {
			const found = locate(suite, number);
			if (!found.ok) return found;
			const body = checkKey(check);
			if (findCheck.get(found.id, body) !== undefined) {
				return refuse("duplicate");
			}
			if (Number(countChecks.get(found.id)?.n) >= MAX_CHECKS_PER_EXEMPLAR) {
				return refuse("full");
			}
			const { lastInsertRowid } = insertCheck.run(found.id, body);
			return { ok: true, id: Number(lastInsertRowid) };
		},
		replaceCheck(suite, number, id, check) {
			const found = locate(suite, number);
			if (!found.ok) return found;
			if (findCheckById.get(found.id, id) === undefined) {
				return refuse("no-check");
			}
			const body = checkKey(check);
			const holder = findCheck.get(found.id, body)?.id;
			if (holder !== undefined && Number(holder) !== id) {
				return refuse("duplicate");
			}
			updateCheck.run(body, found.id, id);
			return { ok: true };
		},
		removeCheck(suite, number, id) {
			const found = locate(suite, number);
			if (!found.ok) return found;
			const { changes } = deleteCheck.run(found.id, id);
			return changes === 0 ? refuse("no-check") : { ok: true };
		},
		close: () => db.close(),
	};
}

function transaction(db: DatabaseSync, work: () => void): void {
	db.exec("BEGIN");
	try {
		work();
		db.exec("COMMIT");
	} catch (error) {
		db.exec("ROLLBACK");
		throw error;
	}
}

function refuse<R extends string>(reason: R): { ok: false; reason: R } {
	return { ok: false, reason };
}
