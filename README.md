# Scalable QA Automation

A public reference architecture for scalable test automation across large mobile and web ecosystems, built around **Agentic AI**, **Hub-and-Spoke distribution**, and **MCP-based device verification**.

> This repository is a sanitized, personal portfolio version of an automation architecture I designed and governed for a multi-app digital ecosystem. No proprietary code, internal URLs, or production application assets are included.

## Architecture at a glance

- **Hub-and-Spoke distribution** — shared automation backbone (keywords, listeners, conventions) distributed to 40+ application repositories (4,000+ test scenarios) via Git submodules.
- **Namespace isolation** — all shared content lives under a dedicated namespace so it never collides with local team assets.
- **Agentic AI lifecycle & HITL guardrails** — AI-assisted requirement analysis, human-in-the-loop Draft-Review approval gates, test-case generation, self-healing automation, real-UI anti-false-positive validation, and defect traceability.
- **MCP & real-device layer** — connects Playwright (Chrome & Firefox), Android ADB, wireless iOS (CoreDevice/WDA), and Atlassian/Figma knowledge sources into AI agent workflows.
- **Stakeholder evidence reporting** — ultra-lightweight (~75% compressed, `<1 MB`) standalone HTML reports with WebP screenshots, Safari-ready H.264 video, and async email acknowledgment.

## Impact metrics

- 40+ apps (4,000+ test scenarios) on a single automation backbone
- 85%+ automation coverage on critical user journeys (up to 100% on key web touchpoints)
- Up to 90% reduction in test creation time (20 min → ~2 min per test case; 10–40s AI failure triage)
- 3.5x tester throughput improvement (7 → 25 test cases per tester per day)

## Repository layout

```
scalable-qa-automation/
├── docs/
│   └── architecture/
│       ├── 01-hub-and-spoke-design.md
│       ├── 02-agentic-ai-testing-playbook.md
│       └── 03-mcp-integration.md
├── keywords/
│   └── common/
│       └── README.md
├── test-listeners/
│   └── README.md
├── samples/
│   ├── demo-test-case.md
│   └── dummy-page-objects/
│       └── README.md
├── demos/
│   └── web-playwright/
│       ├── tests/
│       │   └── login.spec.js
│       ├── playwright.config.js
│       ├── package.json
│       └── README.md
└── .github/
    └── workflows/
        ├── sample-ci-cd.yml
        └── playwright-demo.yml
```

## Live demos

- **Web Playwright Demo** (`demos/web-playwright/`) — runnable end-to-end tests against the public [SauceDemo](https://www.saucedemo.com) site, with GitHub Actions CI.

## Tech stack

Playwright (Chrome & Firefox) · Appium (Android & iOS WDA/CoreDevice) · Katalon Studio · Selenium · API & DB Testing · Python (FastAPI) · Node.js · Java · Groovy · TypeScript · Jenkins · GitLab CI · Docker · GitHub Actions · SSE · SQLite · FFmpeg · MCP

## License

MIT — free to use as a reference or starting point for your own framework.
