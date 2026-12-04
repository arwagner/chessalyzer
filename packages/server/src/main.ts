// The only module that touches the process: everything else takes the port, seed source, clock and suite
// store as arguments.
import { randomInt } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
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
		// Non-negative and below 2^31 so a seed reads cleanly and fits any 32-bit PRNG an algorithm might use.
		newSeed: () => randomInt(0, 2 ** 31),
		// Monotonic, unlike Date.now, so a wall-clock adjustment cannot stretch or cut short an analysis budget.
		clock: () => performance.now(),
		suites: openSuiteStore(dbPath),
	},
});
console.log(`chessalyzer server listening on ${server.url}`);
