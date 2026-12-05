/** The pages of the site, from the path and query the browser shows. */
export type Route =
	| { readonly page: "workspace"; readonly fen: string | null }
	| { readonly page: "suites" }
	| { readonly page: "suite"; readonly name: string }
	| { readonly page: "not-found" };

export const SUITES_HREF = "/suites";

/** With a position, the workspace opens on it, so an exemplar can be linked to. */
export function workspaceHref(fen?: string): string {
	return fen === undefined ? "/" : `/?${new URLSearchParams({ fen })}`;
}

export function suiteHref(name: string): string {
	return `${SUITES_HREF}/${encodeURIComponent(name)}`;
}

/** `href` is a path with an optional query, as `location.pathname + location.search` gives. */
export function parseRoute(href: string): Route {
	const url = new URL(href, "http://localhost");
	const path = url.pathname.replace(/(.)\/$/, "$1");
	if (path === "/") {
		return { page: "workspace", fen: url.searchParams.get("fen") };
	}
	if (path === SUITES_HREF) return { page: "suites" };
	const suite = /^\/suites\/([^/]+)$/.exec(path)?.[1];
	if (suite !== undefined) {
		try {
			return { page: "suite", name: decodeURIComponent(suite) };
		} catch {
			return { page: "not-found" };
		}
	}
	return { page: "not-found" };
}
