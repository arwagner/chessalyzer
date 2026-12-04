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
