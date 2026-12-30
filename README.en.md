# ServeRest API Tests – Purchase Flow

English | [Português](README.md)

API test automation for the main [ServeRest](https://serverest.dev) purchase flow using **Playwright and TypeScript**:
register a user → log in → create products → create, inspect, and close a cart.

[Stack](#stack) · [Getting started](#getting-started) · [Running tests](#running-tests) · [CI pipeline](#ci-pipeline) · [Project structure](#project-structure) · [Test scenarios](#test-scenarios) · [Quality analysis](#quality-analysis) · [Investigation challenge](#investigation-challenge) · [Evidence](#evidence)

## Stack

| Tool                                      | Version   | Purpose                                                                                    |
| ----------------------------------------- | --------- | ------------------------------------------------------------------------------------------ |
| [Playwright Test](https://playwright.dev) | 1.64      | HTTP client, fixtures, test steps, tags, parallel execution, retries, reports, and traces. |
| TypeScript                                | 6.0       | Types for requests and API responses.                                                      |
| Node.js                                   | 22+       | Test runtime; see `.nvmrc` for the reference version.                                      |
| [Faker](https://fakerjs.dev)              | 10        | Realistic Portuguese names and product data.                                               |
| ESLint and `eslint-plugin-playwright`     | 10 / 2.12 | Detect missing `await` calls, invalid tags, and other issues.                              |
| Prettier                                  | 3         | Consistent formatting.                                                                     |

## Getting started
 
The project runs on Windows, Linux, and macOS. Install Node.js 22 or later, npm, and Git.
VS Code is optional; the repository recommends the Playwright, ESLint, and Prettier extensions.
Use [nvm](https://github.com/nvm-sh/nvm) or [nvm-windows](https://github.com/coreybutler/nvm-windows)
to switch Node versions when needed.

```bash
node -v
npm -v
git --version
git clone https://github.com/LUCASCNASC/serverest-api.git
cd serverest-api
npm ci
```

`npm ci` installs the versions recorded in the lockfile. Use `npm install <package>` only when
adding or updating a dependency, and commit the updated lockfile.
Browser binaries are not required: the tests make HTTP requests, so `npx playwright install` is unnecessary.

```bash
npm run verificar   # types, lint, formatting, infrastructure tests, and inventory
npm test            # functional suite; the concurrency test is opt-in
```

## Running tests

Every test has `@regression`. Tags overlap:

| Tag                | Purpose                                               | Discovered cases |
| ------------------ | ----------------------------------------------------- | ---------------- |
| `@regression`      | Complete regression suite, including one opt-in case. | 93               |
| `@critical`        | Higher-risk purchase and cart lifecycle flows.        | 4                |
| `@smoke`           | Quick checks of essential functionality.              | 5                |
| `@desafio-tecnico` | Required purchase flow: complete or cancel.           | 2                |

```bash
npm run test:regression
npm run test:critical
npm run test:smoke
npm run test:desafio
npm test
npx playwright test tests/usuarios/usuarios.spec.ts
npx playwright test -g "cancelar a compra"
npm run report
```

`test:regressao` remains available as an alias for `test:regression`. To exclude smoke cases from
regression, run `npx playwright test --grep @regression --grep-invert @smoke` in a POSIX shell.

Other quality commands:

```bash
npm run typecheck
npm run lint
npm run format:check
npm run test:infra
npm run inventario:check
npm run lint:fix
npm run format
```

### Investigating failures

Playwright retains traces for failed tests. Run `npm run report`, open the failed test, and select
**Traces** to inspect requests and responses. Reports and traces can contain headers, tokens, and
request bodies; use disposable data and review access before sharing.

### Targeting another environment

Outside CI, if `BASE_URL` is unset, Playwright starts the pinned ServeRest `3.2.2` locally at
`http://127.0.0.1:3000`. If port 3000 is occupied, it fails rather than reusing an existing server.
In CI, `BASE_URL` must be set. To target an already running instance, set it explicitly:

```bash
# Linux / macOS / Git Bash
BASE_URL=http://localhost:3000 npm test
```

```powershell
# Windows PowerShell
$env:BASE_URL="http://localhost:3000"; npm test
```

You can explicitly select `https://serverest.dev`, but it is shared and may be reset, rate-limited,
or unavailable. Do not increase workers against the public service. Locally, Playwright retries a
failed test once and marks a test that passes on retry as flaky; CI uses zero retries.

### Opt-in concurrency test

The last-unit concurrency scenario is skipped by default: a local ServeRest 3.2.2 probe accepted
two simultaneous purchases for one unit. Run it only against a **local, isolated, disposable**
instance that is already running:

```powershell
$env:BASE_URL="http://127.0.0.1:3000"; $env:TESTAR_CONCORRENCIA="1"
npx playwright test tests/carrinhos/integridade-do-carrinho.spec.ts --grep "última unidade" --retries=0
Remove-Item Env:TESTAR_CONCORRENCIA
```

```bash
BASE_URL=http://127.0.0.1:3000 TESTAR_CONCORRENCIA=1 npx playwright test tests/carrinhos/integridade-do-carrinho.spec.ts --grep "última unidade" --retries=0
```

The test sends concurrent Playwright requests and expects only one purchase to succeed. A single
run may not trigger the race. The scenario is excluded from PR checks and monitored in a separate,
informational weekly or manual job with ten repetitions.

## CI pipeline

The [GitHub Actions workflow](.github/workflows/testes-api.yml) starts a separate local ServeRest
3.2.2 instance for each test job. The public API health check is informational and does not block
the isolated suite.

| Job                     | Trigger                       | Purpose                                                                                 |
| ----------------------- | ----------------------------- | --------------------------------------------------------------------------------------- |
| API availability        | All events                    | Informational health checks for users, products, and carts.                             |
| Lint and types          | All events                    | Runs `npm run verificar`, including infrastructure and inventory checks.                |
| Smoke                   | PR and manual selection       | Runs `@smoke` with one worker.                                                          |
| Regression              | PR, push to `main`, or manual | Two isolated shards, one worker each; PR shards exclude smoke cases.                    |
| Full nightly regression | Monday–Friday                 | Runs regression with two workers; the opt-in concurrency case remains skipped.          |
| Flaky hunt              | Sunday or manual              | Repeats regression ten times with one worker and no retries.                            |
| Concurrency             | Sunday or manual              | Repeats the opt-in race test ten times; informational result.                           |
| Dependency audit        | Sunday or manual              | Runs `npm audit --audit-level=high`; informational result.                              |
| Consolidate results     | After the jobs                | Merges available Playwright reports, warns about missing reports, and writes a summary. |
| PR comment              | Same-repository PR            | Posts or updates an informational result comment after consolidation.                   |

The weekday schedule runs at 12:00 UTC and the Sunday schedule at 13:00 UTC. Manual runs offer
`regression`, `smoke`, `desafio-tecnico`, `flaky-hunt`, `concorrencia`, and `seguranca`.
The HTML artifact `relatorio-playwright` is available under **Summary → Artifacts** for 14 days.
The PR comment needs pull-request write permission and is not posted for fork PRs. Audit failures
can indicate vulnerabilities or a query error; inspect the log.

Actions are pinned by SHA, Dependabot proposes updates, and obsolete runs for the same PR or push
group are cancelled. Scheduled and manual runs do not cancel one another. Configure `Lint e tipos`,
`Smoke tests`, and both `Regressão (shard ...)` checks as required branch checks if desired;
the public health check and report consolidation are informational.

The repository Actions variable `BASE_URL` changes only the informational availability check.
Test jobs override it with their isolated local instance.

## Project structure

```text
src/
  api/serverest.ts       API clients for users, login, products, and carts
  dados/fabrica.ts       Test-data factory
  dados/mensagens.ts     Expected API messages
  fixtures.ts            Playwright fixtures and test preconditions
  massa.ts               Resource tracking and cleanup
  verificacoes.ts        Reusable stock and JWT checks
  tipos.ts               Request and response types
tests/
  carrinhos/             Purchase flows, cart rules, lifecycle, and integrity
  usuarios/              User registration and login
  produtos/              Product validation and permissions
  smoke/                 Essential checks by resource
  cobertura-adicional.spec.ts  Authorization, validation, filters, and resource lifecycle
tests-infra/             Isolated tests for suite infrastructure
scripts/                 Local API startup and inventory verification
docs/inventario-testes.html  Test inventory (Portuguese)
evidencias/              Historical execution report and screenshots
.github/workflows/       GitHub Actions workflow
playwright.config.ts     API test configuration
```

The API clients return responses; assertions remain in the tests. Tests pass IDs and tokens
explicitly and validate status and response body together. `json()` returns `unknown`;
`jsonSucesso()` checks for a successful status and returns the declared TypeScript type, but does
**not** validate a runtime schema. Type-aware lint rules help detect missing `await` calls.

## Test scenarios

The [inventory](docs/inventario-testes.html) lists 93 discovered API cases, including one opt-in
concurrency scenario. It does not imply server code coverage or complete requirements coverage.

- **Smoke:** users, login, products, and carts, including completing and cancelling purchases.
- **Purchase flow:** register an administrator, log in, create products, create and inspect a
  cart, then complete or cancel. Completion keeps stock reduced; cancellation restores it.
- **Cart rules:** one cart per user; insufficient stock; duplicate or nonexistent products;
  malformed, missing, or deleted-user tokens; empty items; and zero or negative quantities.
  Rejected multi-item carts must not partially reduce stock.
- **Cart lifecycle and integrity:** repeated completion or cancellation does not adjust stock
  twice; a customer can buy again; customer carts stay isolated; linked products and users cannot
  be deleted; and cart prices remain unchanged after a product price update.
- **Users and products:** administrator and regular-user registration and login; invalid or
  duplicate email; required fields; invalid password; email changes; duplicate product names;
  negative values; and administrator-only product operations.
- **Additional coverage:** unauthorized product and checkout operations, password changes,
  invalid or missing fields, filters, nonexistent IDs, creation through `PUT`, and repeated
  deletion.

## Quality analysis

Each test creates its own data, using UUID suffixes for unique emails and product names. Cleanup
cancels carts, deletes products, then deletes users; resources explicitly deleted by a test are
removed from the cleanup registry. Transient cleanup errors are retried up to three times;
persistent failures are logged and attached to the report without replacing the test result.

Critical checks include cart totals and ownership, stock before and after purchase, authentication,
authorization, and isolation between customers. A cart DELETE may return HTTP 200 even when no cart
exists, so tests check the message and verify the resulting state rather than relying on status alone.

### Known risks and limits

- The API documentation examples differ from observed responses for cart cancellation and
  deletion blocked by an existing cart. Tests assert the observed status and body.
- The public API is shared; it can reset, return 429, or drop connections. Local test execution and
  CI use isolated instances by default; tests target the public service only when `BASE_URL` is set.
- The public `GET /carrinhos` lists carts, `GET /usuarios` exposes passwords, and the JWT payload
  contains email and password. These are serious privacy and security risks in a real system.
- Tokens last 600 seconds. Tests authenticate per case and normally finish within that period.
- User and product CRUD, filters, and deletion are covered but not exhaustively tested.
- Real token expiry, load testing, formal JSON Schema validation, and in-depth security testing
  (such as injection or brute-force testing) are outside this suite's scope. Dependency auditing is
  performed separately in CI. The no-token case tests rejection, not expiration behavior.
- The observed concurrency race warrants further investigation; additional input and authorization
  cases can be selected based on the contract and product risk.

## Investigation challenge

**Scenario:** a customer sometimes pays, but the order does not appear in “My Orders.” Assume no
source-code access, but production access, basic logs, and support from Product and Backend teams.
This is a hypothetical investigation, not a feature implemented by ServeRest.

First, obtain two or three real cases from Product or Support, including customer identifier,
payment time, amount, and payment method. Trace one case from payment confirmation through order
creation, ownership, and the API response used by the order screen. An existing failure provides
a concrete trail instead of relying on repeated attempts to reproduce an intermittent issue.

An initial hypothesis is that an asynchronous payment confirmation is delayed, lost, duplicated,
or processed out of order. Alternatives include a stale cache, delayed read database, status or
pagination filter, an order linked to another account, or an order created only when the customer
returns from the payment page.

1. Ask Backend whether the order exists in the API or database. If it does, inspect status,
   ownership, API output, and UI/cache behavior. If not, inspect payment-notification logs.
2. Compare affected cases by payment method, time, client application, version, and confirmation
   delay to identify a pattern.
3. Compare approved payments with created orders over a defined period to estimate impact, while
   coordinating manual reconciliation or refunds with Product and Support.

Once the cause is known, add an automated regression case for the actual failure and monitor for
approved payments without corresponding orders after an agreed interval.

## Evidence

The [historical evidence](evidencias/) records an earlier run against the public service: 26 tests
passed with zero marked flaky. It is not the result of the current 93-case suite.

- [Archived HTML report](evidencias/relatorio-html/index.html)
- [Execution log](evidencias/execucao.log)
- [Report overview](evidencias/01-visao-geral.png)
- [Challenge tag](evidencias/02-tag-desafio-tecnico.png)
- [Purchase-flow steps](evidencias/03-passos-do-fluxo-concluir.png)
- [Smoke tag](evidencias/04-tag-smoke.png)

To generate and open a current local report without overwriting the historical evidence:

```bash
npm test
npm run report
```
