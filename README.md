# SYSTEMOPTIMA

**Understand. Measure. Diagnose. Optimize. Verify.**

SYSTEMOPTIMA is a Universal Developer Engineering Intelligence Platform for inspecting, assessing, securing, optimizing, and continuously improving software systems across languages, frameworks, and architectures.

## Key Capabilities

- **Authentication & Isolated Workspaces**: Salted `scrypt` password hashing, persistent `HttpOnly` cookie and HMAC-signed in-memory bearer sessions (never `localStorage`), personal and team workspaces, and server-side RBAC (`owner`, `admin`, `engineer`, `viewer`).
- **Cross-Platform Access (Web, PWA & Android)**: Installable Progressive Web App (`manifest.webmanifest`, official icons, offline indicator, safe SW updates) and Android Trusted Web Activity project (`android/`, package `com.manyusitech.systemoptima`) backed by Digital Asset Links (`/.well-known/assetlinks.json`).
- **Project Management & Ingestion**: Create projects, import public (or token-authenticated private) GitHub repositories via REST API, upload ZIP archives safely in memory, or register authorized live application URLs.
- **Project Discovery Engine**: Detects languages, frameworks, package managers, lockfiles, build systems, test directories/frameworks, API routes, database schema artifacts, CI/CD workflows, and container configurations with recorded evidence.
- **Static Source Analysis Engine**: Inspects untrusted source in memory for secret exposure (automatically redacted), insecure coding patterns, Dockerfile issues, manifest hygiene, code duplication, oversized modules, and missing tests or CI.
- **Safe Live Application Assessment**: Read-only SSRF-protected checks covering availability, HTTP status, redirect chains, TLS certificates, security headers, sensitive public path checks, latency, and sampled same-origin links.
- **Transparent Scorecards & Reports**: Nine independent engineering dimensions with explicit evidence coverage, unassessed-area reporting, and reproducible Technical & Executive report export (Markdown, JSON, and printable PDF).
- **Approval-Based Optimization Workspace**: Full workflow from recommendation to review, RBAC approval, implementation, testing, verification, and rollback tracking.
- **AI Engineering Copilot**: Server-side integration using `@google/genai` Interactions API grounded strictly in authorized workspace project evidence.

## Quick Start

```bash
npm install
cp .env.example .env
npm run dev
```

The server listens on `http://localhost:3000`.

For Android TWA build & release signing instructions, see [android/README.md](android/README.md) and [Deployment](docs/DEPLOYMENT.md).

## Routes

- `/` — Public enterprise homepage (capabilities, assessment lifecycle, principles, security & trust)
- `/register` — Account registration and personal workspace provisioning
- `/login` — Sign in to an existing account
- `/reset-password` — Request a password reset or confirm a reset token (`?token=...`)
- `/app` — Authenticated engineering intelligence workspace

## Scripts

- `npm run dev` — Start full-stack Express + Vite dev server (`tsx server.ts`)
- `npm run build` — Build production client bundle to `dist/`
- `npm start` — Run server (`tsx server.ts`)
- `npm run lint` — TypeScript check (`tsc --noEmit`)
- `npm test` — Run automated unit and API integration tests

## Documentation

- [Product Overview](docs/PRODUCT_OVERVIEW.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Security](docs/SECURITY.md)
- [Database & Persistence](docs/DATABASE.md)
- [API Reference](docs/API.md)
- [Implementation Status](docs/IMPLEMENTATION_STATUS.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Design System](docs/DESIGN_SYSTEM.md)
- [Quality Audit](docs/QUALITY_AUDIT.md)
- [Production Readiness & Release Gates](docs/PRODUCTION_READINESS.md)
