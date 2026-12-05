// The only module that touches the process: everything else takes the port, clock and stores as arguments.
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { openEngineStore } from "./engines.ts";
import { portFrom } from "./port.ts";
import { startServer } from "./server.ts";
import { openSuiteStore } from "./suites.ts";

// Relative to where the server is started, so `npm run dev` keeps it in packages/server/data (gitignored).
const dbPath = process.env.CHESSALYZER_DB ?? "data/chessalyzer.sqlite";
mkdirSync(dirname(dbPath), { recursive: true });

const server = await startServer({
	port: portFrom(process.argv.slice(2), process.env),
	host: process.env.HOST,
	deps: {
		// Monotonic, unlike Date.now, so a wall-clock adjustment cannot stretch or cut short an analysis budget.
		clock: () => performance.now(),
		suites: openSuiteStore(dbPath),
		engines: openEngineStore(dbPath),
	},
});
console.log(`chessalyzer server listening on ${server.url}`);
