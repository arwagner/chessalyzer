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
	| { readonly page: "not-found" };

export const SUITES_HREF = "/suites";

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
