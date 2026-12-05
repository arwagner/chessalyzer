// @vitest-environment jsdom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import type { FetchFn } from "../src/http.ts";
import { exemplarHref, workspaceHref } from "../src/routes.ts";
import { Site } from "../src/Site.tsx";
import {
	type FakeSuites,
	failingOn,
	fakeSuitesServer,
} from "./fakeSuitesServer.ts";
import { memoryNavigation } from "./memoryNavigation.ts";

afterEach(cleanup);

const MATE = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function site(
	start: string,
	suites: FakeSuites,
	options: {
		readonly fetchFn?: FetchFn;
		readonly confirm?: (message: string) => boolean;
	} = {},
) {
	const navigation = memoryNavigation(start);
	render(
		<Site
			fetchFn={options.fetchFn ?? fakeSuitesServer(suites)}
			navigation={navigation}
			confirm={options.confirm ?? (() => true)}
		/>,
	);
	return navigation;
}

function tactics(): FakeSuites {
	return new Map([
		[
			"Tactics",
			[
				{ number: 1, fen: MATE, description: "Ra8 mates", checks: [] },
				{ number: 2, fen: START, description: null, checks: [] },
			],
		],
	]);
}

async function card(n: number): Promise<HTMLElement> {
	return screen.findByRole("listitem", { name: `Exemplar ${n}` });
}

