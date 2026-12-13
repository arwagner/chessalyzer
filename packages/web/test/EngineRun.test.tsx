// @vitest-environment jsdom
import { analyze, type Engine, parsePosition } from "@chessalyzer/core";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import type { FetchFn } from "../src/http.ts";
import { engineHref } from "../src/routes.ts";
import { Site } from "../src/Site.tsx";
import {
	EMPTY,
	type FakeEngines,
	fakeEnginesServer,
	rulesOnly,
} from "./fakeEnginesServer.ts";
import { type FakeSuites, fakeSuitesServer } from "./fakeSuitesServer.ts";
import { memoryNavigation } from "./memoryNavigation.ts";

afterEach(cleanup);

// White's rook on h7 can take Black's undefended rook on a7.
const FEN = "3k4/r6R/8/8/8/8/3K4/8 w - - 0 1";

/** One move deep: expand the root, evaluate each move statically, choose the best. */
const GREEDY: Engine = rulesOnly([
	{
		kind: "rule",
		prerequisites: [{ kind: "is-root" }, { kind: "no-children" }],
		actions: [{ kind: "expand" }, { kind: "go-to-first-unevaluated-child" }],
	},
	{
		kind: "rule",
		prerequisites: [{ kind: "not-evaluated" }, { kind: "no-children" }],
		actions: [
			{ kind: "evaluate-statically" },
			{ kind: "go-to-parent" },
			{ kind: "go-to-first-unevaluated-child" },
		],
	},
	{
		kind: "rule",
		prerequisites: [{ kind: "is-root" }, { kind: "chosen-move-not-set" }],
		actions: [{ kind: "choose-best-child" }],
	},
]);

function suites(): FakeSuites {
	return new Map([
		[
			"test",
			[
				{
					number: 1,
					fen: FEN,
					description: null,
					checks: [
						{ id: 1, kind: "variation", moves: ["Rxa7"] },
						{ id: 2, kind: "chosen-move", move: "Rxa7" },
					],
				},
				{ number: 2, fen: FEN, description: null, checks: [] },
			],
		],
	]);
}

/** Engines, suites, and analyses run by core with a stopped clock, as the server would with time to spare. */
function server(engines: FakeEngines, held: FakeSuites): FetchFn {
	const toEngines = fakeEnginesServer(engines);
	const toSuites = fakeSuitesServer(held);
	return async (url, init) => {
		if (url.startsWith("/api/engines")) return toEngines(url, init);
		if (url.startsWith("/api/suites")) return toSuites(url, init);
		const body = JSON.parse(init.body ?? "{}");
		const components = engines.get(body.engine) ?? EMPTY;
		const parsed = parsePosition(body.fen);
		if (!parsed.ok) throw new Error(parsed.error);
		const analysis = analyze(parsed.position, components, body.budgetMs, {
			clock: () => 0,
		});
		return new Response(JSON.stringify({ ...analysis, engine: components }), {
			status: 200,
		});
	};
}

async function enginePage(components: Engine = GREEDY): Promise<FakeEngines> {
	const engines: FakeEngines = new Map([["greedy", components]]);
	render(
		<Site
			fetchFn={server(engines, suites())}
			navigation={memoryNavigation(engineHref("greedy"))}
			confirm={() => true}
		/>,
	);
	await screen.findByRole("heading", { name: "Step through" });
	return engines;
}

function button(name: string | RegExp): HTMLElement {
	return screen.getByRole("button", { name });
}

function ruleRow(n: number): HTMLElement {
	const row = within(screen.getByRole("list", { name: "Rules" })).getAllByRole(
		"listitem",
	)[n - 1];
	if (row === undefined) throw new Error(`no rule ${n}`);
	return row;
}

async function loadExemplar(): Promise<void> {
	await screen.findByRole("option", { name: "test" });
	fireEvent.change(screen.getByLabelText("Suite"), {
		target: { value: "test" },
	});
	await screen.findByRole("option", { name: "1" });
	fireEvent.click(button("Load exemplar"));
}

