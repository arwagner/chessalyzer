// @vitest-environment jsdom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import type { FetchFn } from "../src/http.ts";
import { exemplarHref, suiteHref, workspaceHref } from "../src/routes.ts";
import { Site } from "../src/Site.tsx";
import type { StoredCheck } from "../src/suitesClient.ts";
import {
	type FakeSuites,
	failingOn,
	fakeSuitesServer,
} from "./fakeSuitesServer.ts";
import { memoryNavigation } from "./memoryNavigation.ts";

afterEach(cleanup);

// Black's rook on f8 shields the king, and can take a rook that comes to a8.
const BACK_RANK = "5rk1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";

function site(
	suites: FakeSuites,
	options: {
		readonly fetchFn?: FetchFn;
		readonly confirm?: (message: string) => boolean;
	} = {},
) {
	const navigation = memoryNavigation(exemplarHref("Tactics", BACK_RANK));
	render(
		<Site
			fetchFn={options.fetchFn ?? fakeSuitesServer(suites)}
			navigation={navigation}
			confirm={options.confirm ?? (() => true)}
		/>,
	);
	return navigation;
}

function tactics(checks: StoredCheck[] = []): FakeSuites {
	return new Map([
		["Tactics", [{ fen: BACK_RANK, description: "Back rank", checks }]],
	]);
}

function square(name: string): HTMLElement {
	return screen.getByRole("button", { name: new RegExp(`^${name}\\b`) });
}

function move(from: string, to: string): void {
	fireEvent.click(square(from));
	fireEvent.click(square(to));
}

async function loaded(): Promise<void> {
	await screen.findByRole("heading", { level: 1, name: "Exemplar" });
}

function checks(): (string | null)[] {
	const list = screen.queryByRole("list", { name: "Checks" });
	return list === null
		? []
		: within(list)
				.getAllByRole("listitem")
				.map((li) => li.querySelector(".check-text")?.textContent ?? null);
}

function add(): void {
	fireEvent.click(screen.getByRole("button", { name: "Add check" }));
}

describe("exemplar page", () => {
	test("shows the suite it belongs to, its description, and that it has no checks yet", async () => {
		site(tactics());
		await loaded();
		expect(
			screen.getByRole("link", { name: "Tactics" }).getAttribute("href"),
		).toBe(suiteHref("Tactics"));
		expect(screen.getByRole("button", { name: "Back rank" })).toBeTruthy();
		expect(screen.getByText("No checks yet.")).toBeTruthy();
		expect(
			screen.getByRole("link", { name: "Suites" }).getAttribute("aria-current"),
		).toBe("page");
		expect(
			screen
				.getByRole("link", { name: "Open in workspace" })
				.getAttribute("href"),
		).toBe(workspaceHref(BACK_RANK));
	});

	test("adds a variation played on the board, for every iteration by default", async () => {
		const suites = tactics();
		site(suites);
		await loaded();

		move("a1", "a8");
		move("f8", "a8");
		expect(screen.getByLabelText("Line").textContent).toBe("Ra8 Rxa8");
		add();

		expect(await screen.findByText("Ra8 Rxa8 · every iteration")).toBeTruthy();
		expect(suites.get("Tactics")?.[0]?.checks).toEqual([
			{
				id: expect.any(Number),
				kind: "variation",
				moves: ["Ra8", "Rxa8"],
				iterations: "every",
			},
		]);
		expect(screen.getByLabelText("Line").textContent).toBe("");
	});

	test("Back undoes the last move and Reset clears the line", async () => {
		site(tactics());
		await loaded();

		move("a1", "a8");
		move("f8", "a8");
		fireEvent.click(screen.getByRole("button", { name: "Back" }));
		expect(screen.getByLabelText("Line").textContent).toBe("Ra8");
		fireEvent.click(screen.getByRole("button", { name: "Reset" }));
		expect(screen.getByLabelText("Line").textContent).toBe("");
		expect(screen.getByRole("button", { name: "Add check" })).toHaveProperty(
			"disabled",
			true,
		);
	});

	test("a chosen-move check takes one move, for the iterations picked", async () => {
		const suites = tactics();
		site(suites);
		await loaded();

		fireEvent.click(screen.getByRole("radio", { name: "Chosen move" }));
		move("a1", "a8");
		// The board stops taking moves once the chosen move is in.
		expect(screen.queryByRole("button", { name: /^f8\b/ })).toBeNull();
		fireEvent.change(screen.getByLabelText("Iterations"), {
			target: { value: "depth" },
		});
		fireEvent.change(screen.getByLabelText("Depth"), {
			target: { value: "3" },
		});
		add();

		expect(
			await screen.findByText("chooses Ra8 · depth 3 iteration"),
		).toBeTruthy();
		expect(suites.get("Tactics")?.[0]?.checks[0]).toMatchObject({
			kind: "chosen-move",
			move: "Ra8",
			iterations: { depth: 3 },
		});
	});

	test("switching to a chosen move keeps only the first move of the line", async () => {
		site(tactics());
		await loaded();

		move("a1", "a8");
		move("f8", "a8");
		fireEvent.click(screen.getByRole("radio", { name: "Chosen move" }));
		expect(screen.getByLabelText("Line").textContent).toBe("Ra8");
	});

	test("a check the server refuses stays in the form, with the reason", async () => {
		const suites = tactics();
		const fetchFn = failingOn(
			fakeSuitesServer(suites),
			(url, method) => method === "POST" && url.endsWith("/checks"),
			"the exemplar already has that check",
		);
		site(suites, { fetchFn });
		await loaded();

		move("a1", "a8");
		add();

		expect((await screen.findByRole("alert")).textContent).toBe(
			"the exemplar already has that check",
		);
		expect(screen.getByLabelText("Line").textContent).toBe("Ra8");
	});

	test("lists the checks and deletes one", async () => {
		const suites = tactics([
			{ id: 1, kind: "chosen-move", move: "Ra8", iterations: "every" },
			{ id: 2, kind: "variation", moves: ["Ra8"], iterations: "last" },
		]);
		site(suites);
		await loaded();

		expect(checks()).toEqual([
			"chooses Ra8 · every iteration",
			"Ra8 · last iteration",
		]);
		fireEvent.click(
			screen.getByRole("button", {
				name: "Delete check: chooses Ra8 · every iteration",
			}),
		);

		await screen.findByRole("button", {
			name: "Delete check: Ra8 · last iteration",
		});
		expect(checks()).toEqual(["Ra8 · last iteration"]);
		expect(suites.get("Tactics")?.[0]?.checks.map((c) => c.id)).toEqual([2]);
	});

	test("removing the exemplar asks first when it has checks, then goes back to the suite", async () => {
		const suites = tactics([
			{ id: 1, kind: "chosen-move", move: "Ra8", iterations: "every" },
		]);
		const asked: string[] = [];
		const navigation = site(suites, {
			confirm: (message) => {
				asked.push(message);
				return true;
			},
		});
		await loaded();

		fireEvent.click(screen.getByRole("button", { name: "Remove exemplar" }));

		expect(await screen.findByText(/No exemplars yet/)).toBeTruthy();
		expect(asked).toEqual(["Remove this exemplar and its 1 check?"]);
		expect(navigation.current()).toBe(suiteHref("Tactics"));
	});

	test("an exemplar that is not in the suite says so", async () => {
		site(new Map([["Tactics", []]]));
		expect((await screen.findByRole("alert")).textContent).toBe(
			"that position is not in Tactics",
		);
	});
});
