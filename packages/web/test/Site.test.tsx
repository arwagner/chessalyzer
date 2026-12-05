// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { START_FEN } from "../src/App.tsx";
import { Site } from "../src/Site.tsx";
import { fakeSuitesServer } from "./fakeSuitesServer.ts";
import { memoryNavigation } from "./memoryNavigation.ts";

afterEach(cleanup);

const FEN = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";

function site(start: string) {
	const navigation = memoryNavigation(start);
	render(
		<Site
			fetchFn={fakeSuitesServer(new Map())}
			navigation={navigation}
			confirm={() => true}
		/>,
	);
	return navigation;
}

function siteLink(name: string): HTMLElement {
	return screen.getByRole("link", { name });
}

describe("Site", () => {
	test("opens the workspace on the start position at /", () => {
		site("/");
		expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
			"Workspace",
		);
		expect(screen.getByLabelText("FEN")).toHaveProperty("value", START_FEN);
		expect(siteLink("Workspace").getAttribute("aria-current")).toBe("page");
	});

	test("opens the workspace on the position the query names", () => {
		site(`/?fen=${encodeURIComponent(FEN)}`);
		expect(screen.getByLabelText("FEN")).toHaveProperty("value", FEN);
	});

	test("the masthead's Suites link goes to the suites page without reloading", async () => {
		const navigation = site("/");
		fireEvent.click(siteLink("Suites"));
		expect(navigation.history).toEqual(["/", "/suites"]);
		expect(
			await screen.findByRole("heading", { level: 1, name: "Suites" }),
		).toBeTruthy();
		expect(siteLink("Suites").getAttribute("aria-current")).toBe("page");
	});

	test("a modified click is left to the browser, to open a new tab", () => {
		const navigation = site("/");
		fireEvent.click(siteLink("Suites"), { metaKey: true });
		expect(navigation.history).toEqual(["/"]);
	});

	test("an unknown path says so and links home", () => {
		site("/nope");
		expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
			"Page not found",
		);
		expect(screen.getAllByRole("link", { name: "Workspace" })).not.toHaveLength(
			0,
		);
	});
});
