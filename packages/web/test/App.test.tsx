// @vitest-environment jsdom
import {
	type Analysis,
	analyze,
	type Engine,
	MINIMAX,
	parsePosition,
	stateAfter,
} from "@chessalyzer/core";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { App, START_FEN } from "../src/App.tsx";
import type { FetchFn } from "../src/http.ts";
import { NavigationContext } from "../src/navigation.tsx";
import { memoryNavigation } from "./memoryNavigation.ts";

afterEach(cleanup);

const MATE_IN_ONE = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";
const EMPTY: Engine = { rules: [], patterns: [], knowledgeSources: [] };

const ENGINES = [
	{ name: "ab", componentCount: 0 },
	{ name: "minimax", componentCount: MINIMAX.rules.length },
];

function analyzed(fen: string, engine: Engine = MINIMAX): Analysis {
	const parsed = parsePosition(fen);
	if (!parsed.ok) throw new Error(parsed.error);
	return analyze(parsed.position, engine, 1000, { clock: () => 0 });
}

function json(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
}

/** Lists `engines`, no suites, and answers an analysis with `analysis`, recording each analysis request. */
function server(
	analysis: (body: Record<string, unknown>) => Response = (body) =>
		json(200, { ...analyzed(String(body.fen)), engine: MINIMAX }),
	engines: readonly unknown[] = ENGINES,
): { fetchFn: FetchFn; bodies: unknown[] } {
	const bodies: unknown[] = [];
	const fetchFn: FetchFn = async (url, init) => {
		if (url === "/api/engines") return json(200, { engines });
		if (url === "/api/suites") return json(200, { suites: [] });
		const body = JSON.parse(init.body ?? "{}");
		bodies.push(body);
		return analysis(body);
	};
	return { fetchFn, bodies };
}

function workspace(fetchFn: FetchFn): void {
	render(
		<NavigationContext value={memoryNavigation("/")}>
			<App fetchFn={fetchFn} />
		</NavigationContext>,
	);
}

function board(): HTMLElement {
	return screen.getByRole("figure", { name: "Board" });
}

function rowOf(move: string): HTMLElement {
	const li = screen.getByRole("button", { name: move }).closest("li");
	if (li === null) throw new Error(`no row for ${move}`);
	return li;
}

async function engineChosen(name = "minimax"): Promise<void> {
	await screen.findByRole("option", { name });
	expect(screen.getByLabelText("Engine")).toHaveProperty("value", name);
}

async function submitAnalysis(
	fetchFn: FetchFn,
	fen = MATE_IN_ONE,
): Promise<void> {
	workspace(fetchFn);
	await engineChosen();
	fireEvent.change(screen.getByLabelText("FEN"), { target: { value: fen } });
	fireEvent.click(screen.getByRole("button", { name: "Analyze" }));
	await screen.findByRole("list", { name: "Variations" });
}

