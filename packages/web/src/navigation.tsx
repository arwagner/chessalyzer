import {
	type AnchorHTMLAttributes,
	createContext,
	type MouseEvent,
	use,
} from "react";

/** Where the editor is in the site, passed in so tests can navigate without a browser's history. */
export type Navigation = {
	/** The path and query, as `location.pathname + location.search` gives. */
	readonly current: () => string;
	readonly push: (href: string) => void;
	/** Calls `listener` whenever `current` changes; returns how to stop. */
	readonly subscribe: (listener: () => void) => () => void;
};

export function browserNavigation(win: Window): Navigation {
	const listeners = new Set<() => void>();
	const notify = () => {
		for (const listener of listeners) listener();
	};
	win.addEventListener("popstate", notify);
	return {
		current: () => win.location.pathname + win.location.search,
		push(href) {
			win.history.pushState(null, "", href);
			win.scrollTo(0, 0);
			notify();
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
}

export const NavigationContext = createContext<Navigation | null>(null);

export function useNavigation(): Navigation {
	const navigation = use(NavigationContext);
	if (navigation === null) throw new Error("no Navigation provided");
	return navigation;
}

/** A link inside the site: navigates in place, but leaves new-tab and other modified clicks to the browser. */
export function Link({
	href,
	...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { readonly href: string }) {
	const navigation = useNavigation();
	function follow(event: MouseEvent<HTMLAnchorElement>): void {
		if (
			event.button !== 0 ||
			event.metaKey ||
			event.ctrlKey ||
			event.shiftKey ||
			event.altKey
		) {
			return;
		}
		event.preventDefault();
		navigation.push(href);
	}
	return <a href={href} onClick={follow} {...rest} />;
}
