// @vitest-environment jsdom
import { MINIMAX, PARADISE } from "@chessalyzer/core";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { engineHref, patternHref } from "../src/routes.ts";
import { Site } from "../src/Site.tsx";
import { type FakeEngines, fakeEnginesServer } from "./fakeEnginesServer.ts";
import { memoryNavigation } from "./memoryNavigation.ts";

afterEach(cleanup);

// White to move: the black queen on d5 hangs to the knight on c3 and the rook on d1.
const HANGING_QUEEN = "4k3/8/8/3q4/8/2N5/8/3RK3 w - - 0 1";
// White to move: Ra8 mates.
const BACK_RANK = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";

function site(href: string, engines: FakeEngines) {
	const navigation = memoryNavigation(href);
	render(
		<Site
			fetchFn={fakeEnginesServer(engines)}
			navigation={navigation}
			confirm={() => true}
		/>,
	);
	return navigation;
}

function button(name: string | RegExp): HTMLElement {
	return screen.getByRole("button", { name });
}

async function saved(): Promise<void> {
	expect(await screen.findByText("Saved")).toBeTruthy();
}

describe("engine page, patterns and knowledge sources", () => {
	test("adding a named pattern copies it in, with the knowledge source its goal runs, and saves", async () => {
		const engines: FakeEngines = new Map([["ab", MINIMAX]]);
		site(engineHref("ab"), engines);
		fireEvent.change(await screen.findByLabelText("Named pattern"), {
			target: { value: "trapped piece" },
		});
		fireEvent.click(button("Add named pattern"));
		await saved();
		expect(engines.get("ab")?.patterns.map((p) => p.name)).toEqual([
			"trapped piece",
			"safe capture",
		]);
		expect(engines.get("ab")?.knowledgeSources.map((s) => s.name)).toEqual([
			"safe capture of",
		]);
		const list = screen.getByRole("list", { name: "Patterns" });
		expect(
			within(list).getByRole("link", { name: "trapped piece" }),
		).toHaveProperty(
			"href",
			expect.stringContaining(patternHref("ab", "trapped piece")),
		);
	});

	test("deleting what something still uses is refused, saying what uses it", async () => {
		const engines: FakeEngines = new Map([["p", PARADISE]]);
		site(engineHref("p"), engines);
		fireEvent.click(
			await screen.findByRole("button", { name: "Delete pattern en prise" }),
		);
		expect(screen.getByRole("alert").textContent).toBe(
			"en prise is used by knowledge source threats",
		);
		fireEvent.click(button("Delete knowledge source threats"));
		expect(
			screen.getAllByRole("alert").map((a) => a.textContent),
		).toContainEqual("threats is used by rule 1");
		expect(engines.get("p")).toEqual(PARADISE);
	});

	test("a knowledge source's patterns are ticked on and off, and its plans previewed on a position", async () => {
		const engines: FakeEngines = new Map([["p", PARADISE]]);
		site(engineHref("p"), engines);
		const sources = await screen.findByRole("list", {
			name: "Knowledge sources",
		});
		const threats = within(sources).getAllByRole("listitem")[0] as HTMLElement;
		fireEvent.change(screen.getByLabelText("Preview on FEN"), {
			target: { value: HANGING_QUEEN },
		});
		const preview = within(threats).getByRole("region", {
			name: "Preview of threats",
		});
		expect(preview.textContent).toContain("2 matches, 2 plans");
		expect(preview.textContent).toContain(
			"en prise: d1–d5, threatening 900 cp",
		);
		fireEvent.click(
			within(threats).getByRole("checkbox", { name: "en prise" }),
		);
		await saved();
		expect(engines.get("p")?.knowledgeSources[0]?.patterns).not.toContain(
			"en prise",
		);
		expect(preview.textContent).toContain("0 matches, 0 plans");
	});

	test("a rule's knowledge source is picked from the engine's own", async () => {
		site(engineHref("p"), new Map([["p", PARADISE]]));
		fireEvent.click(await screen.findByRole("button", { name: "Edit rule 1" }));
		const picker = screen.getByLabelText(
			"Rule 1 action 1 knowledge source",
		) as HTMLSelectElement;
		// Only those with no parameters: the others are for goals.
		expect([...picker.options].map((o) => o.value)).toEqual(["threats"]);
	});

	test("stepping through shows the plans and assertions at the node", async () => {
		site(engineHref("p"), new Map([["p", PARADISE]]));
		fireEvent.change(await screen.findByLabelText("Position FEN"), {
			target: { value: BACK_RANK },
		});
		fireEvent.click(button("Step"));
		const details = await screen.findByRole("region", { name: "Node details" });
		expect(details.textContent).toContain(
			"mate in one: a1–a8, threatening 20000 cp",
		);
		expect(details.textContent).toContain(
			"The position is threatening mate (mate in one)",
		);
		expect(details.textContent).toContain("This iteration ran threats");
	});
});

