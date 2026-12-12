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

const original = document.elementFromPoint;
afterEach(() => {
	cleanup();
	document.elementFromPoint = original;
});

// Black's rook on f8 shields the king, and can take a rook that comes to a8.
const BACK_RANK = "5rk1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";
// White's rook on h1 rather than a1.
const OTHER = "5rk1/5ppp/8/8/8/8/8/6KR w - - 0 1";
// White's rook moved up to a2.
const ROOK_UP = "5rk1/5ppp/8/8/8/8/R7/6K1 w - - 0 1";

function site(
	suites: FakeSuites,
	options: {
		readonly fetchFn?: FetchFn;
		readonly confirm?: (message: string) => boolean;
	} = {},
) {
	const navigation = memoryNavigation(exemplarHref("Tactics", 1));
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
		[
			"Tactics",
			[{ number: 1, fen: BACK_RANK, description: "Back rank", checks }],
		],
	]);
}

function square(name: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(`[data-square="${name}"]`);
	if (found === null) throw new Error(`no square ${name}`);
	return found;
}

/** Plays a move on a board that is taking moves: click the piece, then where it goes. */
function move(from: string, to: string): void {
	fireEvent.click(square(from));
	fireEvent.click(square(to));
}

/** Drags a piece on a board being set up, letting go over `target`. */
function drag(source: Element, target: Element): void {
	document.elementFromPoint = () => target;
	fireEvent.pointerDown(source, { button: 0 });
	fireEvent.pointerUp(window);
}

async function loaded(): Promise<void> {
	await screen.findByRole("heading", { level: 1, name: "Exemplar 1" });
}

function checks(): (string | null)[] {
	const list = screen.queryByRole("list", { name: "Checks" });
	return list === null
		? []
		: within(list)
				.getAllByRole("listitem")
				.map((li) => li.querySelector(".check-text")?.textContent ?? null);
}

function button(name: string | RegExp): HTMLElement {
	return screen.getByRole("button", { name });
}

function status(): string | null {
	return screen.getByRole("status").textContent;
}

describe("exemplar page", () => {
	test("shows the suite it belongs to, its description, and that it has no checks yet", async () => {
		site(tactics());
		await loaded();
		expect(
			screen.getByRole("link", { name: "Tactics" }).getAttribute("href"),
		).toBe(suiteHref("Tactics"));
		expect(
			screen.getByRole("link", { name: "Suites" }).getAttribute("aria-current"),
		).toBe("page");
		expect(button("Back rank")).toBeTruthy();
		expect(screen.getByText("No checks yet.")).toBeTruthy();
		expect(
			screen
				.getByRole("link", { name: "Open in workspace" })
				.getAttribute("href"),
		).toBe(workspaceHref(BACK_RANK));
	});

	test("an exemplar that is not in the suite says so", async () => {
		site(new Map([["Tactics", []]]));
		expect((await screen.findByRole("alert")).textContent).toBe(
			"no exemplar 1 in Tactics",
		);
	});

	test("removing the exemplar asks first when it has checks, then goes back to the suite", async () => {
		const suites = tactics([{ id: 1, kind: "chosen-move", move: "Ra8" }]);
		const asked: string[] = [];
		const navigation = site(suites, {
			confirm: (message) => {
				asked.push(message);
				return true;
			},
		});
		await loaded();

		fireEvent.click(button("Remove exemplar"));

		expect(await screen.findByText(/No exemplars yet/)).toBeTruthy();
		expect(asked).toEqual(["Remove this exemplar and its 1 check?"]);
		expect(navigation.current()).toBe(suiteHref("Tactics"));
	});
});

