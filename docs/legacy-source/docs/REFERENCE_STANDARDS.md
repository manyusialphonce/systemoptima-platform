# Authoritative Reference Library

This reference index gives implementation agents and maintainers primary sources for engineering decisions. Prefer official specifications, standards bodies, and vendor documentation over blogs, copied snippets, and generated answers.

**Review rule:** check the current published version before adopting a standard. Record the version and date used in an ADR or implementation report. A reference is guidance, not proof that the product conforms.

## Google AI Studio and Gemini
- [Google AI Studio — Build apps](https://ai.google.dev/gemini-api/docs/aistudio-build-mode): Build mode, full-stack runtime, GitHub import/sync, preview, and deployment capabilities. Check current limitations and available options before relying on a feature.
- [Google AI Studio to Cloud Run codelab](https://codelabs.developers.google.com/deploy-from-aistudio-to-run): Google-authored workflow for building, testing, and deploying an AI Studio application.
- [Gemini API documentation](https://ai.google.dev/gemini-api/docs): Official API reference. Use server-side credentials and review current data handling, quotas, model availability, and pricing.
- [Google Cloud Run documentation](https://cloud.google.com/run/docs): Deployment, runtime, scaling, identity, networking, and operations reference.

## Application security and secure development
- [OWASP Top 10](https://owasp.org/Top10/): Current awareness taxonomy for major web application risks. Check the latest released edition.
- [OWASP ASVS](https://asvs.owasp.org/): Testable security verification requirements for web applications and services. The published stable version at the time this index was written is ASVS 5.0.0; re-check before use.
- [OWASP Cheat Sheet Series](https://cheatsheetseries.owasp.org/): Practical security implementation guidance.
- [NIST SP 800-218 — Secure Software Development Framework](https://csrc.nist.gov/pubs/sp/800/218/final): Secure development practices across the software lifecycle. Check NIST for revisions and supplemental profiles.
- [NIST SSDF project and publications](https://csrc.nist.gov/Projects/ssdf): Publication status, updates, and related profiles.
- [CWE](https://cwe.mitre.org/): Common Weakness Enumeration for describing software weaknesses.
- [CVSS](https://www.first.org/cvss/): Common Vulnerability Scoring System. Do not confuse severity scoring with exploitability certainty or business risk.
- [OWASP SSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html): SSRF threat and mitigation guidance.

## API and interoperability
- [OpenAPI Specification](https://spec.openapis.org/oas/latest.html): Authoritative HTTP API description specification. Pin the version used by the implementation.
- [JSON Schema](https://json-schema.org/specification): Structured data validation and schema reference.
- [OAuth 2.0 Security Best Current Practice (RFC 9700)](https://www.rfc-editor.org/rfc/rfc9700): Current OAuth security guidance; use alongside provider-specific documentation.
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110): HTTP method and status semantics.

## Accessibility and user experience
- [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/): W3C Recommendation for web accessibility. Target WCAG 2.2 AA as an engineering goal, and verify actual criteria rather than claiming conformance from automated checks alone.
- [WAI-ARIA Authoring Practices Guide](https://www.w3.org/WAI/ARIA/apg/): Accessible interaction patterns and widget behavior.
- [MDN Web Docs](https://developer.mozilla.org/): Browser platform, HTML, CSS, JavaScript, and Web API reference.

## Observability, reliability, and performance
- [OpenTelemetry documentation](https://opentelemetry.io/docs/): Vendor-neutral instrumentation and collection of traces, metrics, and logs. OpenTelemetry is not itself an observability backend.
- [Google SRE Books](https://sre.google/books/): Reliability engineering, service-level objectives, monitoring, incident response, and capacity concepts.
- [Web Vitals](https://web.dev/articles/vitals): User-centric web performance metrics and measurement guidance.
- [Chrome for Developers — Lighthouse](https://developer.chrome.com/docs/lighthouse/overview): Automated web quality audits; interpret lab data with its limitations.

## Containers, software supply chain, and CI/CD
- [Docker build best practices](https://docs.docker.com/build/building/best-practices/): Image and Dockerfile construction guidance.
- [SLSA](https://slsa.dev/): Supply-chain Levels for Software Artifacts framework and provenance concepts.
- [GitHub Actions documentation](https://docs.github.com/en/actions): CI/CD workflow and security guidance.
- [GitHub REST API — repository contents](https://docs.github.com/en/rest/repos/contents): Official API for repository file operations.
- [CycloneDX](https://cyclonedx.org/specification/overview/): SBOM and supply-chain risk specification.
- [SPDX specifications](https://spdx.github.io/spdx-spec/): Software package and license data exchange.

## Database and data protection
- [PostgreSQL documentation](https://www.postgresql.org/docs/): Official SQL, indexing, query planning, transactions, security, and operations reference if PostgreSQL is selected.
- [OWASP Database Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Database_Security_Cheat_Sheet.html): Database security guidance.
- [OWASP Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html): Secret lifecycle and protection guidance.

## How to use references
1. Start with the primary standard or official vendor documentation.
2. Identify the exact version and status: final, stable, draft, deprecated, or archived.
3. Translate relevant requirements into acceptance criteria and automated tests.
4. Record deviations and compensating controls.
5. Do not claim certification or compliance merely because a document is linked.
6. Re-check URLs and versions during implementation and before release.
7. If sources conflict, prefer the normative specification or current official documentation and document the decision.
