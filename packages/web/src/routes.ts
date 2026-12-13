/** The pages of the site, from the path and query the browser shows. */
export type Route =
	| { readonly page: "workspace"; readonly fen: string | null }
	| { readonly page: "suites" }
	| { readonly page: "suite"; readonly name: string }
	| {
			readonly page: "exemplar";
			readonly suite: string;
			readonly number: number;
	  }
	| { readonly page: "engines" }
	| { readonly page: "engine"; readonly name: string }
	| { readonly page: "pattern"; readonly engine: string; readonly name: string }
	| { readonly page: "not-found" };

export const SUITES_HREF = "/suites";
export const ENGINES_HREF = "/engines";

export function engineHref(name: string): string {
	return `${ENGINES_HREF}/${encodeURIComponent(name)}`;
}

/** One of an engine's patterns, by its name, which is unique within the engine. */
export function patternHref(engine: string, pattern: string): string {
	return `${engineHref(engine)}/patterns/${encodeURIComponent(pattern)}`;
}

/** With a position, the workspace opens on it, so an exemplar can be linked to. */
export function workspaceHref(fen?: string): string {
	return fen === undefined ? "/" : `/?${new URLSearchParams({ fen })}`;
}

export function suiteHref(name: string): string {
	return `${SUITES_HREF}/${encodeURIComponent(name)}`;
}

/** By exemplar number, which stays the same when the exemplar's position is edited. */
export function exemplarHref(suite: string, number: number): string {
	return `${suiteHref(suite)}/${number}`;
}

/** `href` is a path with an optional query, as `location.pathname + location.search` gives. */
export function parseRoute(href: string): Route {
	const url = new URL(href, "http://localhost");
	const path = url.pathname.replace(/(.)\/$/, "$1");
	if (path === "/") {
		return { page: "workspace", fen: url.searchParams.get("fen") };
	}
	if (path === SUITES_HREF) return { page: "suites" };
	if (path === ENGINES_HREF) return { page: "engines" };
	const [, owner, pattern] =
		/^\/engines\/([^/]+)\/patterns\/([^/]+)$/.exec(path) ?? [];
	if (owner !== undefined && pattern !== undefined) {
		try {
			return {
				page: "pattern",
				engine: decodeURIComponent(owner),
				name: decodeURIComponent(pattern),
			};
		} catch {
			return { page: "not-found" };
		}
	}
	const [, engine] = /^\/engines\/([^/]+)$/.exec(path) ?? [];
	if (engine !== undefined) {
		try {
			return { page: "engine", name: decodeURIComponent(engine) };
		} catch {
			return { page: "not-found" };
		}
	}
	const [, suite, number] =
		/^\/suites\/([^/]+)(?:\/([^/]+))?$/.exec(path) ?? [];
	if (suite === undefined) return { page: "not-found" };
	try {
		const name = decodeURIComponent(suite);
		if (number === undefined) return { page: "suite", name };
		// Written plainly, so one exemplar has one address.
		return /^[1-9]\d*$/.test(number)
			? { page: "exemplar", suite: name, number: Number(number) }
			: { page: "not-found" };
	} catch {
		return { page: "not-found" };
	}
}
