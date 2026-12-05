// @vitest-environment jsdom
import {
	type Analysis,
	analyze,
	deepestFinished,
	parsePosition,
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

afterEach(cleanup);

const MATE_IN_ONE = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";

function analyzed(fen: string): Analysis {
	const parsed = parsePosition(fen);
	if (!parsed.ok) throw new Error(parsed.error);
	// random's analysis is one ply deep, so the stub answers with minimax's to give the tree nodes to expand.
	// The fake clock moves on 1 ms a reading, so 500 ms buys minimax a finished depth 2 iteration here, then
	// an unfinished depth 3 one.
	let now = 0;
	return analyze(
		parsed.position,
		{ algorithm: "minimax", budgetMs: 500, seed: 0 },
		{ clock: () => now++ },
	);
}

function respond(status: number, body: unknown): FetchFn {
	return async () =>
		new Response(JSON.stringify(body), {
			status,
			headers: { "content-type": "application/json" },
		});
}

function board(): HTMLElement {
	return screen.getByRole("figure", { name: "Board" });
}

function rowOf(move: string): HTMLElement {
	const li = screen.getByRole("button", { name: move }).closest("li");
	if (li === null) throw new Error(`no row for ${move}`);
	return li;
}

async function submitAnalysis(
	fetchFn: FetchFn,
	fen = MATE_IN_ONE,
): Promise<void> {
	render(<App fetchFn={fetchFn} />);
	fireEvent.change(screen.getByLabelText("FEN"), { target: { value: fen } });
	fireEvent.click(screen.getByRole("button", { name: "Analyze" }));
	await screen.findByRole("list", { name: "Variations" });
}

describe("App", () => {
	test("starts on the start position with every control the form needs", () => {
		render(<App fetchFn={respond(500, {})} />);

		expect(screen.getByLabelText("FEN")).toHaveProperty("value", START_FEN);
		expect(board().dataset.fen).toBe(START_FEN);
		const algorithms = within(screen.getByLabelText("Algorithm")).getAllByRole(
			"option",
		);
		expect(algorithms.map((o) => o.textContent)).toEqual(["random"]);
		const budget = screen.getByLabelText("Budget (ms)");
		expect(
			within(budget)
				.getAllByRole("option")
				.map((o) => o.textContent),
		).toEqual(["100", "250", "500", "1000", "2000", "5000"]);
		expect(budget).toHaveProperty("value", "500");
		expect(screen.getByLabelText("Seed")).toBeTruthy();
	});

	test("labels the side to move as the position preview changes", () => {
		render(<App fetchFn={respond(500, {})} />);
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

	test("sends the form's values to the analyze client", async () => {
		const bodies: unknown[] = [];
		const fetchFn: FetchFn = async (url, init) => {
			// The suite picker asks for the suites too; only the analysis request matters here.
			if (url === "/api/analyze") {
				bodies.push({ url, body: JSON.parse(init.body ?? "") });
			}
			return respond(200, { ...analyzed(MATE_IN_ONE), seed: 9 })(url, init);
		};
		render(<App fetchFn={fetchFn} />);
		fireEvent.change(screen.getByLabelText("FEN"), {
			target: { value: MATE_IN_ONE },
		});
		fireEvent.change(screen.getByLabelText("Budget (ms)"), {
			target: { value: "2000" },
		});
		fireEvent.change(screen.getByLabelText("Seed"), { target: { value: "9" } });
		fireEvent.click(screen.getByRole("button", { name: "Analyze" }));
		await screen.findByRole("list", { name: "Variations" });

		expect(bodies).toEqual([
			{
				url: "/api/analyze",
				body: {
					fen: MATE_IN_ONE,
					algorithm: "random",
					budgetMs: 2000,
					seed: 9,
				},
			},
		]);
	});

	test("expanding a node and clicking its child shows the child's position on the board", async () => {
		const analysis = analyzed(MATE_IN_ONE);
		await submitAnalysis(respond(200, { ...analysis, seed: 1 }));
		expect(board().dataset.fen).toBe(MATE_IN_ONE);

		const first = deepestFinished(analysis).root.children[0];
		const grandchild = first?.children[0];
		if (!first?.move || !grandchild?.move)
			throw new Error("analysis too shallow");
		expect(screen.queryByRole("button", { name: grandchild.move })).toBeNull();

		fireEvent.click(
			screen.getByRole("button", { name: `Expand ${first.move}` }),
		);
		fireEvent.click(screen.getByRole("button", { name: grandchild.move }));

		expect(board().dataset.fen).toBe(grandchild.fen);
		expect(within(board()).getByText(grandchild.fen)).toBeTruthy();
		expect(grandchild.fen).not.toBe(MATE_IN_ONE);
	});

	test("highlights the chosen move's row and only that row among its siblings", async () => {
		const analysis = analyzed(MATE_IN_ONE);
		await submitAnalysis(respond(200, { ...analysis, seed: 1 }));

		expect(analysis.chosenMove).toBe("Ra8#");
		expect(rowOf("Ra8#").classList.contains("chosen")).toBe(true);
		const others = deepestFinished(analysis).root.children.filter(
			(c) => c.move !== "Ra8#",
		);
		expect(others.length).toBeGreaterThan(0);
		for (const c of others) {
			expect(rowOf(c.move ?? "").classList.contains("chosen")).toBe(false);
		}
	});

	test("shows the chosen move, evaluation, analysis depth and seed of the analysis", async () => {
		const analysis = analyzed(MATE_IN_ONE);
		await submitAnalysis(respond(200, { ...analysis, seed: 4321 }));

		const summary = screen.getByRole("region", { name: "Summary" });
		for (const [label, value] of [
			["Chosen move", "Ra8#"],
			["Evaluation", `${analysis.evaluation} cp`],
			["Analysis depth", "2"],
			["Seed", "4321"],
		] as const) {
			expect(
				within(summary).getByText(label).nextElementSibling?.textContent,
			).toBe(value);
		}
	});

	test("opens on the deepest finished iteration and lists every iteration, the unfinished one marked", async () => {
		const analysis = analyzed(MATE_IN_ONE);
		await submitAnalysis(respond(200, { ...analysis, seed: 1 }));

		const picker = screen.getByLabelText("Iteration");
		expect(
			within(picker)
				.getAllByRole("option")
				.map((o) => o.textContent),
		).toEqual(["Depth 0", "Depth 1", "Depth 2", "Depth 3 (unfinished)"]);
		expect(
			(
				within(picker).getByRole("option", {
					selected: true,
				}) as HTMLOptionElement
			).textContent,
		).toBe("Depth 2");
	});

	test("picking another iteration shows its tree from its root", async () => {
		const analysis = analyzed(MATE_IN_ONE);
		await submitAnalysis(respond(200, { ...analysis, seed: 1 }));
		const first = deepestFinished(analysis).root.children[0];
		if (!first?.move) throw new Error("analysis too shallow");
		fireEvent.click(screen.getByRole("button", { name: first.move }));
		expect(board().dataset.fen).not.toBe(MATE_IN_ONE);

		fireEvent.change(screen.getByLabelText("Iteration"), {
			target: { value: "3" },
		});

		expect(board().dataset.fen).toBe(MATE_IN_ONE);
		// The cut-off iteration's root was never finished, so it has no evaluation to show.
		expect(within(rowOf("start")).getByText("–")).toBeTruthy();
		// The summary still answers from the deepest finished iteration.
		const summary = screen.getByRole("region", { name: "Summary" });
		expect(within(summary).getByText("Ra8#")).toBeTruthy();
	});

	test("shows the server's message when it rejects the analysis with a 400", async () => {
		render(<App fetchFn={respond(400, { error: "invalid FEN: nonsense" })} />);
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
		render(
			<App fetchFn={() => Promise.reject(new TypeError("fetch failed"))} />,
		);
		fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

		expect((await screen.findByRole("alert")).textContent).toBe("fetch failed");
	});

	test("dragging a piece on the board edits the FEN field", () => {
		render(<App fetchFn={respond(500, {})} />);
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
		render(<App fetchFn={respond(500, {})} />);
		fireEvent.click(screen.getByRole("button", { name: "Clear" }));
		expect(screen.getByLabelText("FEN")).toHaveProperty(
			"value",
			"8/8/8/8/8/8/8/8 w - - 0 1",
		);
	});
});
