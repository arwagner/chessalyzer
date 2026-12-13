// @vitest-environment jsdom
import { MINIMAX, type Rule } from "@chessalyzer/core";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { ENGINES_HREF, engineHref } from "../src/routes.ts";
import { Site } from "../src/Site.tsx";
import {
	type FakeEngines,
	fakeEnginesServer,
	rulesOnly,
} from "./fakeEnginesServer.ts";
import { memoryNavigation } from "./memoryNavigation.ts";

afterEach(cleanup);

const EXPAND: Rule = {
	kind: "rule",
	prerequisites: [{ kind: "is-root" }],
	actions: [{ kind: "expand" }],
};
const EVALUATE: Rule = {
	kind: "rule",
	prerequisites: [{ kind: "depth-is", depth: 0 }],
	actions: [{ kind: "evaluate-statically" }],
};

function site(
	href: string,
	engines: FakeEngines,
	confirm: (message: string) => boolean = () => true,
) {
	const navigation = memoryNavigation(href);
	render(
		<Site
			fetchFn={fakeEnginesServer(engines)}
			navigation={navigation}
			confirm={confirm}
		/>,
	);
	return navigation;
}

function button(name: string | RegExp): HTMLElement {
	return screen.getByRole("button", { name });
}

function rules(): (string | null)[] {
	const list = screen.queryByRole("list", { name: "Rules" });
	return list === null
		? []
		: within(list)
				.getAllByRole("listitem")
				.map((li) => li.querySelector(".rule-text")?.textContent ?? null);
}

async function saved(): Promise<void> {
	expect(await screen.findByText("Saved")).toBeTruthy();
}

describe("engines page", () => {
	test("lists each engine with its rule count, under the Engines tab", async () => {
		site(
			ENGINES_HREF,
			new Map([
				["minimax", MINIMAX],
				["ab", rulesOnly([EXPAND])],
			]),
		);
		const list = await screen.findByRole("list", { name: "Engines" });
		expect(
			within(list)
				.getAllByRole("listitem")
				.map((li) => li.querySelector(".suite-summary")?.textContent),
		).toEqual(["ab1 component", `minimax${MINIMAX.rules.length} components`]);
		expect(
			screen
				.getByRole("link", { name: "Engines" })
				.getAttribute("aria-current"),
		).toBe("page");
	});

	test("creating an engine opens it", async () => {
		const engines: FakeEngines = new Map();
		const navigation = site(ENGINES_HREF, engines);
		await screen.findByText(/No engines yet/);
		fireEvent.change(screen.getByLabelText("Engine name"), {
			target: { value: " ab " },
		});
		fireEvent.click(button("Create engine"));

		expect(await screen.findByText("No rules yet.")).toBeTruthy();
		expect(navigation.current()).toBe(engineHref("ab"));
		expect(engines.get("ab")?.rules).toEqual([]);
	});

	test("deleting an engine asks first, saying how many rules go with it", async () => {
		const engines: FakeEngines = new Map([["minimax", MINIMAX]]);
		const asked: string[] = [];
		site(ENGINES_HREF, engines, (message) => {
			asked.push(message);
			return true;
		});
		fireEvent.click(
			await screen.findByRole("button", { name: "Delete minimax" }),
		);

		expect(await screen.findByText(/No engines yet/)).toBeTruthy();
		expect(asked).toEqual([
			`Delete minimax and its ${MINIMAX.rules.length} components?`,
		]);
		expect(engines.size).toBe(0);
	});
});

