// @vitest-environment jsdom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { AddToSuite } from "../src/AddToSuite.tsx";
import type { FetchFn } from "../src/http.ts";

afterEach(cleanup);

const FEN = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";

type Suites = Map<string, string[]>;

function json(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
}

/** A stand-in for the server's suite routes, keeping suites in a map, so a test can check what it holds. */
function fakeServer(suites: Suites = new Map()): FetchFn {
	const summary = (name: string) => ({
		name,
		exemplarCount: suites.get(name)?.length ?? 0,
	});
	return async (url, init) => {
		const body = init.body === undefined ? {} : JSON.parse(init.body);
		if (url === "/api/suites" && init.method === "GET") {
			return json(200, { suites: [...suites.keys()].sort().map(summary) });
		}
		if (url === "/api/suites" && init.method === "POST") {
			if (suites.has(body.name)) {
				return json(409, {
					error: `a suite named ${body.name} already exists`,
				});
			}
			suites.set(body.name, []);
			return json(201, { suite: summary(body.name) });
		}
		const match = /^\/api\/suites\/(.+)\/exemplars$/.exec(url);
		const name = match?.[1] === undefined ? "" : decodeURIComponent(match[1]);
		const fens = suites.get(name);
		if (fens === undefined)
			return json(404, { error: `no suite named ${name}` });
		if (fens.includes(body.fen)) {
			return json(409, { error: `that position is already in ${name}` });
		}
		fens.push(body.fen);
		return json(201, { suite: summary(name) });
	};
}

function picker(): HTMLSelectElement {
	return screen.getByLabelText("Suite") as HTMLSelectElement;
}

async function loaded(): Promise<void> {
	await screen.findByRole("option", { name: "New suite…" });
}

function options(): (string | null)[] {
	return within(picker())
		.getAllByRole("option")
		.map((o) => o.textContent);
}

function add(): void {
	fireEvent.click(screen.getByRole("button", { name: "Add to suite" }));
}

describe("AddToSuite", () => {
	test("lists the suites with their exemplar counts, then New suite, and starts on the first suite", async () => {
		const suites: Suites = new Map([
			["Tactics", ["a", "b"]],
			["Endgames", []],
		]);
		render(<AddToSuite fen={FEN} fetchFn={fakeServer(suites)} />);
		await loaded();

		expect(options()).toEqual(["Endgames (0)", "Tactics (2)", "New suite…"]);
		expect(picker().selectedOptions[0]?.textContent).toBe("Endgames (0)");
		expect(screen.queryByLabelText("Suite name")).toBeNull();
	});

	test("adds the set-up position to the chosen suite and shows its new count", async () => {
		const suites: Suites = new Map([["Tactics", ["a"]]]);
		render(<AddToSuite fen={FEN} fetchFn={fakeServer(suites)} />);
		await loaded();

		add();

		expect((await screen.findByRole("status")).textContent).toBe(
			"Added to Tactics (2 exemplars).",
		);
		expect(suites.get("Tactics")).toEqual(["a", FEN]);
		expect(options()).toContain("Tactics (2)");
	});

	test("creates a new suite on the way and leaves it chosen", async () => {
		const suites: Suites = new Map([["Tactics", []]]);
		render(<AddToSuite fen={FEN} fetchFn={fakeServer(suites)} />);
		await loaded();

		fireEvent.change(picker(), { target: { value: "new" } });
		fireEvent.change(screen.getByLabelText("Suite name"), {
			target: { value: "Back rank" },
		});
		add();

		expect((await screen.findByRole("status")).textContent).toBe(
			"Added to Back rank (1 exemplar).",
		);
		expect(suites.get("Back rank")).toEqual([FEN]);
		expect(options()).toEqual(["Back rank (1)", "Tactics (0)", "New suite…"]);
		expect(picker().selectedOptions[0]?.textContent).toBe("Back rank (1)");
		expect(screen.queryByLabelText("Suite name")).toBeNull();
	});

	test("with no suites yet it starts on New suite, and needs a name before adding", async () => {
		render(<AddToSuite fen={FEN} fetchFn={fakeServer()} />);
		await loaded();

		expect(options()).toEqual(["New suite…"]);
		const button = screen.getByRole("button", { name: "Add to suite" });
		expect(button).toHaveProperty("disabled", true);
		fireEvent.change(screen.getByLabelText("Suite name"), {
			target: { value: "  " },
		});
		expect(button).toHaveProperty("disabled", true);
		fireEvent.change(screen.getByLabelText("Suite name"), {
			target: { value: "Tactics" },
		});
		expect(button).toHaveProperty("disabled", false);
	});

	test("shows the server's reason when it refuses", async () => {
		const suites: Suites = new Map([["Tactics", [FEN]]]);
		render(<AddToSuite fen={FEN} fetchFn={fakeServer(suites)} />);
		await loaded();

		add();

		expect((await screen.findByRole("status")).textContent).toBe(
			"that position is already in Tactics",
		);
	});

	test("if the suites cannot be listed it says so, and a new suite can still be made", async () => {
		const server = fakeServer();
		const failing: FetchFn = async (url, init) =>
			init.method === "GET"
				? json(500, { error: "disk on fire" })
				: server(url, init);
		render(<AddToSuite fen={FEN} fetchFn={failing} />);
		await loaded();

		expect(screen.getByRole("status").textContent).toBe(
			"Could not load suites: disk on fire",
		);
		fireEvent.change(screen.getByLabelText("Suite name"), {
			target: { value: "Tactics" },
		});
		add();
		expect(
			await screen.findByText("Added to Tactics (1 exemplar)."),
		).toBeTruthy();
	});

	test("sends a description if one is written, then clears it for the next position", async () => {
		const server = fakeServer(new Map([["Tactics", []]]));
		const bodies: unknown[] = [];
		const recording: FetchFn = (url, init) => {
			if (init.method === "POST") bodies.push(JSON.parse(init.body ?? "{}"));
			return server(url, init);
		};
		render(<AddToSuite fen={FEN} fetchFn={recording} />);
		await loaded();

		const description = screen.getByLabelText("Description (optional)");
		fireEvent.change(description, { target: { value: "Ra8 mates" } });
		add();

		await screen.findByRole("status");
		expect(bodies).toEqual([{ fen: FEN, description: "Ra8 mates" }]);
		expect(description).toHaveProperty("value", "");
	});

	test("leaves the description out when the field is blank", async () => {
		const server = fakeServer(new Map([["Tactics", []]]));
		const bodies: unknown[] = [];
		const recording: FetchFn = (url, init) => {
			if (init.method === "POST") bodies.push(JSON.parse(init.body ?? "{}"));
			return server(url, init);
		};
		render(<AddToSuite fen={FEN} fetchFn={recording} />);
		await loaded();

		fireEvent.change(screen.getByLabelText("Description (optional)"), {
			target: { value: "   " },
		});
		add();

		await screen.findByRole("status");
		expect(bodies).toEqual([{ fen: FEN }]);
	});
});
