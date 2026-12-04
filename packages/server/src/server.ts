import {
	createServer as createHttpServer,
	type IncomingMessage,
	type Server,
	type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { type Clock, analyze as coreAnalyze } from "@chessalyzer/core";
import {
	parseAnalyzeRequest,
	parseExemplarBody,
	parseSuiteBody,
} from "./request.ts";
import {
	MAX_EXEMPLARS_PER_SUITE,
	MAX_SUITES,
	type SuiteStore,
} from "./suites.ts";

export type ServerDeps = {
	/** Where a seed comes from when the request has none. Injected so tests can pin it. */
	readonly newSeed: () => number;
	/** The clock every analysis budget is measured against. Injected so tests can analyze on fake time. */
	readonly clock: Clock;
	/** Defaults to core's; injectable so tests can make it fail. */
	readonly analyze?: typeof coreAnalyze;
	readonly suites: SuiteStore;
};

export type RunningServer = {
	/** Base URL, e.g. `http://127.0.0.1:54321/`, with the port actually bound (useful when asked for 0). */
	readonly url: string;
	readonly close: () => Promise<void>;
};

// /api/search is the route's name from before "analyze" replaced "search". The deploy's health checks
// (.github/workflows/deploy.yml and millwright's deploy script) still call it, so it stays until they move.
const ANALYZE_PATHS: ReadonlySet<string> = new Set([
	"/api/analyze",
	"/api/search",
]);
const SUITES_PATH = "/api/suites";
const EXEMPLARS_PATH = /^\/api\/suites\/([^/]+)\/exemplars$/;

export function createServer(deps: ServerDeps): Server {
	return createHttpServer((req, res) => {
		handle(req, res, deps).catch((error: unknown) => {
			sendJson(res, 500, { error: message(error) });
		});
	});
}

/** `port` 0 binds an ephemeral port; read the real one from the returned `url`. */
export function startServer(options: {
	readonly port: number;
	readonly host?: string;
	readonly deps: ServerDeps;
}): Promise<RunningServer> {
	const { port, host = "127.0.0.1", deps } = options;
	const server = createServer(deps);
	return new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, host, () => {
			server.off("error", reject);
			const address = server.address() as AddressInfo;
			resolve({
				url: `http://${host}:${address.port}/`,
				close: () => close(server),
			});
		});
	});
}

async function handle(
	req: IncomingMessage,
	res: ServerResponse,
	deps: ServerDeps,
): Promise<void> {
	// The base only exists to let URL parse a path; the host header is never trusted for routing.
	const { pathname } = new URL(req.url ?? "/", "http://localhost");
	if (ANALYZE_PATHS.has(pathname)) {
		// QUERY rather than POST: analyzing is safe and idempotent, so caches and retries may treat it like
		// GET, but its input is a body rather than a query string.
		if (allowed(req, res, ["QUERY"])) await handleAnalyze(req, res, deps);
		return;
	}
	if (pathname === SUITES_PATH) {
		if (!allowed(req, res, ["GET", "POST"])) return;
		if (req.method === "GET") {
			sendJson(res, 200, { suites: deps.suites.list() });
		} else {
			await handleCreateSuite(req, res, deps.suites);
		}
		return;
	}
	const exemplars = EXEMPLARS_PATH.exec(pathname);
	if (exemplars?.[1] !== undefined) {
		if (!allowed(req, res, ["POST"])) return;
		let suite: string;
		try {
			suite = decodeURIComponent(exemplars[1]);
		} catch {
			sendJson(res, 400, { error: "suite name in the path is not valid" });
			return;
		}
		await handleAddExemplar(req, res, deps.suites, suite);
		return;
	}
	sendJson(res, 404, { error: `no route for ${pathname}` });
}

/** Answers a method outside `methods` with a 405 naming them, and says whether to go on. */
function allowed(
	req: IncomingMessage,
	res: ServerResponse,
	methods: readonly string[],
): boolean {
	if (methods.includes(req.method ?? "")) return true;
	res.setHeader("allow", methods.join(", "));
	sendJson(res, 405, {
		error: `${req.method} not allowed; use ${methods.join(" or ")}`,
	});
	return false;
}

async function handleCreateSuite(
	req: IncomingMessage,
	res: ServerResponse,
	suites: SuiteStore,
): Promise<void> {
	const name = parseSuiteBody(await readBody(req));
	if (!name.ok) {
		sendJson(res, 400, { error: name.error });
		return;
	}
	const created = suites.create(name.value);
	if (created.ok) {
		sendJson(res, 201, { suite: { name: name.value, exemplarCount: 0 } });
	} else if (created.reason === "exists") {
		sendJson(res, 409, { error: `a suite named ${name.value} already exists` });
	} else {
		sendJson(res, 400, { error: `there can be at most ${MAX_SUITES} suites` });
	}
}

async function handleAddExemplar(
	req: IncomingMessage,
	res: ServerResponse,
	suites: SuiteStore,
	suite: string,
): Promise<void> {
	const position = parseExemplarBody(await readBody(req));
	if (!position.ok) {
		sendJson(res, 400, { error: position.error });
		return;
	}
	const added = suites.addExemplar(suite, position.value);
	if (added.ok) {
		sendJson(res, 201, { suite: added.suite });
	} else if (added.reason === "no-suite") {
		sendJson(res, 404, { error: `no suite named ${suite}` });
	} else if (added.reason === "duplicate") {
		sendJson(res, 409, { error: `that position is already in ${suite}` });
	} else {
		sendJson(res, 400, {
			error: `a suite can hold at most ${MAX_EXEMPLARS_PER_SUITE} exemplars`,
		});
	}
}

async function handleAnalyze(
	req: IncomingMessage,
	res: ServerResponse,
	deps: ServerDeps,
): Promise<void> {
	const parsed = parseAnalyzeRequest(await readBody(req));
	if (!parsed.ok) {
		sendJson(res, 400, { error: parsed.error });
		return;
	}
	const { position, algorithm, budgetMs } = parsed.request;
	const seed = parsed.request.seed ?? deps.newSeed();
	// Echoed so any response, including one whose seed the server picked, can be replayed exactly.
	const analysis = (deps.analyze ?? coreAnalyze)(
		position,
		{ algorithm, budgetMs, seed },
		{ clock: deps.clock },
	);
	sendJson(res, 200, { ...analysis, seed });
}

async function readBody(req: IncomingMessage): Promise<string> {
	const chunks: Buffer[] = [];
	for await (const chunk of req) chunks.push(chunk as Buffer);
	return Buffer.concat(chunks).toString("utf8");
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
	if (res.headersSent) {
		res.destroy();
		return;
	}
	res.statusCode = status;
	res.setHeader("content-type", "application/json; charset=utf-8");
	res.end(JSON.stringify(body));
}

function close(server: Server): Promise<void> {
	return new Promise((resolve, reject) => {
		server.close((error) => (error ? reject(error) : resolve()));
		// fetch keeps connections alive; without this, close waits for them to time out.
		server.closeAllConnections();
	});
}

function message(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
