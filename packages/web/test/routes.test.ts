import { describe, expect, test } from "vitest";
import {
	ENGINES_HREF,
	engineHref,
	exemplarHref,
	parseRoute,
	patternHref,
	SUITES_HREF,
	suiteHref,
	workspaceHref,
} from "../src/routes.ts";

const FEN = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";

describe("parseRoute", () => {
	test("/ is the workspace, with no position unless the query names one", () => {
		expect(parseRoute("/")).toEqual({ page: "workspace", fen: null });
		expect(parseRoute(workspaceHref(FEN))).toEqual({
			page: "workspace",
			fen: FEN,
		});
	});

	test("/suites lists the suites, with or without a trailing slash", () => {
		expect(parseRoute(SUITES_HREF)).toEqual({ page: "suites" });
		expect(parseRoute("/suites/")).toEqual({ page: "suites" });
	});

	test("/suites/:name is one suite, its name decoded", () => {
		expect(parseRoute(suiteHref("Back rank/2"))).toEqual({
			page: "suite",
			name: "Back rank/2",
		});
	});

	test("/suites/:name/:number is one exemplar, by its exemplar number", () => {
		expect(parseRoute(exemplarHref("Back rank", 12))).toEqual({
			page: "exemplar",
			suite: "Back rank",
			number: 12,
		});
		expect(exemplarHref("simple", 1)).toBe("/suites/simple/1");
	});

	test("/engines lists the engines, and /engines/:name is one, its name decoded", () => {
		expect(parseRoute(ENGINES_HREF)).toEqual({ page: "engines" });
		expect(parseRoute(engineHref("a/b c"))).toEqual({
			page: "engine",
			name: "a/b c",
		});
		expect(engineHref("a b")).toBe("/engines/a%20b");
		expect(parseRoute("/engines/a/b")).toEqual({ page: "not-found" });
		expect(parseRoute("/engines/%E0%A4%A")).toEqual({ page: "not-found" });
	});

	test("/engines/:name/patterns/:pattern is one of its patterns, both names decoded", () => {
		expect(patternHref("a/b", "en prise")).toBe(
			"/engines/a%2Fb/patterns/en%20prise",
		);
		expect(parseRoute(patternHref("a/b", "en prise"))).toEqual({
			page: "pattern",
			engine: "a/b",
			name: "en prise",
		});
		expect(parseRoute("/engines/a/patterns/%E0%A4%A")).toEqual({
			page: "not-found",
		});
	});

	test("anything else is not found, including a malformed suite name", () => {
		expect(parseRoute("/nope")).toEqual({ page: "not-found" });
		expect(parseRoute("/suites/a/b")).toEqual({ page: "not-found" });
		expect(parseRoute("/suites/a/0")).toEqual({ page: "not-found" });
		expect(parseRoute("/suites/a/01")).toEqual({ page: "not-found" });
		expect(parseRoute("/suites/a/1/2")).toEqual({ page: "not-found" });
		expect(parseRoute("/suites/%E0%A4%A")).toEqual({ page: "not-found" });
	});
});

describe("hrefs", () => {
	test("encode what they carry", () => {
		expect(workspaceHref()).toBe("/");
		expect(workspaceHref(FEN)).toBe(
			`/?fen=${encodeURIComponent(FEN).replaceAll("%20", "+")}`,
		);
		expect(suiteHref("Back rank")).toBe("/suites/Back%20rank");
	});
});
