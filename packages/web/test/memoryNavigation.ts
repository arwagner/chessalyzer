import type { Navigation } from "../src/navigation.tsx";

/** Navigation kept in memory, so a test can start anywhere and see where the site sent the editor. */
export function memoryNavigation(start = "/"): Navigation & {
	readonly history: string[];
} {
	const history = [start];
	const listeners = new Set<() => void>();
	return {
		history,
		current: () => history[history.length - 1] ?? "/",
		push(href) {
			history.push(href);
			for (const listener of listeners) listener();
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
}
