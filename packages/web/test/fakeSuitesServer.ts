import type { FetchFn } from "../src/http.ts";
import type { Exemplar } from "../src/suitesClient.ts";

export type FakeSuites = Map<string, Exemplar[]>;

function json(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
}

let nextCheckId = 1;

/** A stand-in for the server's suite routes over a map, so a test can set up suites and check what changed. */
export function fakeSuitesServer(suites: FakeSuites): FetchFn {
	const summary = (name: string) => ({
		name,
		exemplarCount: suites.get(name)?.length ?? 0,
	});
	return async (url, init) => {
		const body = init.body === undefined ? {} : JSON.parse(init.body);
		const [, suiteSegment, rest, fenSegment, checkSegment] =
			/^\/api\/suites(?:\/([^/]+)(\/exemplars(?:\/([^/]+)(?:\/checks(?:\/(\d+))?)?)?)?)?$/.exec(
				url,
			) ?? [];
		const name =
			suiteSegment === undefined ? undefined : decodeURIComponent(suiteSegment);
		if (name === undefined) {
			if (init.method === "GET") {
				return json(200, { suites: [...suites.keys()].sort().map(summary) });
			}
			if (suites.has(body.name)) {
				return json(409, {
					error: `a suite named ${body.name} already exists`,
				});
			}
			suites.set(body.name, []);
			return json(201, { suite: summary(body.name) });
		}
		const exemplars = suites.get(name);
		if (exemplars === undefined) {
			return json(404, { error: `no suite named ${name}` });
		}
		if (rest === undefined) {
			if (init.method === "GET")
				return json(200, { suite: { name, exemplars } });
			if (init.method === "DELETE") {
				suites.delete(name);
				return new Response(null, { status: 204 });
			}
			if (suites.has(body.name) && body.name !== name) {
				return json(409, {
					error: `a suite named ${body.name} already exists`,
				});
			}
			suites.delete(name);
			suites.set(body.name, exemplars);
			return json(200, { suite: summary(body.name) });
		}
		if (fenSegment === undefined) {
			exemplars.push({
				fen: body.fen,
				description: body.description ?? null,
				checks: [],
			});
			return json(201, { suite: summary(name) });
		}
		const fen = decodeURIComponent(fenSegment);
		const index = exemplars.findIndex((e) => e.fen === fen);
		const found = exemplars[index];
		if (found === undefined) {
			return json(404, { error: `that position is not in ${name}` });
		}
		if (url.includes("/checks")) {
			if (init.method === "POST") {
				const check = { id: nextCheckId++, ...body };
				exemplars[index] = { ...found, checks: [...found.checks, check] };
				return json(201, { check });
			}
			const id = Number(checkSegment);
			exemplars[index] = {
				...found,
				checks: found.checks.filter((c) => c.id !== id),
			};
			return new Response(null, { status: 204 });
		}
		if (init.method === "DELETE") {
			exemplars.splice(index, 1);
			return new Response(null, { status: 204 });
		}
		exemplars[index] = { ...found, description: body.description };
		return json(200, { exemplar: { fen, description: body.description } });
	};
}

/** Answers every request with a 500 carrying `error`, for the paths `failing` matches; the rest go to `server`. */
export function failingOn(
	server: FetchFn,
	failing: (url: string, method: string) => boolean,
	error: string,
): FetchFn {
	return (url, init) =>
		failing(url, init.method)
			? Promise.resolve(json(500, { error }))
			: server(url, init);
}