describe("suites page", () => {
	test("lists the suites with their counts, each linking to its page", async () => {
		const suites = tactics();
		suites.set("Endgames", []);
		const navigation = site("/suites", suites);

		const list = await screen.findByRole("list", { name: "Suites" });
		expect(
			within(list)
				.getAllByRole("listitem")
				.map((li) => li.querySelector(".suite-summary")?.textContent),
		).toEqual(["Endgames0 exemplars", "Tactics2 exemplars"]);
		fireEvent.click(within(list).getByRole("link", { name: "Tactics" }));
		expect(navigation.current()).toBe("/suites/Tactics");
		expect(
			await screen.findByRole("heading", { level: 1, name: "Tactics" }),
		).toBeTruthy();
	});

	test("deletes a suite from the list once confirmed, staying on the list", async () => {
		const suites = tactics();
		suites.set("Endgames", []);
		const asked: string[] = [];
		const navigation = site("/suites", suites, {
			confirm: (message) => {
				asked.push(message);
				return true;
			},
		});
		await screen.findByRole("list", { name: "Suites" });

		fireEvent.click(screen.getByRole("button", { name: "Delete Tactics" }));

		await waitFor(() =>
			expect(screen.queryByRole("link", { name: "Tactics" })).toBeNull(),
		);
		expect(asked).toEqual(["Delete Tactics and its 2 exemplars?"]);
		expect([...suites.keys()]).toEqual(["Endgames"]);
		expect(navigation.current()).toBe("/suites");
	});

	test("keeps a suite the editor backs out of deleting", async () => {
		const suites = tactics();
		site("/suites", suites, { confirm: () => false });
		await screen.findByRole("list", { name: "Suites" });

		fireEvent.click(screen.getByRole("button", { name: "Delete Tactics" }));

		expect(suites.has("Tactics")).toBe(true);
		expect(screen.getByRole("link", { name: "Tactics" })).toBeTruthy();
	});

	test("shows why a suite could not be deleted, and keeps it listed", async () => {
		const suites = tactics();
		const fetchFn = failingOn(
			fakeSuitesServer(suites),
			(_, method) => method === "DELETE",
			"disk on fire",
		);
		site("/suites", suites, { fetchFn });
		await screen.findByRole("list", { name: "Suites" });

		fireEvent.click(screen.getByRole("button", { name: "Delete Tactics" }));

		expect((await screen.findByRole("alert")).textContent).toBe("disk on fire");
		expect(screen.getByRole("link", { name: "Tactics" })).toBeTruthy();
	});

	test("with no suites it says so", async () => {
		site("/suites", new Map());
		expect(await screen.findByText(/No suites yet/)).toBeTruthy();
	});

	test("creates a suite and opens it", async () => {
		const suites: FakeSuites = new Map();
		const navigation = site("/suites", suites);
		await screen.findByText(/No suites yet/);

		fireEvent.change(screen.getByLabelText("Suite name"), {
			target: { value: "  Back rank " },
		});
		fireEvent.click(screen.getByRole("button", { name: "Create suite" }));

		expect(
			await screen.findByRole("heading", { level: 1, name: "Back rank" }),
		).toBeTruthy();
		expect(navigation.current()).toBe("/suites/Back%20rank");
		expect([...suites.keys()]).toEqual(["Back rank"]);
	});

	test("shows why a suite could not be created", async () => {
		const navigation = site("/suites", tactics());
		await screen.findByRole("list", { name: "Suites" });

		fireEvent.change(screen.getByLabelText("Suite name"), {
			target: { value: "Tactics" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Create suite" }));

		expect((await screen.findByRole("alert")).textContent).toBe(
			"a suite named Tactics already exists",
		);
		expect(navigation.current()).toBe("/suites");
	});

	test("says so when the suites cannot be listed", async () => {
		const fetchFn = failingOn(
			fakeSuitesServer(new Map()),
			() => true,
			"disk on fire",
		);
		site("/suites", new Map(), { fetchFn });
		expect((await screen.findByRole("alert")).textContent).toBe(
			"Could not load suites: disk on fire",
		);
	});
});

describe("suite page", () => {
	test("shows each exemplar as a board, its description and its checks, in order", async () => {
		site("/suites/Tactics", tactics());

		const first = await card(1);
		expect(within(first).getByText("Ra8 mates")).toBeTruthy();
		expect(within(first).getByText("No checks")).toBeTruthy();
		expect(within(first).getByText(MATE)).toBeTruthy();
		const second = await card(2);
		expect(
			within(second).getByRole("button", { name: "Add a description" }),
		).toBeTruthy();
		expect(within(second).getByText(START)).toBeTruthy();
	});

	test("the board opens the exemplar's page, addressed by its number", async () => {
		const navigation = site("/suites/Tactics", tactics());

		fireEvent.click(
			within(await card(2)).getByRole("link", { name: "Open exemplar 2" }),
		);

		expect(navigation.current()).toBe(exemplarHref("Tactics", 2));
		expect(
			await screen.findByRole("heading", { level: 1, name: "Exemplar 2" }),
		).toBeTruthy();
	});

	test("Open in workspace opens the exemplar's position in the workspace", async () => {
		const navigation = site("/suites/Tactics", tactics());

		fireEvent.click(
			within(await card(1)).getByRole("link", { name: "Open in workspace" }),
		);

		expect(navigation.current()).toBe(workspaceHref(MATE));
		expect(screen.getByLabelText("FEN")).toHaveProperty("value", MATE);
	});

	test("with no exemplars it says how to add one", async () => {
		site("/suites/Empty", new Map([["Empty", []]]));
		expect(await screen.findByText(/No exemplars yet/)).toBeTruthy();
	});

	test("an unknown suite says so and links back to the suites", async () => {
		site("/suites/Nope", new Map());
		expect((await screen.findByRole("alert")).textContent).toBe(
			"no suite named Nope",
		);
		expect(screen.getByRole("link", { name: "All suites" })).toBeTruthy();
	});

	test("edits a description: Enter saves it trimmed", async () => {
		const suites = tactics();
		site("/suites/Tactics", suites);
		const first = await card(1);

		fireEvent.click(within(first).getByRole("button", { name: "Ra8 mates" }));
		const input = within(first).getByLabelText("Description");
		fireEvent.change(input, { target: { value: "  Back-rank mate " } });
		fireEvent.keyDown(input, { key: "Enter" });

		expect(await within(first).findByText("Back-rank mate")).toBeTruthy();
		expect(suites.get("Tactics")?.[0]?.description).toBe("Back-rank mate");
	});

	test("leaving the field saves too, and emptying it clears the description", async () => {
		const suites = tactics();
		site("/suites/Tactics", suites);
		const first = await card(1);

		fireEvent.click(within(first).getByRole("button", { name: "Ra8 mates" }));
		const input = within(first).getByLabelText("Description");
		fireEvent.change(input, { target: { value: "  " } });
		fireEvent.blur(input);

		expect(
			await within(first).findByRole("button", { name: "Add a description" }),
		).toBeTruthy();
		expect(suites.get("Tactics")?.[0]?.description).toBeNull();
	});

	test("Escape abandons the edit", async () => {
		const suites = tactics();
		site("/suites/Tactics", suites);
		const first = await card(1);

		fireEvent.click(within(first).getByRole("button", { name: "Ra8 mates" }));
		const input = within(first).getByLabelText("Description");
		fireEvent.change(input, { target: { value: "changed" } });
		fireEvent.keyDown(input, { key: "Escape" });

		expect(
			within(first).getByRole("button", { name: "Ra8 mates" }),
		).toBeTruthy();
		expect(suites.get("Tactics")?.[0]?.description).toBe("Ra8 mates");
	});

	test("a description the server refuses stays as it was, with the reason", async () => {
		const suites = tactics();
		const fetchFn = failingOn(
			fakeSuitesServer(suites),
			(_, method) => method === "PATCH",
			"description too long",
		);
		site("/suites/Tactics", suites, { fetchFn });
		const first = await card(1);

		fireEvent.click(within(first).getByRole("button", { name: "Ra8 mates" }));
		const input = within(first).getByLabelText("Description");
		fireEvent.change(input, { target: { value: "x" } });
		fireEvent.keyDown(input, { key: "Enter" });

		expect((await within(first).findByRole("alert")).textContent).toBe(
			"description too long",
		);
		expect(
			within(first).getByRole("button", { name: "Ra8 mates" }),
		).toBeTruthy();
	});

	test("removes an exemplar without asking", async () => {
		const suites = tactics();
		let asked = false;
		site("/suites/Tactics", suites, {
			confirm: () => {
				asked = true;
				return true;
			},
		});

		fireEvent.click(
			within(await card(1)).getByRole("button", { name: "Remove" }),
		);

		expect(await screen.findByText(START)).toBeTruthy();
		expect(screen.queryByRole("listitem", { name: "Exemplar 1" })).toBeNull();
		expect(within(await card(2)).getByText("#2")).toBeTruthy();
		expect(screen.queryByText(MATE)).toBeNull();
		expect(suites.get("Tactics")?.map((e) => e.fen)).toEqual([START]);
		expect(asked).toBe(false);
	});

	test("renames the suite and moves to its new address", async () => {
		const suites = tactics();
		const navigation = site("/suites/Tactics", suites);
		await card(1);

		fireEvent.click(screen.getByRole("button", { name: "Rename" }));
		fireEvent.change(screen.getByLabelText("Suite name"), {
			target: { value: "Mates" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Save" }));

		expect(
			await screen.findByRole("heading", { level: 1, name: "Mates" }),
		).toBeTruthy();
		expect(navigation.current()).toBe("/suites/Mates");
		expect([...suites.keys()]).toEqual(["Mates"]);
	});

	test("a refused rename keeps the form open with the reason", async () => {
		const suites = tactics();
		suites.set("Endgames", []);
		const navigation = site("/suites/Tactics", suites);
		await card(1);

		fireEvent.click(screen.getByRole("button", { name: "Rename" }));
		fireEvent.change(screen.getByLabelText("Suite name"), {
			target: { value: "Endgames" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Save" }));

		expect((await screen.findByRole("alert")).textContent).toBe(
			"a suite named Endgames already exists",
		);
		expect(screen.getByLabelText("Suite name")).toBeTruthy();
		expect(navigation.current()).toBe("/suites/Tactics");
	});

	test("deletes the suite once confirmed, then goes to the suites", async () => {
		const suites = tactics();
		const asked: string[] = [];
		const navigation = site("/suites/Tactics", suites, {
			confirm: (message) => {
				asked.push(message);
				return true;
			},
		});
		await card(1);

		fireEvent.click(screen.getByRole("button", { name: "Delete suite" }));

		expect(await screen.findByText(/No suites yet/)).toBeTruthy();
		expect(asked).toEqual(["Delete Tactics and its 2 exemplars?"]);
		expect(navigation.current()).toBe("/suites");
		expect(suites.size).toBe(0);
	});

	test("does not delete the suite if the editor backs out", async () => {
		const suites = tactics();
		site("/suites/Tactics", suites, { confirm: () => false });
		await card(1);

		fireEvent.click(screen.getByRole("button", { name: "Delete suite" }));

		expect(suites.has("Tactics")).toBe(true);
		expect(
			screen.getByRole("heading", { level: 1, name: "Tactics" }),
		).toBeTruthy();
	});

	test("a card shows up to three checks, then how many more, linking to the exemplar's page", async () => {
		const suites = tactics();
		const [first] = suites.get("Tactics") ?? [];
		if (first === undefined) throw new Error("no exemplar");
		suites.set("Tactics", [
			{
				...first,
				checks: [1, 2, 3, 4, 5].map((depth) => ({
					id: depth,
					kind: "chosen-move" as const,
					move: "Ra8#",
					iterations: { depth },
				})),
			},
		]);
		const navigation = site("/suites/Tactics", suites);
		const card1 = await card(1);

		expect(
			within(card1)
				.getAllByRole("listitem")
				.map((li) => li.textContent),
		).toEqual([
			"chooses Ra8# · depth 1 iteration",
			"chooses Ra8# · depth 2 iteration",
			"chooses Ra8# · depth 3 iteration",
		]);
		expect(within(card1).getByText("+2 more")).toBeTruthy();
		fireEvent.click(within(card1).getByRole("link", { name: "+2 more" }));
		expect(navigation.current()).toBe(exemplarHref("Tactics", 1));
	});

	test("removing an exemplar with checks asks first, and keeps it if the editor backs out", async () => {
		const suites = tactics();
		const [first] = suites.get("Tactics") ?? [];
		if (first === undefined) throw new Error("no exemplar");
		suites.set("Tactics", [
			{
				...first,
				checks: [
					{ id: 1, kind: "chosen-move", move: "Ra8#", iterations: "every" },
				],
			},
		]);
		const asked: string[] = [];
		site("/suites/Tactics", suites, {
			confirm: (message) => {
				asked.push(message);
				return false;
			},
		});

		fireEvent.click(
			within(await card(1)).getByRole("button", { name: "Remove" }),
		);

		expect(asked).toEqual(["Remove this exemplar and its 1 check?"]);
		expect(suites.get("Tactics")).toHaveLength(1);
	});
});