describe("stepping through", () => {
	test("each Step runs one iteration, marking the rule that matched and the one that matches next", async () => {
		await enginePage();
		await loadExemplar();
		expect(screen.getByLabelText("Position FEN")).toHaveProperty("value", FEN);

		fireEvent.click(button("Step"));

		expect(
			screen.getByText(
				/^Iteration 1: Rule 1 matched at the root: is the root, has no children/,
			),
		).toBeTruthy();
		expect(within(ruleRow(1)).getByText("Matched last")).toBeTruthy();
		expect(within(ruleRow(2)).getByText("Matches next")).toBeTruthy();
		// The rules hold still while stepping.
		expect(button("Edit rule 1")).toHaveProperty("disabled", true);
		expect(button("Add rule")).toHaveProperty("disabled", true);

		fireEvent.click(button("Back one iteration"));
		expect(
			screen.getByText(
				"Iteration 0: Before the first iteration: the root is the current node.",
			),
		).toBeTruthy();
		expect(within(ruleRow(1)).getByText("Matches next")).toBeTruthy();
	});

	test("Run goes to the end, where the exemplar's checks pass", async () => {
		await enginePage();
		await loadExemplar();
		fireEvent.click(button("Run to the end"));

		expect(
			screen.getByText(
				/No rule matched at the root, so the analysis is done\.$/,
			),
		).toBeTruthy();
		const checks = screen.getByRole("list", { name: "Checks" });
		expect(
			within(checks)
				.getAllByRole("listitem")
				.map((li) => li.textContent),
		).toEqual(["✓ Rxa7", "✓ chooses Rxa7"]);
		expect(button("Step")).toHaveProperty("disabled", true);
	});

	test("checks fail as of a step before the engine has got there", async () => {
		await enginePage();
		await loadExemplar();
		fireEvent.click(button("Step"));
		const checks = screen.getByRole("list", { name: "Checks" });
		expect(
			within(checks)
				.getAllByRole("listitem")
				.map((li) => li.textContent),
		).toEqual(["✓ Rxa7", "✗ chooses Rxa7"]);
	});

	test("Stop stepping lets the rules be edited again", async () => {
		await enginePage();
		fireEvent.click(button("Step"));
		fireEvent.click(button("Stop stepping"));
		expect(button("Edit rule 1")).toHaveProperty("disabled", false);
		expect(screen.queryByText("Matched last")).toBeNull();
	});

	test("a position that cannot be read says why", async () => {
		await enginePage();
		fireEvent.change(screen.getByLabelText("Position FEN"), {
			target: { value: "nonsense" },
		});
		fireEvent.click(button("Step"));
		expect((await screen.findByRole("alert")).textContent).toMatch(/FEN/);
		expect(button("Edit rule 1")).toHaveProperty("disabled", false);
	});
});

describe("running on suites", () => {
	async function runOnTest(): Promise<HTMLElement> {
		fireEvent.click(await screen.findByRole("checkbox", { name: /test/ }));
		fireEvent.click(button("Run"));
		return screen.findByRole("region", { name: "Results for test" });
	}

	test("runs the engine over every exemplar of the suites picked, checking each", async () => {
		await enginePage();
		const results = await runOnTest();

		expect(
			await within(results).findByText(
				"1 of 1 exemplars passed · 2 of 2 checks",
			),
		).toBeTruthy();
		const rows = within(results).getAllByRole("row").slice(1);
		expect(rows.map((r) => r.querySelectorAll("td")[1]?.textContent)).toEqual([
			"2 of 2",
			"no checks",
		]);
	});

	test("an engine that does nothing fails each check, saying which", async () => {
		await enginePage(EMPTY);
		const results = await runOnTest();
		await within(results).findByText("0 of 1 exemplars passed · 0 of 2 checks");
		expect(within(results).getByText("Rxa7; chooses Rxa7")).toBeTruthy();
	});

	test("results say when the rules have changed since the run", async () => {
		await enginePage();
		const results = await runOnTest();
		await within(results).findByText(/1 of 1 exemplars passed/);
		fireEvent.click(button("Delete rule 3"));
		expect(
			await screen.findByText("The rules have changed since this run."),
		).toBeTruthy();
	});

	test("Step through on a result loads that exemplar to step through", async () => {
		await enginePage();
		const results = await runOnTest();
		fireEvent.click(
			await within(results).findByRole("button", {
				name: "Step through test #1",
			}),
		);
		expect(screen.getByLabelText("Position FEN")).toHaveProperty("value", FEN);
		fireEvent.click(button("Run to the end"));
		expect(screen.getByRole("list", { name: "Checks" })).toBeTruthy();
	});
});
