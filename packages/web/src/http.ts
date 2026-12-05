/** The part of `fetch` the clients use, so a test can stand in for the network. */
export type FetchFn = (
	url: string,
	init: {
		readonly method: string;
		readonly headers: Record<string, string>;
		readonly body?: string;
	},
) => Promise<Response>;

/** The server's own `{ "error": "..." }` message, if the body has one. */
export function errorMessage(body: unknown): string | undefined {
	const error = asRecord(body)?.error;
	return typeof error === "string" ? error : undefined;
}

export function asRecord(body: unknown): Record<string, unknown> | undefined {
	return typeof body === "object" && body !== null
		? (body as Record<string, unknown>)
		: undefined;
}

export function thrownMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Never thrown: every failure is a message the UI can show as it is. */
export type Outcome<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly message: string };

/** One JSON request to the API, its body parsed; a failing status becomes the server's message. */
export async function call(
	fetchFn: FetchFn,
	method: string,
	url: string,
	body?: unknown,
): Promise<Outcome<unknown>> {
	let response: Response;
	try {
		response = await fetchFn(url, {
			method,
			headers: { "content-type": "application/json" },
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
		});
	} catch (error) {
		return { ok: false, message: thrownMessage(error) };
	}
	let parsed: unknown;
	try {
		parsed = await response.json();
	} catch {
		parsed = undefined;
	}
	return response.ok
		? { ok: true, value: parsed }
		: {
				ok: false,
				message: errorMessage(parsed) ?? `server responded ${response.status}`,
			};
}