describe("editing the position", () => {
	test("dragging a piece saves the new position at once, keeping the address", async () => {
		const suites = tactics();
		const navigation = site(suites);
		await loaded();

		drag(square("a1"), square("a2"));

		expect(await screen.findByText("Saved")).toBeTruthy();
		expect(suites.get("Tactics")?.[0]?.fen).toBe(ROOK_UP);
		expect(button(ROOK_UP)).toBeTruthy();
		expect(navigation.current()).toBe(exemplarHref("Tactics", 1));
	});

	test("a board that is not a legal position is not saved, says why, and holds off checks", async () => {
		const suites = tactics();
		site(suites);
		await loaded();

		fireEvent.click(button("Clear"));

		expect(status()).toMatch(/^Not saved: invalid FEN/);
		expect(suites.get("Tactics")?.[0]?.fen).toBe(BACK_RANK);
		expect(button("Add variation")).toHaveProperty("disabled", true);
	});

	test("a position the server refuses is not saved, with its reason", async () => {
		const suites = tactics();
		suites
			.get("Tactics")
			?.push({ number: 2, fen: ROOK_UP, description: null, checks: [] });
		site(suites);
		await loaded();

		drag(square("a1"), square("a2"));

		expect(
			await screen.findByText("Not saved: that position is already in Tactics"),
		).toBeTruthy();
		expect(suites.get("Tactics")?.[0]?.fen).toBe(BACK_RANK);
	});

	test("typing a FEN sets the position, keeping the description and checks", async () => {
		const suites = tactics([{ id: 1, kind: "chosen-move", move: "Ra8" }]);
		site(suites);
		await loaded();

		fireEvent.click(button(BACK_RANK));
		const field = screen.getByLabelText("FEN");
		fireEvent.change(field, { target: { value: OTHER } });
		fireEvent.keyDown(field, { key: "Enter" });

		expect(await screen.findByText("Saved")).toBeTruthy();
		expect(suites.get("Tactics")?.[0]).toMatchObject({
			fen: OTHER,
			description: "Back rank",
			checks: [{ id: 1 }],
		});
		expect(checks()).toEqual(["chooses Ra8"]);
	});
});

