# Use KV, D1 and R2 from a Blood Worker

Bind only the storage services your Worker handler uses: `KV` for
key-value reads and staged writes, `DB` for parameterised D1 SQL and
`BUCKET` for bounded R2 binary objects. Use `edda_edge.KvRequest` for
KV-backed handlers and `edda_edge.StorageRequest<State>` when a handler
needs a D1 or R2 result before choosing its next step. The public
showcase uses `KV` only for its optional evaluation ledger and exposes
no D1 or R2 fixture routes.

## Worker KV

Bind a Cloudflare KV namespace as `KV` for key-value persistence. In the
showcase evaluation ledger, `POST /api/evaluate` and
`GET /api/evaluate/stats` return 503 when `KV` is absent, while
`/api/health` and `/status` continue to work without it.

Site code declares its read keys when creating an `edda_edge.KvRequest`.
The generated Worker resumes that request handle for each read and
staged write, then closes the handle. Writes run in order: a later
failure can leave earlier writes in place, and concurrent counter
updates have no atomicity guarantee. A `put` TTL of `0` means no expiry.
Any other TTL must be at least 60 seconds, matching Cloudflare KV's
minimum `expirationTtl`. Values from 1 to 59 fail in local memory layers
and on the Worker instead of succeeding only until deploy.

Run `node js/edge_test.mjs` from the framework root after a Cloudflare
build to exercise the generated Worker locally with a KV double.
Synchronous sites retain the `edda_edge_fetch` ABI and need
`edda_edge_flush` to return encoded replies over 16 KiB without running
the handler twice.

## Write a handler

Use `edda_edge.StorageRequest<State>` when a handler needs one storage
result before it can choose the next operation — for example, reading a
D1 row to obtain the key for an R2 object. Keep a separate `State` for
each request and pass it to `edda_edge.StorageRequest.new(move state)`.
Your handler receives the mutable state and one `edda_edge.StorageResult`.
Return an `edda_edge.StorageStep` to request a host operation or finish
with `.Respond(response)`.

```blood
priv fn lookup(mut id: str, move reply: edda_edge.StorageResult) -> edda_edge.StorageStep {
    match reply {
        .Start => .D1Query {
            sql: "SELECT object_key, size FROM storage_objects WHERE id = ?",
            params: [.Text(id.clone())],
        },
        .D1Rows(rows) => .Respond(edda_edge.EdgeResponse.json(200u16, rows)),
        .D1Missing => .Respond(edda_edge.EdgeResponse.not_found("missing_record")),
        .Error(detail) => .Respond(edda_edge.EdgeResponse.text(503u16, detail)),
        _ => .Respond(edda_edge.EdgeResponse.text(500u16, "unexpected_reply")),
    }
}
```

| Step | Successful result |
| --- | --- |
| `.D1Query { sql, params }` | `.D1Rows(rows)` for a nonempty JSON array of row objects, or `.D1Missing` |
| `.D1Execute { sql, params }` | `.D1Changes(count)` from `meta.changes`, including zero |
| `.R2Put { key, bytes }` | `.R2Stored` |
| `.R2Get(key)` | `.R2Object(bytes)` including an empty vector, or `.R2Missing` |
| `.R2Delete(key)` | `.R2Deleted` once deletion completes |

Keep SQL in site code and bind user values with `D1Param.Text(str)` or
`D1Param.Integer(i64)`. Integers must fit JavaScript's safe integer range.
The Worker uses [D1 prepared statements](https://developers.cloudflare.com/d1/worker-api/prepared-statements/)
and passes parameters to `bind` in order. Decode rows into your own
`@derive(std.Json)` type with `std.json.decode<Vec<Row>>(rows)`. Limit the
rows and columns in SQL because the entire result crosses the ABI.

R2 commands carry `Vec<u8>`. The ABI encodes bytes as JSON numbers and the
Worker uses [R2's binary API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/).
The limit is `edda_edge.MAX_R2_OBJECT_BYTES` (65,536 bytes inclusive).
The Worker checks the size before calling `put` or reading a returned object
body. The HTTP request and response envelopes still use text.

## Connect the WASM exports

Follow the [compiled consumer](../tests/storage_consumer/consumer.blood).
Its [package](../tests/storage_consumer/package.blood) depends only on
`edda_edge` and has empty capability lists.

1. In `edda_edge_begin`, decode the request and return a fresh `std.hot`
   handle for the continuation. Return zero only to select a site's
   synchronous `edda_edge_fetch` path. The second argument reports KV
   availability. D1 and R2 work independently of KV.
2. In `edda_edge_resume`, take the handle's state, call `resume` with the
   handler, then restore it. The Worker starts with empty input, awaits each
   command and supplies the result to that same handle.
3. In `edda_edge_flush_step`, call `flush` on the same state. This copies
   the cached command or response into a larger buffer without replaying
   the handler or writing twice.
4. In `edda_edge_close`, drop the handle. The Worker closes it in `finally`.
   Reference these exports from your WASM entry so Blood retains them.

The handler receives `.Error(detail)` for `missing_d1_binding`,
`missing_r2_binding`, `d1_operation_failed`, `r2_operation_failed`,
`r2_object_too_large` or `invalid_storage_result`. Backend diagnostics stay
out of the reply. **Writes across services are not atomic.** If a later
command fails, reconcile any completed writes before retrying.

## Run the isolated example

From the framework root with Blood 0.0.30, Clang, wasm-ld, Brotli and
Node 22+ available, run the following commands.

```sh
blood build -o target/edda-web
./target/edda-web build --target cloudflare
node js/edge_test.mjs
```

The test compiles `storage_consumer.root` to `target/storage_consumer.wasm`
and loads it into the generated Worker with local binding doubles. Node is
only a test dependency. This run needs no credentials and makes no requests
to Cloudflare.

For a separate provider check, pair a copy of `dist/worker.mjs` with the
fixture WASM named `edda_app.wasm` in a private test directory. The fixture
has no access control. Use an isolated, access-restricted Worker and
disposable bindings. Its D1 schema is

```sql
CREATE TABLE storage_objects (
    id TEXT PRIMARY KEY,
    object_key TEXT NOT NULL,
    size INTEGER NOT NULL
);
```

Send `PUT /storage/sample` with JSON body `[0,255,128]`. Expect
`{"changes":1}`. A GET on the same path should return the array. Repeat with
`[]` to verify an empty object. DELETE removes the object and its row.
The next GET returns 404 with `missing_record`. A row referencing an absent
object yields 404 with `missing_object`. Keep the fixture out of the public
deployment and remove the isolated resources after the check.
