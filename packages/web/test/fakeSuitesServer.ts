import type { FetchFn } from "../src/http.ts";
import type { Exemplar } from "../src/suitesClient.ts";

export type FakeSuites = Map<string, Exemplar[]>;

function json(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
}

const noContent = () => new Response(null, { status: 204 });

let nextCheckId = 1;

/**
 * A stand-in for the server's suite routes over a map, so a test can set up suites and check what changed.
 * A new exemplar gets one more than the highest number in its suite.
 */
export function fakeSuitesServer(suites: FakeSuites): FetchFn {
	const summary = (name: string) => ({
		name,
		exemplarCount: suites.get(name)?.length ?? 0,
	});
	return async (url, init) => {
		const body = init.body === undefined ? {} : JSON.parse(init.body);
		const [
			,
			suiteSegment,
			exemplarsPart,
			numberSegment,
			checksPart,
			checkSegment,
		] =
			/^\/api\/suites(?:\/([^/]+)(\/exemplars(?:\/(\d+)(\/checks(?:\/(\d+))?)?)?)?)?$/.exec(
				url,
			) ?? [];
		if (suiteSegment === undefined) {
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
		const name = decodeURIComponent(suiteSegment);
		const exemplars = suites.get(name);
		if (exemplars === undefined) {
			return json(404, { error: `no suite named ${name}` });
		}
		if (exemplarsPart === undefined) {
			if (init.method === "GET")
				return json(200, { suite: { name, exemplars } });
			if (init.method === "DELETE") {
				suites.delete(name);
				return noContent();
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
		if (numberSegment === undefined) {
			const number = Math.max(0, ...exemplars.map((e) => e.number)) + 1;
			exemplars.push({
				number,
				fen: body.fen,
				description: body.description ?? null,
				checks: [],
			});
			return json(201, { number, suite: summary(name) });
		}
		const number = Number(numberSegment);
		const index = exemplars.findIndex((e) => e.number === number);
		const found = exemplars[index];
		if (found === undefined) {
			return json(404, { error: `no exemplar ${number} in ${name}` });
		}
		if (checksPart !== undefined) {
			if (init.method === "POST") {
				const check = { id: nextCheckId++, ...body };
				exemplars[index] = { ...found, checks: [...found.checks, check] };
				return json(201, { check });
			}
			const id = Number(checkSegment);
			if (init.method === "PATCH") {
				const check = { id, ...body };
				exemplars[index] = {
					...found,
					checks: found.checks.map((c) => (c.id === id ? check : c)),
				};
				return json(200, { check });
			}
			exemplars[index] = {
				...found,
				checks: found.checks.filter((c) => c.id !== id),
			};
			return noContent();
		}
		if (init.method === "DELETE") {
			exemplars.splice(index, 1);
			return noContent();
		}
		if (
			body.fen !== undefined &&
			exemplars.some((e) => e.fen === body.fen && e.number !== number)
		) {
			return json(409, { error: `that position is already in ${name}` });
		}
		const edited = { ...found, ...body };
		exemplars[index] = edited;
		return json(200, { exemplar: edited });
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