describe("App", () => {
	test("starts on the start position, with the engines to pick from, minimax first", async () => {
		workspace(server().fetchFn);
		await engineChosen();

		expect(screen.getByLabelText("FEN")).toHaveProperty("value", START_FEN);
		expect(board().dataset.fen).toBe(START_FEN);
		expect(
			within(screen.getByLabelText("Engine"))
				.getAllByRole("option")
				.map((o) => o.textContent),
		).toEqual(["ab", "minimax"]);
		const budget = screen.getByLabelText("Budget (ms)");
		expect(
			within(budget)
				.getAllByRole("option")
				.map((o) => o.textContent),
		).toEqual(["100", "250", "500", "1000", "2000", "5000"]);
		expect(budget).toHaveProperty("value", "500");
		expect(screen.queryByLabelText("Seed")).toBeNull();
	});

	test("with no engines, it says to make one and cannot analyze", async () => {
		workspace(server(undefined, []).fetchFn);
		const link = await screen.findByRole("link", { name: "Make an engine" });
		expect(link.getAttribute("href")).toBe("/engines");
		expect(screen.getByRole("button", { name: "Analyze" })).toHaveProperty(
			"disabled",
			true,
		);
	});

	test("labels the side to move as the position preview changes", () => {
		workspace(server().fetchFn);
		// The caption's label, not the editor's switch beneath the board.
		const caption = { selector: ".side" };
		expect(within(board()).getByText("White to move", caption)).toBeTruthy();
		fireEvent.change(screen.getByLabelText("FEN"), {
			target: { value: START_FEN.replace(" w ", " b ") },
		});
		expect(within(board()).getByText("Black to move", caption)).toBeTruthy();
		fireEvent.change(screen.getByLabelText("FEN"), { target: { value: "?" } });
		expect(within(board()).queryByText(/to move/, caption)).toBeNull();
	});

	test("sends the position, the engine picked and the budget", async () => {
		const { fetchFn, bodies } = server();
		workspace(fetchFn);
		await engineChosen();
		fireEvent.change(screen.getByLabelText("FEN"), {
			target: { value: MATE_IN_ONE },
		});
		fireEvent.change(screen.getByLabelText("Engine"), {
			target: { value: "ab" },
		});
		fireEvent.change(screen.getByLabelText("Budget (ms)"), {
			target: { value: "2000" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Analyze" }));
		await screen.findByRole("list", { name: "Variations" });

		expect(bodies).toEqual([
			{ fen: MATE_IN_ONE, engine: "ab", budgetMs: 2000 },
		]);
	});

	test("shows the chosen move, evaluation, analysis depth and visited nodes", async () => {
		await submitAnalysis(server().fetchFn);

		const summary = screen.getByRole("region", { name: "Summary" });
		const value = (label: string) =>
			within(summary).getByText(label).nextElementSibling?.textContent;
		expect(value("Chosen move")).toBe("Ra8#");
		expect(value("Evaluation")).toBe("99999 cp");
		expect(value("Analysis depth")).toBe("3");
		expect(Number(value("Visited nodes"))).toBeGreaterThan(100);
		expect(rowOf("Ra8#").classList.contains("chosen")).toBe(true);
	});

	test("opens on the last iteration, the one no rule matched", async () => {
		const analysis = analyzed(MATE_IN_ONE);
		await submitAnalysis(server().fetchFn);

		const count = analysis.iterations.length;
		expect(
			screen.getByLabelText(`Iteration ${count} of ${count}`),
		).toHaveProperty("value", String(count));
		expect(
			screen.getByText("No rule matched at the root, so the analysis is done."),
		).toBeTruthy();
	});

	test("stepping back through iterations shows the tree as each left it, with the rule that matched", async () => {
		const analysis = analyzed(MATE_IN_ONE);
		await submitAnalysis(server().fetchFn);

		fireEvent.click(screen.getByRole("button", { name: "First iteration" }));
		expect(
			screen.getByText(
				"Before the first iteration: the root is the current node.",
			),
		).toBeTruthy();
		expect(
			screen.getAllByRole("button", { name: /^(start|R|K|[a-h])/ }),
		).toHaveLength(1);

		fireEvent.click(screen.getByRole("button", { name: "Next iteration" }));
		expect(
			screen.getByText(
				"Rule 1 matched at the root: is the root, depth is unset → set depth to 3",
			),
		).toBeTruthy();

		// Set the depth, expand the root, then go to its first child: now the current node.
		fireEvent.change(screen.getByLabelText(/^Iteration/), {
			target: { value: "3" },
		});
		const state = stateAfter(analysis, 3);
		const first = analysis.root.children[0];
		expect(state.current).toBe(first?.id);
		expect(board().dataset.fen).toBe(first?.fen);
		expect(rowOf(first?.move ?? "").classList.contains("current")).toBe(true);
	});

	test("an analysis the budget ran out on says so", async () => {
		await submitAnalysis(
			server(() =>
				json(200, {
					...analyzed(MATE_IN_ONE, EMPTY),
					finished: false,
					engine: EMPTY,
				}),
			).fetchFn,
		);
		expect(
			screen.getByText("Unfinished: the analysis budget ran out."),
		).toBeTruthy();
	});

	test("clicking a node shows its position on the board", async () => {
		const analysis = analyzed(MATE_IN_ONE);
		await submitAnalysis(server().fetchFn);
		const first = analysis.root.children[0];
		const grandchild = first?.children[0];
		if (!first?.move || !grandchild?.move) throw new Error("too shallow");

		fireEvent.click(
			screen.getByRole("button", { name: `Expand ${first.move}` }),
		);
		fireEvent.click(
			screen.getAllByRole("button", {
				name: grandchild.move,
			})[0] as HTMLElement,
		);

		expect(board().dataset.fen).toBe(grandchild.fen);
	});

	test("shows the server's message when it rejects the analysis with a 400", async () => {
		workspace(
			server(() => json(400, { error: "invalid FEN: nonsense" })).fetchFn,
		);
		await engineChosen();
		fireEvent.change(screen.getByLabelText("FEN"), {
			target: { value: "nonsense" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

		expect((await screen.findByRole("alert")).textContent).toBe(
			"invalid FEN: nonsense",
		);
		expect(screen.queryByRole("list", { name: "Variations" })).toBeNull();
	});

	test("shows a network failure next to the form", async () => {
		workspace(
			server(() => {
				throw new TypeError("fetch failed");
			}).fetchFn,
		);
		await engineChosen();
		fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

		expect((await screen.findByRole("alert")).textContent).toBe("fetch failed");
	});

	test("dragging a piece on the board edits the FEN field", () => {
		workspace(server().fetchFn);
		const target = board().querySelector('[data-square="f3"]');
		const source = board().querySelector('[data-square="g1"]');
		if (target === null || source === null) throw new Error("no squares");
		const original = document.elementFromPoint;
		document.elementFromPoint = () => target;
		try {
			fireEvent.pointerDown(source, { button: 0 });
			fireEvent.pointerUp(window);
		} finally {
			document.elementFromPoint = original;
		}
		const edited = "rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 0 1";
		expect(screen.getByLabelText("FEN")).toHaveProperty("value", edited);
		expect(board().dataset.fen).toBe(edited);
	});

	test("Clear on the board empties the FEN field's pieces", () => {
		workspace(server().fetchFn);
		fireEvent.click(screen.getByRole("button", { name: "Clear" }));
		expect(screen.getByLabelText("FEN")).toHaveProperty(
			"value",
			"8/8/8/8/8/8/8/8 w - - 0 1",
		);
	});
});
