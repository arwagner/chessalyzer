/** The pages of the site, from the path and query the browser shows. */
export type Route =
	| { readonly page: "workspace"; readonly fen: string | null }
	| { readonly page: "suites" }
	| { readonly page: "suite"; readonly name: string }
	| { readonly page: "exemplar"; readonly suite: string; readonly fen: string }
	| { readonly page: "not-found" };

export const SUITES_HREF = "/suites";

/** With a position, the workspace opens on it, so an exemplar can be linked to. */
export function workspaceHref(fen?: string): string {
	return fen === undefined ? "/" : `/?${new URLSearchParams({ fen })}`;
}

export function suiteHref(name: string): string {
	return `${SUITES_HREF}/${encodeURIComponent(name)}`;
}

/** The exemplar's position goes in one path segment, its slashes encoded, as in the API. */
export function exemplarHref(suite: string, fen: string): string {
	return `${suiteHref(suite)}/exemplars/${encodeURIComponent(fen)}`;
}

/** `href` is a path with an optional query, as `location.pathname + location.search` gives. */
export function parseRoute(href: string): Route {
	const url = new URL(href, "http://localhost");
	const path = url.pathname.replace(/(.)\/$/, "$1");
	if (path === "/") {
		return { page: "workspace", fen: url.searchParams.get("fen") };
	}
	if (path === SUITES_HREF) return { page: "suites" };
	const [, suite, fen] =
		/^\/suites\/([^/]+)(?:\/exemplars\/([^/]+))?$/.exec(path) ?? [];
	if (suite === undefined) return { page: "not-found" };
	try {
		return fen === undefined
			? { page: "suite", name: decodeURIComponent(suite) }
			: {
					page: "exemplar",
					suite: decodeURIComponent(suite),
					fen: decodeURIComponent(fen),
				};
	} catch {
		return { page: "not-found" };
	}
}
