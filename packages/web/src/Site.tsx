import { useSyncExternalStore } from "react";
import { App, START_FEN } from "./App.tsx";
import { EnginePage } from "./EnginePage.tsx";
import { EnginesPage } from "./EnginesPage.tsx";
import { ExemplarPage } from "./ExemplarPage.tsx";
import type { FetchFn } from "./http.ts";
import { Link, type Navigation, NavigationContext } from "./navigation.tsx";
import { PatternPage } from "./PatternPage.tsx";
import {
	ENGINES_HREF,
	parseRoute,
	type Route,
	SUITES_HREF,
	workspaceHref,
} from "./routes.ts";
import { SuitePage } from "./SuitePage.tsx";
import { SuitesPage } from "./SuitesPage.tsx";

export type SiteProps = {
	readonly fetchFn: FetchFn;
	readonly navigation: Navigation;
	/** Asks the editor yes or no, as `window.confirm` does; passed in so tests can answer. */
	readonly confirm: (message: string) => boolean;
};

export function Site({ fetchFn, navigation, confirm }: SiteProps) {
	const href = useSyncExternalStore(navigation.subscribe, navigation.current);
	const route = parseRoute(href);
	return (
		<NavigationContext value={navigation}>
			<Masthead route={route} />
			{route.page === "workspace" ? (
				// Keyed by the address, so opening another exemplar starts the workspace afresh on it.
				<App key={href} fetchFn={fetchFn} initialFen={route.fen ?? START_FEN} />
			) : route.page === "engines" ? (
				<EnginesPage fetchFn={fetchFn} confirm={confirm} />
			) : route.page === "engine" ? (
				<EnginePage
					key={route.name}
					name={route.name}
					fetchFn={fetchFn}
					confirm={confirm}
				/>
			) : route.page === "pattern" ? (
				<PatternPage
					key={href}
					engine={route.engine}
					name={route.name}
					fetchFn={fetchFn}
				/>
			) : route.page === "suites" ? (
				<SuitesPage fetchFn={fetchFn} confirm={confirm} />
			) : route.page === "exemplar" ? (
				<ExemplarPage
					key={href}
					suite={route.suite}
					number={route.number}
					fetchFn={fetchFn}
					confirm={confirm}
				/>
			) : route.page === "suite" ? (
				<SuitePage
					key={route.name}
					name={route.name}
					fetchFn={fetchFn}
					confirm={confirm}
				/>
			) : (
				<main className="page">
					<h1>Page not found</h1>
					<p>
						There is nothing at this address. Go to the{" "}
						<Link href={workspaceHref()}>Workspace</Link>.
					</p>
				</main>
			)}
		</NavigationContext>
	);
}

function Masthead({ route }: { readonly route: Route }) {
	const current = (here: boolean) => (here ? ("page" as const) : undefined);
	return (
		<header className="masthead">
			<div className="masthead-inner">
				<Link className="brand" href={workspaceHref()}>
					<span className="brand-mark" aria-hidden="true" />
					chessalyzer
				</Link>
				<nav aria-label="Site">
					<Link
						href={workspaceHref()}
						aria-current={current(route.page === "workspace")}
					>
						Workspace
					</Link>
					<Link
						href={SUITES_HREF}
						aria-current={current(
							route.page === "suites" ||
								route.page === "suite" ||
								route.page === "exemplar",
						)}
					>
						Suites
					</Link>
					<Link
						href={ENGINES_HREF}
						aria-current={current(
							route.page === "engines" ||
								route.page === "engine" ||
								route.page === "pattern",
						)}
					>
						Engines
					</Link>
				</nav>
				{route.page === "workspace" && (
					<nav aria-label="Workspace sections" className="sections">
						<a href="#position">Position</a>
						<a href="#setup">Setup</a>
						<a href="#analysis">Analysis</a>
					</nav>
				)}
			</div>
		</header>
	);
}
