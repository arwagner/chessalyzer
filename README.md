# chessalyzer

Editors compose chess engines from components, run them on positions, and compare them over suites of
exemplars, in a UI. TypeScript frontend and backend.

Work is done by [aint-farm](https://github.com/arwagner/aint-farm): label an issue `agent:explore`,
`agent:implement` or `agent:implement-spec`, or a PR `agent:review`. See `.factory.yml`.

The words used across code, issues and specs (position, engine, analysis budget, analysis, iteration, ...)
are defined in [GLOSSARY.md](GLOSSARY.md).

## Layout

npm workspaces:

- `packages/core` (`@chessalyzer/core`): pure TypeScript board, static evaluation and analyzing, on top of
  `chess.js`. No DOM or Node APIs. Analyzing reads time only from a clock it is passed, so it stays
  deterministic given its inputs.
- `packages/server` (`@chessalyzer/server`): Node HTTP API over core.
- `packages/web` (`@chessalyzer/web`): Vite + React UI.

The root `typecheck`, `lint` and `test` scripts cover all three; `npm test` is one Vitest run over every
package's project.

## Develop

```
npm ci
npm test
npm run typecheck
npm run lint
```

`npm run dev` starts the API (`packages/server`, `node --watch` on `127.0.0.1:3001`) and the Vite dev server
(`packages/web`, <http://localhost:5173>) together; open the Vite URL. Vite proxies `/api` to port 3001, so the
app calls the API on its own origin. Ctrl-C stops both, and if either one exits the other is stopped too. The
API port is fixed in the server's `dev` script and in `packages/web/vite.config.ts`; a test keeps them equal.
Leave `HOST` unset for `npm run dev`: the server would bind it, but the proxy always targets `127.0.0.1`.

## Server

`npm start` runs the API on `127.0.0.1:3001` (override with `PORT`/`HOST`, or `--port <n>`).

`QUERY /api/analyze` takes a JSON body `{ fen, engine, budgetMs }` (`engine` the name of a saved engine;
`budgetMs` the analysis budget, an integer number of milliseconds from 1 to 5000) and returns the analysis:
`root`, the tree as the last iteration left it; `iterations`, each `{ node, rule, changes }` (the node the rules
were tried on, the index of the rule that matched or `null`, and what it changed), so the tree can be rebuilt
step by step; `finished`, false when the budget ran out; `chosenMove` and `evaluation`, each `null` until a rule
sets it, an evaluation being `{ lower, upper }` in centipawns (equal when exact, ±1000000 for an end not yet
bounded); and `engine`, the engine's rules, patterns and knowledge sources as they ran. A node carries its
`assertions`, the `plans` proposed there, the plan it is `following` and the `knowledgeSources` run there. The server measures budgets on the real clock, so
an engine may get further on a faster or quieter machine. An unknown engine or a bad body is a 400 with
`{ "error": "..." }`, other methods are a 405. `/api/search` is the route under its old name, kept while the
deploy's health checks still call it; it ignores the `algorithm` they send and analyzes with no rules.
QUERY is the HTTP method for a safe, idempotent request with a body: `fetch(url, { method: "QUERY", body })`.

Suites and engines are kept in SQLite (Node's built-in `node:sqlite`) at `CHESSALYZER_DB`, by default
`data/chessalyzer.sqlite` relative to where the server starts (so `packages/server/data/` under `npm run dev`;
`data/` is gitignored). The image sets it to `/data/chessalyzer.sqlite`; mount a volume on `/data` to keep it.

- `GET /api/engines` lists `{ engines: [{ name, componentCount }] }`, by name. A database is given each starter
  engine once, to start from: `minimax`, and `paradise`, a pattern-based engine after PARADISE (Wilkins, 1979);
  one deleted is not given back. A database from before `paradise` existed gets it when the server next opens it.
- `POST /api/engines` with `{ name }` creates an engine with no components (201, `{ engine }`). Names follow
  the suite name rules; at most 100 engines.
- `GET /api/engines/:name` gives `{ engine: { name, rules, patterns, knowledgeSources } }`. A rule is
  `{ kind: "rule", prerequisites: [...], actions: [...] }`, each part `{ kind }` from core's vocabulary
  (`PREREQUISITE_KINDS`, `ACTION_KINDS`), with `depth` (0 to 20), `side` (`"w"`, `"b"`), `knowledgeSource` or
  `claim` where it takes one. A pattern is `{ name, variables, relations, assertions, plan }` and a knowledge
  source `{ name, parameters, patterns }` (core's `pattern.ts` has the shapes, `patternParse.ts` the limits).
  `PATCH` with `{ name?, rules?, patterns?, knowledgeSources? }` (at least one) renames it or replaces the parts
  given, and gives it back; the engine they make must read, so nothing is left naming a pattern or knowledge
  source that is gone. `DELETE` deletes it (204). At most 100 rules, and 1 to 10 of each part per rule. Engines
  kept as a bare list of rules, from before patterns, are still read.
- `GET /api/suites` lists `{ suites: [{ name, exemplarCount }] }`, by name.
- `POST /api/suites` with `{ name }` creates a suite (201). Names are trimmed, 1 to 80 characters, and unique
  (409 otherwise); at most 100 suites.
- `GET /api/suites/:name` gives `{ suite: { name, exemplars: [{ number, fen, description, checks }] } }`,
  exemplars by number and their checks in the order they were added; `description` is `null` when there is
  none.
- `PATCH /api/suites/:name` with `{ name }` renames the suite (same name rules; 409 if taken).
- `DELETE /api/suites/:name` deletes the suite and its exemplars (204).
- `POST /api/suites/:name/exemplars` with `{ fen, description? }` adds that position to the suite (201, with its
  `number` and the suite's new count). 404 for an unknown suite, 409 if the position (clocks included) is
  already in it; at most 1000 per suite. Descriptions are trimmed, at most 500 characters, and blank means
  none.
- An exemplar is addressed by its exemplar number, `/api/suites/:name/exemplars/:number`: 1 for the first one
  added to the suite, then one more than any before, never reused. `PATCH` with `{ fen?, description? }` (at
  least one; `description: null` clears it) changes it and gives back `{ exemplar }`; a new position must not
  already be in the suite (409), and checks stay as they were. `DELETE` removes it (204).
- `POST /api/suites/:name/exemplars/:number/checks` adds a check to the exemplar (201, `{ check }` with its
  `id`). A check is `{ kind: "variation", moves: [SAN, ...] }` or `{ kind: "chosen-move", move: SAN }`, and
  looks at the analysis as its last iteration left it. Moves must be legal in turn from the exemplar's position and are kept as
  normalized SAN (`Ra8` becomes `Ra8#`); a variation has 1 to 40 moves. 409 for a check the exemplar already
  has; at most 50 per exemplar. `PATCH .../checks/:id` with a check replaces that one under the same rules,
  keeping its id (200, `{ check }`), and `DELETE .../checks/:id` removes one (204).

Unknown suites and exemplars are 404s.

There are no accounts: anyone who can reach the server can add suites and exemplars.

## Web

`npm run dev` (see above) is the easy way to run the UI. To run it on its own, start the server (`npm start`)
and then `npm run dev -w @chessalyzer/web`, which serves the UI on <http://localhost:5173> and forwards `/api`
to `127.0.0.1:3001`.

The UI has seven pages: the workspace at `/` (`/?fen=<FEN>` opens it on that position), where an analysis can be
stepped through iteration by iteration; all engines at `/engines`; one engine at `/engines/<name>`, whose rules
are edited, reordered (by dragging or the arrows) and saved as they change, whose knowledge sources are edited
in place and previewed on a position, and whose patterns are listed, added (blank or a copy of a named one) and
deleted (refused while something uses them); one pattern at `/engines/<name>/patterns/<pattern>`, edited beside
a board that shows every way it matches, the picked match's pieces and squares marked; an engine page which steps through the engine
on a position one iteration at a time in the browser, showing the plans, assertions and knowledge source
matches at the node picked (core's `createStepper`, the same loop `analyze` runs,
with no budget; the rules are locked meanwhile), and which runs the engine over the suites picked, one
exemplar at a time, showing each exemplar's checks passed (core's `checkPasses`; an unfinished analysis
fails them all) and visited nodes. Results are not kept; all suites at
`/suites`, one suite at `/suites/<name>`, where its exemplars can be described, opened in the workspace or
removed, and the suite renamed or deleted, and one exemplar at `/suites/<name>/<number>`. The
workspace and exemplar boards are set up by dragging pieces around, onto them from a tray and off them; on
the exemplar page each legal position is saved as soon as it is set up, and a check is written or edited by
playing its moves on the board. They are routed in the browser: Vite's dev server, and the `web`
image's `packages/web/Caddyfile`, answer any other path with `index.html`.

## Deploy

Every push to main deploys to <https://chessalyzer.vawagners.cloud>. `.github/workflows/deploy.yml` runs the
checks above, then sends the commit to the box over an SSH key that can only run millwright's
`scripts/chessalyzer-deploy.sh` (github.com/arwagner/millwright; its README's Chessalyzer section has the
rest). On the box, `Dockerfile` builds two images: `api` (the server) and `web` (the built UI, served as static
files). Caddy sends `/api/*` to the first and everything else to the second. If the new release does not
answer an analysis request and serve the page, the box rolls back to the previous one and the workflow fails.