describe("writing checks", () => {
	test("Add variation turns the board into a move board, and Done adds the check", async () => {
		const suites = tactics();
		site(suites);
		await loaded();

		fireEvent.click(button("Add variation"));
		expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
		move("a1", "a8");
		move("f8", "a8");
		expect(screen.getByLabelText("Line").textContent).toBe("Ra8 Rxa8");
		fireEvent.click(button("Done"));

		expect(await screen.findByText("Ra8 Rxa8")).toBeTruthy();
		expect(suites.get("Tactics")?.[0]?.checks).toEqual([
			{
				id: expect.any(Number),
				kind: "variation",
				moves: ["Ra8", "Rxa8"],
			},
		]);
		expect(button("Clear")).toBeTruthy();
	});

	test("a move can be dragged onto the board as well as clicked", async () => {
		const fen = "3k4/r6R/8/8/8/8/3K4/8 w - - 0 1";
		site(
			new Map([
				["Tactics", [{ number: 1, fen, description: null, checks: [] }]],
			]),
		);
		await loaded();

		fireEvent.click(button("Add variation"));
		drag(square("h7"), square("a7"));

		expect(screen.getByLabelText("Line").textContent).toBe("Rxa7");
	});

	test("Add chosen move takes one move", async () => {
		const suites = tactics();
		site(suites);
		await loaded();

		fireEvent.click(button("Add chosen move"));
		move("a1", "a8");
		expect(screen.queryByRole("button", { name: /^f8\b/ })).toBeNull();
		fireEvent.click(button("Done"));

		expect(await screen.findByText("chooses Ra8")).toBeTruthy();
	});

	test("Add evaluation bound takes a bound and centipawns, and no moves to bound the root", async () => {
		const suites = tactics();
		site(suites);
		await loaded();

		fireEvent.click(button("Add evaluation bound"));
		expect(button("Done")).toHaveProperty("disabled", true);
		fireEvent.change(screen.getByLabelText("Bound"), {
			target: { value: "at-most" },
		});
		fireEvent.change(screen.getByLabelText("Centipawns"), {
			target: { value: "-50" },
		});
		fireEvent.click(button("Done"));

		expect(await screen.findByText("evaluation at most -50")).toBeTruthy();
		expect(suites.get("Tactics")?.[0]?.checks).toEqual([
			{
				id: expect.any(Number),
				kind: "evaluation",
				moves: [],
				bound: "at-most",
				centipawns: -50,
			},
		]);
	});

	test("an evaluation bound needs whole centipawns", async () => {
		site(tactics());
		await loaded();

		fireEvent.click(button("Add evaluation bound"));
		fireEvent.change(screen.getByLabelText("Centipawns"), {
			target: { value: "1.5" },
		});

		expect(button("Done")).toHaveProperty("disabled", true);
	});

	test("Add mate takes the moves to the node and the side that mates", async () => {
		const suites = tactics();
		site(suites);
		await loaded();

		fireEvent.click(button("Add mate"));
		move("a1", "a8");
		fireEvent.change(screen.getByLabelText("Side"), {
			target: { value: "b" },
		});
		fireEvent.click(button("Done"));

		expect(await screen.findByText("after Ra8, mate for Black")).toBeTruthy();
		expect(suites.get("Tactics")?.[0]?.checks).toEqual([
			{ id: expect.any(Number), kind: "mate", moves: ["Ra8"], side: "b" },
		]);
	});

	test("Edit opens an evaluation bound with its moves, bound and centipawns", async () => {
		const suites = tactics([
			{
				id: 1,
				kind: "evaluation",
				moves: ["Ra8"],
				bound: "at-least",
				centipawns: 400,
			},
		]);
		site(suites);
		await loaded();

		fireEvent.click(button("Edit check: after Ra8, evaluation at least +400"));
		expect(screen.getByLabelText("Line").textContent).toBe("Ra8");
		expect(screen.getByLabelText("Bound")).toHaveProperty("value", "at-least");
		expect(screen.getByLabelText("Centipawns")).toHaveProperty("value", "400");
		fireEvent.change(screen.getByLabelText("Centipawns"), {
			target: { value: "300" },
		});
		fireEvent.click(button("Done"));

		expect(
			await screen.findByText("after Ra8, evaluation at least +300"),
		).toBeTruthy();
	});

	test("Back undoes the last move, Reset clears the line, and an empty line cannot be done", async () => {
		site(tactics());
		await loaded();

		fireEvent.click(button("Add variation"));
		move("a1", "a8");
		move("f8", "a8");
		fireEvent.click(button("Back"));
		expect(screen.getByLabelText("Line").textContent).toBe("Ra8");
		fireEvent.click(button("Reset"));
		expect(screen.getByLabelText("Line").textContent).toBe("");
		expect(button("Done")).toHaveProperty("disabled", true);
	});

	test("Edit opens a check with its moves played, and Done changes it in place", async () => {
		const suites = tactics([
			{ id: 1, kind: "variation", moves: ["Ra8", "Rxa8"] },
			{ id: 2, kind: "chosen-move", move: "Ra8" },
		]);
		site(suites);
		await loaded();

		fireEvent.click(button("Edit check: Ra8 Rxa8"));
		expect(screen.getByLabelText("Line").textContent).toBe("Ra8 Rxa8");
		expect(
			screen
				.getByText("Ra8 Rxa8", { selector: ".check-text" })
				.closest("li")
				?.getAttribute("aria-current"),
		).toBe("true");
		expect(button("Edit check: chooses Ra8")).toHaveProperty("disabled", true);
		fireEvent.click(button("Back"));
		fireEvent.click(button("Back"));
		move("a1", "a7");
		fireEvent.click(button("Done"));

		expect(await screen.findByText("Ra7")).toBeTruthy();
		expect(checks()).toEqual(["Ra7", "chooses Ra8"]);
		expect(suites.get("Tactics")?.[0]?.checks[0]).toEqual({
			id: 1,
			kind: "variation",
			moves: ["Ra7"],
		});
	});

	test("Cancel leaves the check as it was and gives the board back to the position", async () => {
		const suites = tactics([{ id: 1, kind: "chosen-move", move: "Ra8" }]);
		site(suites);
		await loaded();

		fireEvent.click(button("Edit check: chooses Ra8"));
		fireEvent.click(button("Back"));
		fireEvent.click(button("Cancel"));

		expect(checks()).toEqual(["chooses Ra8"]);
		expect(screen.queryByLabelText("Line")).toBeNull();
		expect(button("Clear")).toBeTruthy();
	});

	test("a check the server refuses stays open, with the reason", async () => {
		const suites = tactics();
		const fetchFn = failingOn(
			fakeSuitesServer(suites),
			(url, method) => method === "POST" && url.endsWith("/checks"),
			"the exemplar already has that check",
		);
		site(suites, { fetchFn });
		await loaded();

		fireEvent.click(button("Add variation"));
		move("a1", "a8");
		fireEvent.click(button("Done"));

		expect((await screen.findByRole("alert")).textContent).toBe(
			"the exemplar already has that check",
		);
		expect(screen.getByLabelText("Line").textContent).toBe("Ra8");
	});

	test("deletes a check", async () => {
		const suites = tactics([
			{ id: 1, kind: "chosen-move", move: "Ra8" },
			{ id: 2, kind: "variation", moves: ["Ra8"] },
		]);
		site(suites);
		await loaded();

		fireEvent.click(button("Delete check: chooses Ra8"));

		await screen.findByRole("button", {
			name: "Delete check: Ra8",
		});
		await expect.poll(() => checks()).toEqual(["Ra8"]);
		expect(suites.get("Tactics")?.[0]?.checks.map((c) => c.id)).toEqual([2]);
	});
});