describe("engine page", () => {
	test("shows the rules as numbered sentences", async () => {
		site(engineHref("minimax"), new Map([["minimax", MINIMAX]]));
		await screen.findByRole("list", { name: "Rules" });
		expect(rules()[0]).toBe("is the root, depth is unset → set depth to 3");
		expect(rules()).toHaveLength(7);
	});

	test("an engine that is not there says so", async () => {
		site(engineHref("nope"), new Map());
		expect((await screen.findByRole("alert")).textContent).toBe(
			"no engine named nope",
		);
	});

	test("Add rule adds one, open for editing, and saves it", async () => {
		const engines: FakeEngines = new Map([["ab", rulesOnly([])]]);
		site(engineHref("ab"), engines);
		fireEvent.click(await screen.findByRole("button", { name: "Add rule" }));

		await saved();
		expect(engines.get("ab")?.rules).toEqual([EXPAND]);
		expect(screen.getByLabelText("Rule 1 prerequisite 1")).toHaveProperty(
			"value",
			"is-root",
		);
		fireEvent.click(button("Done with rule 1"));
		expect(rules()).toEqual(["is the root → expand"]);
	});

	test("editing a rule's parts and their settings saves each change", async () => {
		const engines: FakeEngines = new Map([["ab", rulesOnly([EXPAND])]]);
		site(engineHref("ab"), engines);
		fireEvent.click(await screen.findByRole("button", { name: "Edit rule 1" }));

		fireEvent.change(screen.getByLabelText("Rule 1 prerequisite 1"), {
			target: { value: "depth-more-than" },
		});
		fireEvent.change(screen.getByLabelText("Rule 1 prerequisite 1 depth"), {
			target: { value: "2" },
		});
		fireEvent.click(button("Add prerequisite"));
		fireEvent.change(screen.getByLabelText("Rule 1 prerequisite 2"), {
			target: { value: "side-to-move" },
		});
		fireEvent.change(screen.getByLabelText("Rule 1 prerequisite 2 side"), {
			target: { value: "b" },
		});
		fireEvent.change(screen.getByLabelText("Rule 1 action 1"), {
			target: { value: "set-depth" },
		});
		fireEvent.click(button("Add analysis action"));
		fireEvent.change(screen.getByLabelText("Rule 1 action 2"), {
			target: { value: "go-to-parent" },
		});

		await saved();
		expect(engines.get("ab")?.rules).toEqual([
			{
				kind: "rule",
				prerequisites: [
					{ kind: "depth-more-than", depth: 2 },
					{ kind: "side-to-move", side: "b" },
				],
				actions: [{ kind: "set-depth", depth: 1 }, { kind: "go-to-parent" }],
			},
		]);
		fireEvent.click(button("Done with rule 1"));
		expect(rules()).toEqual([
			"depth is more than 2, side to move is Black → set depth to 1, go to parent",
		]);
	});

	test("a rule keeps at least one prerequisite and one action", async () => {
		site(engineHref("ab"), new Map([["ab", rulesOnly([EXPAND])]]));
		fireEvent.click(await screen.findByRole("button", { name: "Edit rule 1" }));
		expect(button("Remove rule 1 prerequisite 1")).toHaveProperty(
			"disabled",
			true,
		);
		expect(button("Remove rule 1 action 1")).toHaveProperty("disabled", true);
	});

	test("rules move up and down, and can be deleted, each change saved", async () => {
		const engines: FakeEngines = new Map([
			["ab", rulesOnly([EXPAND, EVALUATE])],
		]);
		site(engineHref("ab"), engines);
		fireEvent.click(
			await screen.findByRole("button", { name: "Move rule 2 up" }),
		);
		expect(rules()).toEqual([
			"depth is 0 → evaluate statically",
			"is the root → expand",
		]);
		await saved();
		expect(engines.get("ab")?.rules).toEqual([EVALUATE, EXPAND]);

		fireEvent.click(button("Delete rule 1"));
		expect(rules()).toEqual(["is the root → expand"]);
		await screen.findByText("Saved");
		await expect.poll(() => engines.get("ab")?.rules).toEqual([EXPAND]);
	});

	test("a rule can be dragged to a new place", async () => {
		const engines: FakeEngines = new Map([
			["ab", rulesOnly([EXPAND, EVALUATE])],
		]);
		site(engineHref("ab"), engines);
		const [first, second] = within(
			await screen.findByRole("list", { name: "Rules" }),
		).getAllByRole("listitem");
		if (first === undefined || second === undefined)
			throw new Error("no rules");
		fireEvent.dragStart(second);
		fireEvent.dragOver(first);
		fireEvent.drop(first);

		expect(rules()).toEqual([
			"depth is 0 → evaluate statically",
			"is the root → expand",
		]);
		await saved();
		expect(engines.get("ab")?.rules).toEqual([EVALUATE, EXPAND]);
	});

	test("renaming the engine moves it to its new address", async () => {
		const engines: FakeEngines = new Map([["ab", rulesOnly([EXPAND])]]);
		const navigation = site(engineHref("ab"), engines);
		fireEvent.click(await screen.findByRole("button", { name: "ab" }));
		const field = screen.getByLabelText("Name");
		fireEvent.change(field, { target: { value: "ab2" } });
		fireEvent.keyDown(field, { key: "Enter" });

		await expect.poll(() => navigation.current()).toBe(engineHref("ab2"));
		expect([...engines.keys()]).toEqual(["ab2"]);
		expect(await screen.findByRole("button", { name: "ab2" })).toBeTruthy();
	});

	test("deleting the engine asks first, then goes back to the list", async () => {
		const engines: FakeEngines = new Map([["ab", rulesOnly([])]]);
		const asked: string[] = [];
		const navigation = site(engineHref("ab"), engines, (message) => {
			asked.push(message);
			return true;
		});
		fireEvent.click(
			await screen.findByRole("button", { name: "Delete engine" }),
		);

		await expect.poll(() => navigation.current()).toBe(ENGINES_HREF);
		expect(asked).toEqual(["Delete ab?"]);
		expect(engines.size).toBe(0);
	});
});
