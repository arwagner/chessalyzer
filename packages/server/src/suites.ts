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
	/** An exemplar starts as just its position; checks come later. */
	readonly addExemplar: (suite: string, position: Position) => AddResult;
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
`;

/** `path` is a file, created if missing, or `:memory:`. */
export function openSuiteStore(path: string): SuiteStore {
	const db = new DatabaseSync(path);
	db.exec("PRAGMA foreign_keys = ON;");
	db.exec(SCHEMA);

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
		"INSERT INTO exemplars (suite_id, fen) VALUES (?, ?)",
	);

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
		addExemplar(suite, position) {
			const id = findSuite.get(suite)?.id;
			if (id === undefined) return refuse("no-suite");
			if (findExemplar.get(id, position) !== undefined)
				return refuse("duplicate");
			const count = Number(countExemplars.get(id)?.n);
			if (count >= MAX_EXEMPLARS_PER_SUITE) return refuse("full");
			insertExemplar.run(id, position);
			return { ok: true, suite: { name: suite, exemplarCount: count + 1 } };
		},
		close: () => db.close(),
	};
}

function refuse<R extends string>(reason: R): { ok: false; reason: R } {
	return { ok: false, reason };
}
