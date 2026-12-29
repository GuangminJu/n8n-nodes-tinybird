# n8n-nodes-tinybird

Community [n8n](https://n8n.io) node for the [Tinybird](https://www.tinybird.co) v0 REST API (Events NDJSON ingest, published Pipe queries, ClickHouse SQL, and Datasources), written in strict TypeScript with zero external runtime dependencies and `usableAsTool: true` for n8n AI Agent workflows.

Because it ships with no external runtime dependencies (only `peerDependencies: { "n8n-workflow": "*" }` and native Node `fetch`), it satisfies n8n Cloud's dependency requirement for verified community nodes.

## Operations

| Resource | Operation | Tinybird v0 Endpoint | Notes |
| --- | --- | --- | --- |
| **Event** | Ingest | `POST /v0/events?name={datasource}` | Single JSON object or batch (JSON array / raw NDJSON) as `application/x-ndjson`; optional `wait=true` for synchronous commit (`200`) vs async (`202`) |
| **Pipe** | Query | `GET /v0/pipes/{pipe}.json` | Key-value fields or JSON object parameters (arrays emit repeated query params; nested objects are JSON-stringified); `fullResponse` or `rows` output |
| **SQL** | Query | `POST /v0/sql` | Raw ClickHouse SQL (`text/plain`); appends `FORMAT JSON` by default when no trailing `FORMAT` clause is present, with plain-text/TSV fallback; `fullResponse` or `rows` output |
| **Datasource** | List | `GET /v0/datasources` | Optional `splitItems` to emit one n8n item per datasource |
| **Datasource** | Get | `GET /v0/datasources/{name}` | Returns datasource metadata, schema columns, engine, and statistics |

Supports multi-item execution with `pairedItem` tracking, `continueOnFail`, Tinybird error envelope parsing (`error` + `documentation`), and boundary validation before requests leave n8n (including rejecting `Date` objects in favor of ClickHouse date/datetime strings).

## Credentials (`TinybirdApi`)

- **Auth Token**: Tinybird Auth Token (`p.eyJ...` or JWT) with scopes matching your operations (`DATASOURCES:APPEND`, `PIPES:READ`, `DATASOURCES:READ`), sent as `Authorization: Bearer <token>` and password-masked in n8n.
- **Region**: All 10 Tinybird Cloud regional `api_host` endpoints (4 GCP + 6 AWS, defaulting to `https://api.tinybird.co`), plus **Custom Base URL** for dedicated clusters or Tinybird Local (e.g. `http://localhost:7181`).

The credential test calls `GET /v0/datasources`.

## Secret Handling

`ApiToken` stores the token in an ECMAScript private `#value` field, returns `[REDACTED]` from `toString()`, `toJSON()`, and `util.inspect`, and rejects whitespace/control characters. `sanitizeSecretText()` scrubs exact raw and URL-encoded tokens, `Bearer ...` headers, `p.eyJ...` patterns, and `?token=...` query strings from HTTP errors, `NodeOperationError`, and `continueOnFail` item payloads.

## Example Workflow

`examples/tinybird-realtime-analytics-workflow.json` is an importable n8n workflow exercising all 5 operations: batch NDJSON ingest into `page_views`, parameterized `top_pages` Pipe query, ClickHouse SQL summary, workspace datasources list, and `page_views` schema inspection.

## Build & Test

Requires Node.js `>=20.15.0`.

```bash
npm install
npm run typecheck
npm run build
npm test
```

`npm test` compiles the package and runs 37 `node:test` specs across 10 suites against a local `node:http` mock Tinybird v0 server (covering all 5 operations, boundary validation, hostile token-echo redaction, example workflow execution, and package contract).

## Local Install in Self-Hosted n8n

```bash
npm run build
npm pack
# Install the generated tarball into your n8n custom nodes directory (e.g. ~/.n8n/custom)
```

## License

MIT
