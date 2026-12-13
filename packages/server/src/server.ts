import {
	createServer as createHttpServer,
	type IncomingMessage,
	type Server,
	type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import {
	type Clock,
	analyze as coreAnalyze,
	type Engine,
	parseCheck,
} from "@chessalyzer/core";
import { type EngineStore, MAX_ENGINES, type NamedEngine } from "./engines.ts";
import {
	parseAnalyzeRequest,
	parseEngineBody,
	parseEngineEdit,
	parseExemplarBody,
	parseExemplarEdit,
	parseSuiteBody,
} from "./request.ts";
import {
	type Exemplar,
	MAX_CHECKS_PER_EXEMPLAR,
	MAX_EXEMPLARS_PER_SUITE,
	MAX_SUITES,
	type Missing,
	type StoredCheck,
	type SuiteStore,
} from "./suites.ts";

export type ServerDeps = {
	/** The clock every analysis budget is measured against. Injected so tests can analyze on fake time. */
	readonly clock: Clock;
	/** Defaults to core's; injectable so tests can make it fail. */
	readonly analyze?: typeof coreAnalyze;
	readonly suites: SuiteStore;
	readonly engines: EngineStore;
};

export type RunningServer = {
	/** Base URL, e.g. `http://127.0.0.1:54321/`, with the port actually bound (useful when asked for 0). */
	readonly url: string;
	readonly close: () => Promise<void>;
};

const ANALYZE_PATH = "/api/analyze";
// /api/search is the route's name from before "analyze" replaced "search". The deploy's health checks
// (.github/workflows/deploy.yml and millwright's deploy script) still call it, naming an algorithm from
// before engines, so it stays, analyzing with an engine of no components, until they move.
const LEGACY_ANALYZE_PATH = "/api/search";
const ENGINES_PATH = "/api/engines";
const ENGINE_PATH = /^\/api\/engines\/([^/]+)$/;
const SUITES_PATH = "/api/suites";
const SUITE_PATH = /^\/api\/suites\/([^/]+)$/;
const EXEMPLARS_PATH = /^\/api\/suites\/([^/]+)\/exemplars$/;
// The exemplar is named by its number.
// Then optionally /checks, or /checks/:id.
const EXEMPLAR_PATH =
	/^\/api\/suites\/([^/]+)\/exemplars\/([^/]+)(\/checks(?:\/([^/]+))?)?$/;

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
	if (pathname === ANALYZE_PATH || pathname === LEGACY_ANALYZE_PATH) {
		// QUERY rather than POST: analyzing is safe and idempotent, so caches and retries may treat it like
		// GET, but its input is a body rather than a query string.
		if (allowed(req, res, ["QUERY"])) {
			await handleAnalyze(req, res, deps, pathname === LEGACY_ANALYZE_PATH);
		}
		return;
	}
	if (pathname === ENGINES_PATH) {
		if (!allowed(req, res, ["GET", "POST"])) return;
		if (req.method === "GET") {
			sendJson(res, 200, { engines: deps.engines.list() });
		} else {
			await handleCreateEngine(req, res, deps.engines);
		}
		return;
	}
	const engine = ENGINE_PATH.exec(pathname);
	if (engine !== null) {
		if (!allowed(req, res, ["GET", "PATCH", "DELETE"])) return;
		const name = segment(engine[1], res);
		if (name === undefined) return;
		if (req.method === "GET") handleGetEngine(res, deps.engines, name);
		else if (req.method === "PATCH")
			await handleEditEngine(req, res, deps.engines, name);
		else if (deps.engines.remove(name).ok) sendEmpty(res);
		else sendJson(res, 404, { error: `no engine named ${name}` });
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
	const suite = SUITE_PATH.exec(pathname);
	if (suite !== null) {
		if (!allowed(req, res, ["GET", "PATCH", "DELETE"])) return;
		const name = segment(suite[1], res);
		if (name === undefined) return;
		if (req.method === "GET") handleGetSuite(res, deps.suites, name);
		else if (req.method === "PATCH")
			await handleRenameSuite(req, res, deps.suites, name);
		else handleDeleteSuite(res, deps.suites, name);
		return;
	}
	const exemplars = EXEMPLARS_PATH.exec(pathname);
	if (exemplars !== null) {
		if (!allowed(req, res, ["POST"])) return;
		const name = segment(exemplars[1], res);
		if (name === undefined) return;
		await handleAddExemplar(req, res, deps.suites, name);
		return;
	}
	const exemplar = EXEMPLAR_PATH.exec(pathname);
	if (exemplar !== null) {
		const [, suiteSegment, numberSegment, checks, checkSegment] = exemplar;
		const methods =
			checks === undefined
				? ["PATCH", "DELETE"]
				: checkSegment === undefined
					? ["POST"]
					: ["PATCH", "DELETE"];
		if (!allowed(req, res, methods)) return;
		const name = segment(suiteSegment, res);
		if (name === undefined) return;
		const number = wholeNumber(numberSegment);
		if (number === undefined) {
			sendJson(res, 404, { error: `no exemplar ${numberSegment} in ${name}` });
			return;
		}
		if (checks !== undefined && checkSegment === undefined) {
			await handleWriteCheck(req, res, deps.suites, name, number, null);
		} else if (checkSegment !== undefined && req.method === "PATCH") {
			const id = wholeNumber(checkSegment);
			if (id === undefined) {
				sendJson(res, 404, {
					error: `the exemplar has no check ${checkSegment}`,
				});
			} else {
				await handleWriteCheck(req, res, deps.suites, name, number, id);
			}
		} else if (checkSegment !== undefined) {
			handleRemoveCheck(res, deps.suites, name, number, checkSegment);
		} else if (req.method === "PATCH") {
			await handleEditExemplar(req, res, deps.suites, name, number);
		} else {
			handleRemoveExemplar(res, deps.suites, name, number);
		}
		return;
	}
	sendJson(res, 404, { error: `no route for ${pathname}` });
}

/** A positive whole number written plainly, as exemplar numbers and check ids are, or undefined. */
function wholeNumber(segment: string | undefined): number | undefined {
	return segment !== undefined && /^[1-9]\d*$/.test(segment)
		? Number(segment)
		: undefined;
}

/** A decoded path segment, or undefined once a 400 has been sent for a malformed one. */
function segment(
	raw: string | undefined,
	res: ServerResponse,
): string | undefined {
	try {
		return decodeURIComponent(raw ?? "");
	} catch {
		sendJson(res, 400, { error: "the path is not validly URL-encoded" });
		return undefined;
	}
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

function handleGetSuite(
	res: ServerResponse,
	suites: SuiteStore,
	name: string,
): void {
	const suite = suites.get(name);
	if (suite === undefined) {
		sendJson(res, 404, { error: `no suite named ${name}` });
		return;
	}
	sendJson(res, 200, {
		suite: {
			name: suite.name,
			exemplars: suite.exemplars.map(exemplarJson),
		},
	});
}

async function handleRenameSuite(
	req: IncomingMessage,
	res: ServerResponse,
	suites: SuiteStore,
	name: string,
): Promise<void> {
	const to = parseSuiteBody(await readBody(req));
	if (!to.ok) {
		sendJson(res, 400, { error: to.error });
		return;
	}
	const renamed = suites.rename(name, to.value);
	if (renamed.ok) {
		const exemplarCount = suites.get(to.value)?.exemplars.length ?? 0;
		sendJson(res, 200, { suite: { name: to.value, exemplarCount } });
	} else if (renamed.reason === "no-suite") {
		sendJson(res, 404, { error: `no suite named ${name}` });
	} else {
		sendJson(res, 409, { error: `a suite named ${to.value} already exists` });
	}
}

function handleDeleteSuite(
	res: ServerResponse,
	suites: SuiteStore,
	name: string,
): void {
	if (suites.remove(name).ok) sendEmpty(res);
	else sendJson(res, 404, { error: `no suite named ${name}` });
}

async function handleAddExemplar(
	req: IncomingMessage,
	res: ServerResponse,
	suites: SuiteStore,
	suite: string,
): Promise<void> {
	const body = parseExemplarBody(await readBody(req));
	if (!body.ok) {
		sendJson(res, 400, { error: body.error });
		return;
	}
	const added = suites.addExemplar(
		suite,
		body.value.position,
		body.value.description,
	);
	if (added.ok) {
		sendJson(res, 201, { number: added.number, suite: added.suite });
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

async function handleEditExemplar(
	req: IncomingMessage,
	res: ServerResponse,
	suites: SuiteStore,
	suite: string,
	number: number,
): Promise<void> {
	const change = parseExemplarEdit(await readBody(req));
	if (!change.ok) {
		sendJson(res, 400, { error: change.error });
		return;
	}
	const edited = suites.editExemplar(suite, number, change.value);
	if (!edited.ok) {
		if (edited.reason === "duplicate") {
			sendJson(res, 409, { error: `that position is already in ${suite}` });
		} else sendMissing(res, suite, number, edited.reason);
		return;
	}
	const found = suites.getExemplar(suite, number);
	if (found.ok) sendJson(res, 200, { exemplar: exemplarJson(found.exemplar) });
	else sendMissing(res, suite, number, found.reason);
}

function handleRemoveExemplar(
	res: ServerResponse,
	suites: SuiteStore,
	suite: string,
	number: number,
): void {
	const removed = suites.removeExemplar(suite, number);
	if (removed.ok) sendEmpty(res);
	else sendMissing(res, suite, number, removed.reason);
}

/** An exemplar as the API writes it, its position as `fen` like everywhere else in the API. */
function exemplarJson({
	number,
	position,
	description,
	checks,
}: Exemplar): unknown {
	return { number, fen: position, description, checks: checks.map(checkJson) };
}

/** A stored check as the API writes it: the check's own fields, and its id. */
function checkJson({ id, check }: StoredCheck): unknown {
	return { id, ...check };
}

/** Adds a check, or with an `id`, replaces that one. Either way it is read against the exemplar's position. */
async function handleWriteCheck(
	req: IncomingMessage,
	res: ServerResponse,
	suites: SuiteStore,
	suite: string,
	number: number,
	id: number | null,
): Promise<void> {
	const found = suites.getExemplar(suite, number);
	if (!found.ok) {
		sendMissing(res, suite, number, found.reason);
		return;
	}
	let body: unknown;
	try {
		body = JSON.parse(await readBody(req));
	} catch {
		sendJson(res, 400, { error: "request body is not valid JSON" });
		return;
	}
	const read = parseCheck(found.exemplar.position, body);
	if (!read.ok) {
		sendJson(res, 400, { error: read.error });
		return;
	}
	const written =
		id === null
			? suites.addCheck(suite, number, read.check)
			: { ...suites.replaceCheck(suite, number, id, read.check), id };
	if (written.ok) {
		sendJson(res, id === null ? 201 : 200, {
			check: checkJson({ id: written.id, check: read.check }),
		});
	} else if (written.reason === "duplicate") {
		sendJson(res, 409, { error: "the exemplar already has that check" });
	} else if (written.reason === "full") {
		sendJson(res, 400, {
			error: `an exemplar can have at most ${MAX_CHECKS_PER_EXEMPLAR} checks`,
		});
	} else if (written.reason === "no-check") {
		sendJson(res, 404, { error: `the exemplar has no check ${id}` });
	} else {
		sendMissing(res, suite, number, written.reason);
	}
}

function handleRemoveCheck(
	res: ServerResponse,
	suites: SuiteStore,
	suite: string,
	number: number,
	idSegment: string,
): void {
	const id = wholeNumber(idSegment);
	const removed =
		id === undefined
			? ({ ok: false, reason: "no-check" } as const)
			: suites.removeCheck(suite, number, id);
	if (removed.ok) sendEmpty(res);
	else if (removed.reason === "no-check") {
		sendJson(res, 404, { error: `the exemplar has no check ${idSegment}` });
	} else sendMissing(res, suite, number, removed.reason);
}

function sendMissing(
	res: ServerResponse,
	suite: string,
	number: number,
	reason: Missing,
): void {
	sendJson(res, 404, {
		error:
			reason === "no-suite"
				? `no suite named ${suite}`
				: `no exemplar ${number} in ${suite}`,
	});
}

async function handleAnalyze(
	req: IncomingMessage,
	res: ServerResponse,
	deps: ServerDeps,
	legacy: boolean,
): Promise<void> {
	const parsed = parseAnalyzeRequest(await readBody(req), { legacy });
	if (!parsed.ok) {
		sendJson(res, 400, { error: parsed.error });
		return;
	}
	const { position, engine, budgetMs } = parsed.request;
	const found = engine === null ? null : deps.engines.get(engine);
	if (found === undefined) {
		sendJson(res, 400, { error: `no engine named ${engine}` });
		return;
	}
	const ran: Engine =
		found === null
			? { rules: [], patterns: [], knowledgeSources: [] }
			: {
					rules: found.rules,
					patterns: found.patterns,
					knowledgeSources: found.knowledgeSources,
				};
	const analysis = (deps.analyze ?? coreAnalyze)(position, ran, budgetMs, {
		clock: deps.clock,
	});
	// With the engine it ran, since an iteration names its rule by place and the engine may change after.
	sendJson(res, 200, { ...analysis, engine: ran });
}

async function handleCreateEngine(
	req: IncomingMessage,
	res: ServerResponse,
	engines: EngineStore,
): Promise<void> {
	const name = parseEngineBody(await readBody(req));
	if (!name.ok) {
		sendJson(res, 400, { error: name.error });
		return;
	}
	const created = engines.create(name.value);
	if (created.ok) {
		sendJson(res, 201, {
			engine: {
				name: name.value,
				rules: [],
				patterns: [],
				knowledgeSources: [],
			},
		});
	} else if (created.reason === "exists") {
		sendJson(res, 409, {
			error: `an engine named ${name.value} already exists`,
		});
	} else {
		sendJson(res, 400, {
			error: `there can be at most ${MAX_ENGINES} engines`,
		});
	}
}

function handleGetEngine(
	res: ServerResponse,
	engines: EngineStore,
	name: string,
): void {
	const engine = engines.get(name);
	if (engine === undefined) {
		sendJson(res, 404, { error: `no engine named ${name}` });
	} else {
		sendJson(res, 200, { engine: engineJson(engine) });
	}
}

async function handleEditEngine(
	req: IncomingMessage,
	res: ServerResponse,
	engines: EngineStore,
	name: string,
): Promise<void> {
	const current = engines.get(name);
	if (current === undefined) {
		sendJson(res, 404, { error: `no engine named ${name}` });
		return;
	}
	const change = parseEngineEdit(await readBody(req), current);
	if (!change.ok) {
		sendJson(res, 400, { error: change.error });
		return;
	}
	const edited = engines.edit(name, change.value);
	if (!edited.ok) {
		if (edited.reason === "exists") {
			sendJson(res, 409, {
				error: `an engine named ${change.value.name} already exists`,
			});
		} else sendJson(res, 404, { error: `no engine named ${name}` });
		return;
	}
	const engine = engines.get(change.value.name ?? name);
	if (engine === undefined) {
		sendJson(res, 404, { error: `no engine named ${name}` });
	} else {
		sendJson(res, 200, { engine: engineJson(engine) });
	}
}

function engineJson(engine: NamedEngine) {
	return {
		name: engine.name,
		rules: engine.rules,
		patterns: engine.patterns,
		knowledgeSources: engine.knowledgeSources,
	};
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

function sendEmpty(res: ServerResponse): void {
	res.statusCode = 204;
	res.end();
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