describe("pattern page", () => {
	async function open(engines: FakeEngines, engine: string, pattern: string) {
		const navigation = site(patternHref(engine, pattern), engines);
		await screen.findByRole("heading", { name: "Pattern" });
		return navigation;
	}

	test("shows every match on the position set up, marking the picked one's pieces and squares", async () => {
		await open(new Map([["p", PARADISE]]), "p", "en prise");
		fireEvent.change(screen.getByLabelText("Position FEN"), {
			target: { value: HANGING_QUEEN },
		});
		const matches = screen.getByRole("list", { name: "Matches" });
		expect(
			within(matches)
				.getAllByRole("button")
				.map((b) => b.textContent),
		).toEqual(["X = d5, P = d1", "X = d5, P = c3"]);
		expect(matches.textContent).toContain("The piece on d5 is en prise");
		expect(matches.textContent).toContain("Plan: en prise: d1–d5");
		const marked = [
			...document.querySelectorAll<HTMLElement>("[data-highlight]"),
		].map((s) => s.dataset.square);
		expect(marked.sort()).toEqual(["d1", "d5"]);
		fireEvent.click(
			within(matches).getByRole("button", { name: "X = d5, P = c3" }),
		);
		expect(
			[...document.querySelectorAll<HTMLElement>("[data-highlight]")]
				.map((s) => s.dataset.square)
				.sort(),
		).toEqual(["c3", "d5"]);
	});

	test("an edit that leaves the pattern unreadable is kept on screen but not saved, until one makes it read", async () => {
		const engines: FakeEngines = new Map([["p", PARADISE]]);
		await open(engines, "p", "en prise");
		fireEvent.click(button("Add variable"));
		expect(
			await screen.findByText(
				"Not saved: pattern en prise: variable A is in no board relation",
			),
		).toBeTruthy();
		expect(engines.get("p")).toEqual(PARADISE);
		fireEvent.click(button("Add relation"));
		fireEvent.change(screen.getByLabelText("Relation 3 square"), {
			target: { value: "A" },
		});
		await saved();
		expect(
			engines.get("p")?.patterns.find((p) => p.name === "en prise")
				?.relations[2],
		).toEqual({ kind: "attacks", piece: "X", square: "A", negated: false });
	});

	test("renaming a variable renames it everywhere the pattern uses it", async () => {
		const engines: FakeEngines = new Map([["p", PARADISE]]);
		await open(engines, "p", "en prise");
		fireEvent.change(screen.getByLabelText("Variable 1 name"), {
			target: { value: "Target" },
		});
		await saved();
		const pattern = engines
			.get("p")
			?.patterns.find((p) => p.name === "en prise");
		expect(pattern?.relations[0]).toEqual({
			kind: "en-prise",
			piece: "Target",
			negated: false,
		});
		expect(pattern?.plan?.steps).toEqual([
			{ kind: "move", piece: "P", square: "Target" },
		]);
	});

	test("an engine without the pattern says so", async () => {
		site(patternHref("p", "nope"), new Map([["p", PARADISE]]));
		expect((await screen.findByRole("alert")).textContent).toBe(
			"p has no pattern named nope.",
		);
	});
});
