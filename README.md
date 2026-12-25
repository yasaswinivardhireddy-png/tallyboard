# Tallyboard

[![CI](https://github.com/yasaswinivardhireddy-png/tallyboard/actions/workflows/ci.yml/badge.svg)](https://github.com/yasaswinivardhireddy-png/tallyboard/actions/workflows/ci.yml)
[![Mobile](https://github.com/yasaswinivardhireddy-png/tallyboard/actions/workflows/mobile.yml/badge.svg)](https://github.com/yasaswinivardhireddy-png/tallyboard/actions/workflows/mobile.yml)

Self-service retail analytics for web and mobile. People build dashboards, explore 1.3 million rows of sales and ask
questions in plain English, without writing SQL.

**[Try the live demo](https://yasaswinivardhireddy-png.github.io/tallyboard/)** (nothing to install, the data is synthetic)

![A dashboard with number cards, a line chart compared with last year, and bars that filter the page](docs/images/dashboard.png)

Three things to try:

1. Open **Trading overview** and press **Texas**. Every other chart follows.
2. Ask **"Why did sales drop in Texas in August?"** and a storm appears. Then ask **"weekly return rate for fresh produce in
   California since August compared to last year"**. A cooling failure stands out.
3. Switch the account to **Luis Ortega**, a regional manager. He only gets the data of his region, whatever he asks for.

| Ask, with the reading of the question shown       | Explore                                                           | On a phone                                           |
| ------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------- |
| ![A question and its answer](docs/images/ask.png) | ![A heatmap of departments and weekdays](docs/images/explore.png) | ![The web app on a phone](docs/images/phone-web.png) |

The native app has the same dashboards and questions. After a visit it also works without a connection, as on the right:

![The Android app: a dashboard, a question with its answer, and the dashboard without a connection](docs/images/android.png)

## Built with

React 19, TypeScript, Vite, Tailwind CSS, shadcn/ui, TanStack Query and Virtual, Recharts, React Native (Expo) and Node.js.

## Results

All numbers come from the automated runs in this repository. Open the latest [CI run](https://github.com/yasaswinivardhireddy-png/tallyboard/actions/workflows/ci.yml) to see them.

| What                                    | Result                                                                                                                                          |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| JavaScript for the first page           | **114 KB** gzip. Without code splitting it is 315 KB, so 64% is saved. A budget of 125 KB fails the build                                       |
| API requests in a scripted visit        | **23**, against 48 without the client cache (52% fewer)                                                                                         |
| Lighthouse, dashboard page on a desktop | **100** for performance, accessibility and best practices (median of 5). On a slow phone, performance is 97                                     |
| Accessibility                           | **0 violations** of WCAG 2.0, 2.1 and 2.2 (A and AA) that axe can detect, on every page in light and dark mode, in Chromium, Firefox and WebKit |
| Query engine                            | Same groups and numbers as SQLite on 300 random queries. The dashboards read 0.3 to 1.3 million rows per query, in 6 to 31 ms on one core       |
| Questions in plain English              | **90%** of 40 unseen questions became exactly the right query. More [below](#questions-in-plain-english)                                        |
| Tests                                   | 170 unit, component and integration tests, 12 tests of the mobile screens, and 38 browser tests in three engines                                |

## How it works

```mermaid
flowchart LR
  subgraph core["packages/core (shared TypeScript)"]
    model[Semantic model] --> spec[Query format, validated]
    spec --> engine[Columnar engine]
    spec --> charts[Chart choice, series, descriptions]
    hooks[TanStack Query hooks] --> client[Typed API client]
    service[API service] --> engine
    ask[Questions to queries] --> spec
  end
  web[Web app: React, Tailwind, shadcn/ui] --> hooks
  web --> charts
  mobile[Mobile app: React Native] --> hooks
  mobile --> charts
  client -->|HTTPS| server[Node server: sessions, CSRF, CSP, ETags]
  client -.->|live demo| worker[Web Worker]
  server --> service
  worker --> service
  service --> ask
  ask -.->|optional| llm[(Language model)]
```

The API is one function from a request to a response. The Node server puts HTTP and security in front of it. The live demo
runs the same function in a Web Worker, which is why it needs no server.

| Folder          | What is in it                                                                   |
| --------------- | ------------------------------------------------------------------------------- |
| `packages/core` | Semantic model, query engine, API service, API client, React hooks, chart logic |
| `apps/web`      | The web app                                                                     |
| `apps/mobile`   | The app for Android and iOS                                                     |
| `apps/server`   | HTTP, sessions, security headers, SQLite storage, language model client         |
| `e2e`           | Browser tests                                                                   |

### Decisions worth explaining

**A query is data, not code.** Clicks, shared links, saved dashboards and the language model all produce the same small
object, and one schema checks it. Nothing outside the semantic model can be asked for, so there is no SQL to inject.

**Server state lives in TanStack Query.** Query keys are put into a canonical form first: `Texas, Ohio` and `Ohio, Texas` are
one cache entry and one request. The result is stored together with its query, so while new data loads the old chart is
still drawn by its own rules.

**Edits are functions.** A change to a dashboard shows at once and is saved in the background. It is written as
`dashboard => dashboard`. When another tab saved first, the server answers 409, and the client applies the same function to
the newest version. Both edits survive. If saving fails, only that change is taken back, with a message.

**The address bar holds the view.** Filters, dates and queries are in the URL. A copied link shows the same numbers, "back"
undoes a filter, and invalid values in an address are ignored.

**1.3 million rows, about 40 in the page.** The Rows page fetches pages while scrolling and only keeps visible rows in the
document. A cursor makes page 500 cost the same as page 1.

**Accessible by construction.** Every chart has a text that says the total, the change, the highest and the lowest value,
and a switch to a table. Lines differ in dash pattern as well as in colour. Charts can be moved from a menu, so nobody has
to drag. In the mobile app a screen reader steps through a chart point by point.

**Honest charts.** A week with one day of data in it looks like a crash in sales, so incomplete periods are left out and
the chart says so. Days are compared with the same weekday, because shoppers come at the weekend. A change in a rate is shown
in points. Rates are computed from sums and never averaged or stacked.

**Security in layers.** The policy allows no inline script, and Trusted Types stop code from writing HTML from strings.
Every style element needs a nonce that changes with each page. The session cookie can't be read by scripts. The CSRF token
stays in memory and goes with every request, so a tab also notices when another tab has changed the account. Exported cells
that start with `=` can't become formulas.

### Questions in plain English

Rules read a question first. They need less than a millisecond, and they know when they did not understand a word. Only then
a language model is asked, if there is one. It never writes a query language. It fills in a form that is limited by a JSON
schema, and the form is checked against the semantic model. Code does what code is better at: it finds the names in the
question, also misspelled ones, works out the dates and picks the period of a trend.

The page always shows how a question was read, because an answer that can't be checked can't be trusted. The live demo uses
only the rules, since a page can't keep an API key secret.

This is how often **every** part of the query is right. The 40 held-out questions were written before they were first run and
never used for tuning. Both models are small, open and ran on the
[CPU of a CI machine](https://github.com/yasaswinivardhireddy-png/tallyboard/actions/workflows/questions.yml).

| Reader                       | Held-out, 40 questions | Development, 120 questions | Median time |
| ---------------------------- | ---------------------: | -------------------------: | ----------: |
| Rules                        |               35 (88%) |                  119 (99%) |      0.2 ms |
| qwen2.5:3b alone             |               29 (73%) |                   81 (68%) |         7 s |
| qwen2.5:7b alone             |               31 (78%) |                  105 (88%) |        22 s |
| **Rules, then either model** |           **36 (90%)** |                  118 (98%) |      0.2 ms |

One more right answer in 40 proves little. The clearer gain is that 29 of the 40 questions needed no model at all, and the
rules were right on 28 of them.

The first prompt for the models got 8% of the development questions right. It said when to refuse but not when to answer, had
no examples, and left the arithmetic with dates to the model. Only measuring it showed that.

## Run it

Node.js 22.18 or newer is all it needs.

```bash
npm install
npm run build
npm start            # http://127.0.0.1:8787
```

| Command                                 | What it does                                                           |
| --------------------------------------- | ---------------------------------------------------------------------- |
| `npm run dev`                           | API and web app with hot reload                                        |
| `npm test`                              | Engine, service, server and web component tests                        |
| `npm run test:mobile`                   | Mobile screen tests                                                    |
| `npm run e2e`                           | Browser tests (after `npm run build` and `node scripts/build-demo.ts`) |
| `npm run bundle`                        | Bundle sizes and budget                                                |
| `npm run android -w @tallyboard/mobile` | The app on an Android emulator, with the server running                |

To let a language model read the questions, point the server at any OpenAI-compatible endpoint, for example a local
[Ollama](https://ollama.com):

```bash
ASK_BASE_URL=http://127.0.0.1:11434/v1 ASK_MODEL=qwen2.5:7b npm start
```

## How it is tested

- **Engine:** random queries are run on the engine and on SQLite, and every number has to agree.
- **Web and mobile screens** run against the real API service and not against mocks, so a change in the API breaks them.
- **Browsers:** the main paths, keyboard-only use, two tabs editing one dashboard, an account changed in another tab, a lost
  connection, script injection, forged requests from another site, and a 320-pixel screen.
- **Phones:** the release build is installed on an Android emulator and an iOS simulator and used like a person would. On
  Android this includes airplane mode followed by a restart.

## Limits

- The data is synthetic, and the accounts have no passwords. A real deployment would use single sign-on.
- The engine keeps all rows in memory. That is right for millions of rows. For billions, the same query format would be
  translated to a warehouse such as BigQuery.
- Automated checks find only part of all accessibility problems. The app has not been tested by people who use assistive
  technology every day.
- The mobile app has run on an emulator and a simulator, and is not in the app stores.

MIT licensed.
