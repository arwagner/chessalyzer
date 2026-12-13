import type { Engine } from "@chessalyzer/core";
import type { FetchFn } from "../src/http.ts";

export type FakeEngines = Map<string, Engine>;

export const EMPTY: Engine = { rules: [], patterns: [], knowledgeSources: [] };

/** An engine of these rules alone. */
export function rulesOnly(rules: Engine["rules"]): Engine {
	return { ...EMPTY, rules };
}

function size(engine: Engine | undefined): number {
	return engine === undefined
		? 0
		: engine.rules.length +
				engine.patterns.length +
				engine.knowledgeSources.length;
}

function json(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
}

/** A stand-in for the server's engine routes over a map, so a test can set up engines and check what changed. */
export function fakeEnginesServer(engines: FakeEngines): FetchFn {
	return async (url, init) => {
		const body = init.body === undefined ? {} : JSON.parse(init.body);
		const [, segment] = /^\/api\/engines(?:\/([^/]+))?$/.exec(url) ?? [];
		if (segment === undefined) {
			if (init.method === "GET") {
				return json(200, {
					engines: [...engines.keys()].sort().map((name) => ({
						name,
						componentCount: size(engines.get(name)),
					})),
				});
			}
			if (engines.has(body.name)) {
				return json(409, {
					error: `an engine named ${body.name} already exists`,
				});
			}
			engines.set(body.name, EMPTY);
			return json(201, { engine: { name: body.name, ...EMPTY } });
		}
		const name = decodeURIComponent(segment);
		const engine = engines.get(name);
		if (engine === undefined) {
			return json(404, { error: `no engine named ${name}` });
		}
		if (init.method === "GET") {
			return json(200, { engine: { name, ...engine } });
		}
		if (init.method === "DELETE") {
			engines.delete(name);
			return new Response(null, { status: 204 });
		}
		const to: string = body.name ?? name;
		if (to !== name && engines.has(to)) {
			return json(409, { error: `an engine named ${to} already exists` });
		}
		const next: Engine = {
			rules: body.rules ?? engine.rules,
			patterns: body.patterns ?? engine.patterns,
			knowledgeSources: body.knowledgeSources ?? engine.knowledgeSources,
		};
		engines.delete(name);
		engines.set(to, next);
		return json(200, { engine: { name: to, ...next } });
	};
}
