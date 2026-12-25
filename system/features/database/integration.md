# Database — package integration

Published documentation: [Database](https://turnzero.ai/cloud/backend-packages/database/).

Served context under FTR-L0-51; the numbered specification governs on any conflict (SPM-L0-08). The package is headless, application-scoped, cardinality one (DB-L0-05): adoption is the manifest kind, the runtime module installed as the npm package `@turnzero/database` (or the vendored copy and its build), the connection setting and the migration files. A server application calls the walk at boot. For a serverless application, the platform runs it before serving the version (DB-L0-03; cloud:DBS-L0-06). Nothing is placed.

## Adding the package

- Declare the kind: `services: [{"kind": "database"}]` in the application's admission manifest (DB-L0-01; MAN-03). Submitting the manifest provisions one database and one role for the application (DBS-L0-01) and answers the connection facts — host, database name, role name, and the setting's name — with the role credential answered exactly once, on the call that provisioned (DBS-L0-02).
- Declare the consumption: the instance file under `requirements/app_features/` pins `database@<version>` (SPM-L0-49; FTR-L0-16 names the same file for a first-party product), its Exact Package and Dependency References section recording the folder row of the vendored copy, and the manifest's `packages` member is generated from the folder manifest's rows and never authored beside them (MAN-13).
- Take the code: fetch the entry through the served `add-library-entry` skill into the project's `system/features/database/` — `prd.md`, `database.md`, `integration.md`, `package.json`, and `lib/` with the compiled boot walk and its declarations — with `system/manifest.json` recording the entry's name, version, closure hash, source commit, and fetch time (SPM-L0-49; LC-07). The copy is read and never authored in, and the registrar's `validate` MCP tool with `kind: "library"` rehashes it against its row and names any entry whose bytes moved (LC-07). The entry carries no source and no tests: the source is served compiled, and the tests are the library's own gate (FTR-L0-47; Q-235).

## Installing the runtime module

The following runtime installation is for server applications. For a serverless application, the platform runs the migration walk as described under [Boot](#boot).

- The boot walk, `lib/migrations.js`, the failover pool, `lib/pool.js`, and the migration files reader, `lib/files.js`, are served compiled as the npm package `@turnzero/database` inside the entry (FTR-L0-26; Q-235): `lib/index.js` re-exports all three, `lib/index.d.ts` beside it carries the declarations, and `package.json` names the package. The compiler that produced the folder is the platform's own pinned development dependency, and the consuming project installs none (AK-L0-30).
- The application copies the entry's `package.json` and `lib/` into `app/lib/database/`, commits that copy beside its code, declares `"@turnzero/database": "file:lib/database"` in `app/package.json`, runs `npm install`, and imports `createFailoverPool` and `bootWalk` from `@turnzero/database`, or `applyMigrations` where it runs the walk itself. The animal example imports the two in its database module. You do not need the animal example application's source code to follow this guide. A re-take of a newer version repeats the copy and the `npm install`.
- The artifact includes the copied folder, because the platform runs the artifact and builds no customer code (PLD-L0-60). The platform's image build runs `npm install` over the artifact's `package.json` and lockfile, which links the copied package as it installs the application's other dependencies.

## The connection setting

A server application receives both connection strings below. A function environment receives one database connection setting, `APP_DATABASE_URL`. It names direct port 5432 where the environment's database stands on a dedicated server, and pooler port 6432 otherwise. It uses no version's recorded port (cloud:DBS-L0-02). The platform opens its own direct connection for serverless migrations (cloud:DBS-L0-06). The process pool and startup examples below are for server applications.

- `APP_DATABASE_URL` (DB-L0-02) has the shape `postgresql://<role>:<password>@<host>:6432/<database>?sslmode=verify-full` on the pooled port, with role and password percent-encoded. New hosted server deploys use that port; cloud:DBS-L0-02 states the cases that keep direct port 5432.
- `APP_DATABASE_DIRECT_URL` always has the shape `postgresql://<role>:<password>@<host>:5432/<database>?sslmode=verify-full`. Use it for session state across transactions: session advisory locks, `LISTEN`, session-level `SET`, temporary tables kept after commit, or cursors held outside a transaction. The pool and migration walk keep reading `APP_DATABASE_URL`.
- Statements prepared by name through the protocol work through `APP_DATABASE_URL`. With `pg`, a query prepares by name only where its config carries `name`; the package passes that config through. Use `APP_DATABASE_DIRECT_URL` for SQL `PREPARE`, since a later `EXECUTE` through the pooler may reach another server connection.
- A schema change that alters a named statement's result shape can fail with `0A000`, "cached plan must not change result type". One example is `SELECT *` over a table that gains a column. The failure lasts until the pooler replaces its server connection: about 30 seconds idle or an hour busy. Restarting or deploying again with the same text does not end it. Change the text, for example by listing columns, send it unnamed, or use `APP_DATABASE_DIRECT_URL`. Other statements keep working.
- Hosted servers: the platform composes both strings from the provisioning record and vaulted credential, then injects both as secure settings. It composes a function environment's `APP_DATABASE_URL` alone. It names direct port 5432 where the environment's database stands on a dedicated server, and pooler port 6432 otherwise. An unreadable database credential refuses the deploy as `database_credential_unreadable` (DBS-L0-02; SEC-L0-07).
- Local: the turnzero command's `provision` writes `APP_DATABASE_URL` on pooler port 6432 and `APP_DATABASE_DIRECT_URL` on direct port 5432, whatever the plan. It composes them from the answered facts and writes the untracked environment file. `.env.example` carries both names alone (DBS-L0-02; SCRT-L0-01).
- The pool's maximum, `APP_DATABASE_CONNECTION_LIMIT` (the contract's Configuration): the plan's `connection_limit` as a decimal integer, which the platform injects as a plain setting beside the connection string at each deploy, promote, and restart, and the command's `provision` writes into the environment file. A process that finds it absent, as under a platform release that injects none, sizes its pool at 1.
- The process entry's one composer reads `APP_DATABASE_URL` and refuses with a message naming the setting where it is absent, never substituting silently and never reading it at module load: a data layer that opened its pool from the setting at import would have no seam for the double, so the layer takes a pool as an argument and the process entry alone composes the live one from the setting (the Test setup section). The double is the tests' and no mode of a running application (DB-L0-06); the consumer's suite proves the named refusal and its data layer over the double (the Verifying the consumer section).
- `sslmode=verify-full` is TLS with full certificate verification (DBS-L0-03; the contract's Package Contract). The `pg` driver verifies against the public roots and discards an `ssl` option passed beside the string, so pass none: the managed server's chain is publicly rooted and verification succeeds, and the token prints no driver warning where `require` printed one at every boot. libpq's encrypt-only reading is `uselibpqcompat=true&sslmode=require`; a libpq client under `verify-full` needs a root certificate (`sslrootcert`), a reading not verified in this repository; a private chain is never pinned.
- Set the client pool's maximum to the plan's `connection_limit`, which the composer reads from `APP_DATABASE_CONNECTION_LIMIT`, and never more. `submit_manifest` answers the same number beside the development pair's facts, and `read_status` beside the plan (the contract's pooling guidance). That quantity sizes the process's client pool, and the role admits twice it. On the direct port, an excess connection is refused at the server. Through the pooler, clients share server connections across both containers of a deploy; a transaction waits for one until the pooler's query-wait bound, then fails (cloud:DBS-L0-04).
- Keep the process and its requests alive across server restarts with the package's failover pool (DB-02). A restart ends its sessions. A checkout tries once; `bootWalk` alone repeats lost connections for up to 120 seconds (DB-L0-03; the contract's pooling guidance). `pg`'s pool emits `error` for an idle client whose session ended, `pg` emits `error` on a checked-out client whose session ended, and an `error` event with no listener ends the process. `createFailoverPool` installs both listeners, the pool's at once and a client's at each checkout, removed at its release. It bounds each connect at five seconds through `connectionTimeoutMillis`, so a request path answers its own error rather than waiting on the network. The statement in flight still rejects to its caller, a client whose session ended goes back to the pool with that error so the pool discards it, and the next checkout opens a new connection. The composer hands over the pool factory, which builds `pg`'s pool from the two settings the package passes, and `max`, the one place the connection limit enters; the package reads no environment variable:

```js
import pg from 'pg';
import { createFailoverPool } from '@turnzero/database';

export function openLiveDb() {
  const url = process.env.APP_DATABASE_URL;
  if (!url) throw new Error('APP_DATABASE_URL is not set');
  // The plan's connection_limit, the connections each process holds open at
  // once, which the platform injects beside the URL; 1 where the setting is
  // absent. The role admits twice it.
  const limit = process.env.APP_DATABASE_CONNECTION_LIMIT ?? '';
  const max = /^[1-9][0-9]*$/.test(limit) ? Number(limit) : 1;
  const pool = createFailoverPool({
    // settings is { max, connectionTimeoutMillis }, the two the package owns.
    connect: (settings) => new pg.Pool({ connectionString: url, ...settings }),
    max,
    onConnectionLoss: (error) => console.warn('database session ended:', error.message),
  });
  return createDataLayer(pool);
}
```

- The failover pool answers `query`, `connect`, and `end`, the `pg.Pool` surface a data layer consumes, so the layer takes it as it takes any pool, the double's among them; `pool.driverPool` is `pg`'s own pool, for what that surface does not carry. `windowMs`, 120,000 milliseconds by default, and `connectTimeoutMs`, 5,000 by default, are its two other options. A consumer that passes `pg` options of its own, such as `query_timeout`, spreads them into its factory beside `settings`.
- A client or pool that sets `statement_timeout`, `lock_timeout`, `idle_in_transaction_session_timeout`, or `options` carrying one of them or `search_path` cannot sign in through the pooled address. The server returns `08P01`: `unsupported startup parameter: statement_timeout`, `unsupported startup parameter: lock_timeout`, or `unsupported startup parameter: idle_in_transaction_session_timeout`. For `options` carrying `-c statement_timeout=...`, it returns `unsupported startup parameter in options: statement_timeout`. With `-c search_path=pg_catalog`, it returns `unsupported startup parameter in options: search_path`. Set the timeout or search path inside each transaction with `SET LOCAL`, or keep that pool on `APP_DATABASE_DIRECT_URL`, at most 4 connections, or 3 beside a direct migration client. `query_timeout` is the driver's timer in the client process, is sent nowhere, and works on both addresses. The package's own pool sets none of the four refused options.

## Migration files, the ledger, and the walk

- Ordered `.sql` files under the application's `migrations/` (DB-L0-03). The walk sorts the names and applies each the ledger lacks, so a name's sort position is its apply order; a zero-padded numeric prefix (`0001_<subject>.sql`) gives it. Non-`.sql` names are ignored.
- The ledger is `schema_migrations` (`name text PRIMARY KEY, applied timestamptz NOT NULL DEFAULT now(), sha256 text`), created by the walk when absent. The walk adds the `sha256` column where an older ledger lacks it. The file name is the ledger key, and `sha256` holds the file's content hash. An applied file is never edited or renamed — an edit refuses the walk, and a rename re-applies it; schema change is a new file (DB-L0-03). Write each file unguarded: the ledger, not an existence check in the SQL, is what makes a re-run idempotent.
- Every transaction opens with `BEGIN`, then takes `pg_advisory_xact_lock(hashtext('mark_one_database_migrations'))` before its ledger or migration statements (DB-L0-03; the contract's Integration Invariants and Default Policy). The first transaction creates, reads and checks the ledger. Each new file's transaction rechecks its row: another copy's recorded file is skipped, or a different recorded hash refuses the walk. Commit or rollback releases the lock, and the walk issues no unlock. The constants remain `MIGRATIONS_LEDGER_TABLE` and `MIGRATIONS_LOCK_KEY`.
- The consumer supplies two seams: `query`, one client's query surface, and `files`, a lister and reader over `migrations/`. Statements within one transaction must use one server connection. A pooler in transaction mode may give the next transaction another connection; the walk keeps no session state between them. The client is checked out of a pool and released with the error when the walk throws, plainly when it answers. That discards a session the server ended or a failed rollback left inside a transaction (`pg` discards a client released with an error):

```js
const client = await pool.connect();
let applied;
try {
  applied = await applyMigrations((text, values) => client.query(text, values), files);
} catch (error) {
  client.release(error);
  throw error;
}
client.release();
```

## Migration function reference

The walk module, re-exported from the package's main entry `@turnzero/database`, exports `applyMigrations(query, files): Promise<string[]>`, the error class `MigrationEditedError`, two constants, and three TypeScript types. The failover pool module, re-exported from the same entry, exports `createFailoverPool`, `bootWalk`, `isConnectionLoss`, `FailoverPoolError`, the constants `DEFAULT_FAILOVER_WINDOW_MS`, `DEFAULT_CONNECT_TIMEOUT_MS`, `BOOT_RETRY_MS`, and `FAILOVER_WINDOW_ENDED`, and its TypeScript types (the contract's DB-02); the [connection setting](#the-connection-setting) and [Boot](#boot) sections show both functions in use. It performs migration SQL through caller-supplied functions; it does not create or close a database connection (DB-L0-03). The testing module, `@turnzero/database/testing`, exports `createDatabaseDouble`, `migrationsFrom`, `encodeStatement`, `DatabaseDoubleError`, `DEFAULT_WAIT_MS`, `ALIGNED_TYPE_OIDS`, and the TypeScript types `DatabaseEngine`, `EngineResult`, `EngineField`, `EngineQueryOptions`, `DatabaseDoubleOptions`, `DatabaseDouble`, `DoublePool`, `DoubleClient`, `DoubleQueryResult`, and `DatabaseDoubleRefusal` (the contract's DB-01); the [Test setup](#test-setup) section shows its construction and assertions you can make.

The migration files module, re-exported from the same entry and from the testing module, exports `migrationsFrom(dir)`, the walk's `files` seam over a folder (the contract's DB-03). A running process passes `migrationsFrom('migrations')` to the walk as its tests do.

| Export or argument | Meaning |
|---|---|
| `query: MigrationQuery` | `(text: string, values?: unknown[]) => Promise<MigrationQueryResult>`. One client's query surface. Statements within a transaction must use one server connection; that connection may change between transactions. |
| `MigrationQueryResult` | An object with `rows: Array<Record<string, unknown>>`. The initial ledger query returns each applied file's `name` and `sha256`, the latter `null` for a row recorded before the hash. A file's row query returns `sha256` alone. |
| `files: MigrationFiles` | Supplies `list(): string[] \| Promise<string[]>` and `read(name: string): string \| Promise<string>`. The caller chooses where the files come from. |
| `MIGRATIONS_LEDGER_TABLE` | The string `schema_migrations`. |
| `MIGRATIONS_LOCK_KEY` | The string `mark_one_database_migrations`. The SQL hashes it with PostgreSQL `hashtext`. |
| `MigrationEditedError` | The rejection for a recorded file whose content changed. `code` is `migration_edited`; `file` names the file; `recorded` and `current` hold the first 12 hex characters of the recorded and the current hash; `detail` names the remedy, which the message also carries. |

Only names ending in lowercase `.sql` are selected. They are sorted using JavaScript's default string order, and names already present in the ledger are not run again. The function returns the names newly committed by this invocation, in execution order; it returns `[]` when none were needed. It does not return previously applied names or a complete ledger.

Before it runs a file, the function strips one leading byte-order mark, U+FEFF, from the text `read` answers, so a file an editor saved as UTF-8 with a BOM applies as one saved without. A U+FEFF anywhere else in the text reaches `query` as written, and the ledger records the file's name as it records any file's.

The ledger records each file's content hash: SHA-256, as lowercase hex, of the text with one leading byte-order mark stripped and each CRLF or lone CR read as LF. A checkout that rewrites line ends therefore reads the same hash.

The first transaction creates the ledger where absent, adds `sha256` where absent, reads the ledger, and checks every listed file it records. A different recorded hash throws `MigrationEditedError` before any file runs. The transaction rolls back, including its hash-column addition and any hash backfills. The remedy is a new migration file; where only development recorded the file, clear that database (`clear_development_database`) so its next migration walk applies the edited file.

A row recorded with no hash, by a version before 0.13.0, takes the current file's hash in that transaction, so an edit made before this read stays unseen. A recorded name whose file is no longer listed is skipped.

Each new file has a transaction of its own. Under the lock it first reads `SELECT sha256 FROM schema_migrations WHERE name = $1`. With no row it runs the file and inserts the name and hash. A row another copy recorded while this walk waited makes it skip the file and omit its name from the answer. A different recorded hash throws `MigrationEditedError` and rolls back that transaction. A later file's failure keeps earlier committed files and their ledger rows.

The function rejects on a file-list, file-read, or query failure without wrapping the error; `MigrationEditedError` is its one error of its own. A failed statement or commit inside a transaction attempts rollback and rethrows the original failure even if rollback fails. A failed `BEGIN` occurs before that rollback handler.

The server releases each transaction's lock at commit or rollback; the walk issues no unlock statement. The caller remains responsible for the connection's lifetime. It releases a pooled client with the rejection's error, so `pg` discards a session the server ended or a failed rollback left inside a transaction. It releases plainly when the function resolves, as [Migration files, the ledger, and the walk](#migration-files-the-ledger-and-the-walk) shows.

`applyMigrations` provides no cancellation argument, timeout, dry-run mode, down-migration function, or automatic retry; `bootWalk` is the retry across the failover window. On a server, stop startup when migration fails, as [Boot](#boot) explains.

The testing module also exports the type `DoubleQueryConfig`, the query-config object its `query` takes (the contract's DB-01).

## Boot

For a serverless application, put lowercase `.sql` files directly under `migrations/` at the artifact's root. The platform runs the package's walk at deploy, promote and rollback, before the version serves the environment (DB-L0-03; cloud:DBS-L0-06). It keeps these files beside the version's function tree and uses that version's kept files for promote and rollback. Nested folders and files without the lowercase `.sql` ending do not run. Call no migration walk from a function.

The platform opens one direct connection as the application's database role, using verified TLS, against the environment's own database. Each file commits separately. A failed walk fails the act and keeps the earlier version serving, while earlier committed files remain applied. Where none was serving, nothing serves afterwards. Rollback undoes no committed migration. A restart or platform redeploy runs no serverless migration. Neither walk increments a backend version or takes a pre-migration snapshot (cloud:DBS-L0-06).

The following startup steps and example are for server applications.

- Call the walk before `listen`. A process that cannot reach its database or complete its walk refuses to serve rather than serving without its state (the contract's Integration Invariants and Default Policy; DBS-L0-06 states the server startup walk). Concurrently starting replicas take the lock in each transaction and recheck each file under it. This order agrees with the platform's health gate (cloud:PLD-L0-63), which reads a process not yet listening as starting; once it listens, its health route answers 503 until ready, never a 4xx, then 200.
- Retry a lost connection across the failover window before refusing, with the package's `bootWalk` (DB-02). A connect the server refused and a session it ended mid-walk are what a restart produces; a refusal the server answered on a live session, such as a failed migration file or a rejected password, is not. `bootWalk(pool, files)` runs the checkout, the walk, and the release the [Migration files, the ledger, and the walk](#migration-files-the-ledger-and-the-walk) section shows, and repeats them every second while the failure is a lost connection, as `isConnectionLoss` reads it. It starts no attempt past the pool's window, 120 seconds from the first, and then rejects with the code `failover_window_ended`, the last loss its `cause`; any other failure rejects at once, unchanged. Over a pool that carries no window, the double's among them, the window is 120 seconds. The re-run is safe: each file commits with its ledger row, and commit or rollback releases its lock. The process does not listen while it waits:

```js
import { bootWalk, migrationsFrom } from '@turnzero/database';

const files = migrationsFrom('migrations');
// Rejects failover_window_ended where a lost connection outlasts the window,
// and with any other failure at once: the process then ends unlistened.
await bootWalk(pool, files, {
  onRetry: (error, attempt) => {
    if (attempt === 1) console.warn('database unreachable at boot; retrying across the failover window:', error.message);
  },
});
```

- A health route that performs one read over the connection proves, at the deploy's health gate, that the injected setting reaches the database — not only that the process answers.

## The deploy artifact

The following artifact layout is for server applications. A serverless artifact keeps its migration files at the root, as [Boot](#boot) explains.

- The artifact carries `migrations/`, the sources, the client, `package.json`, and the lockfile, and carries no environment file and no `node_modules` (PLD-L0-60; SCRT-L0-06): the platform's image build installs the declared dependencies, the runtime module among them, and runs what the artifact holds. A consumer that vendored the source carries the compiled walk in the artifact instead.

## The credential

- The role password is a name in the consumer's credentials document and a value only in the untracked environment file; it enters no requirement, no code, and no transcript (SCRT-L0-01; DBS-L0-02). A disclosed value is rotated (SCRT-L0-06).

## Verifying the consumer

The process startup and pool checks below are for server applications. The platform owns the serverless walk and its checks (cloud:DBS-L0-06).

- The service contract's conformance home is the consumer's own citing suites and the platform's recorded live probes (FTR-L0-12; DB-L0-05); the package's own suites — the walk's over a scripted session and over the double alike, and the double's own — are never run inside the consumer (FTR-L0-47's part-grain clause; FTR-L0-98).
- The consumer's suites are where these are proved: the process entry's named refusal when the setting is absent; the walk called before `listen` through `bootWalk`, and the process refusing on its rejection, the retry itself the package's own suite's proof (DB-02); `.env.example` carrying both names with no value and the environment file untracked; the artifact holding `migrations/`, `package.json`, and the lockfile (or the compiled walk, where the source is vendored) and no environment file; and the application's own data layer over the package's double (DB-L0-06; the Test setup section below), which runs the application's schema on a PostgreSQL engine in the test process, so the schema's refusals are proved on the engine rather than on a hand-written copy of them.

### Test setup

The double is the package's second runtime module, `@turnzero/database/testing` (DB-L0-06; the contract's DB-01): a pool of the `pg.Pool` shape over a PGlite engine the test constructs, the application's `migrations/` applied through the package's own walk before the factory answers. The engine is the application's development dependency and never the package's: `npm install --save-dev @electric-sql/pglite@0.5.8`, the version the contract names as proved, which the platform's image build leaves out of the production image under `npm install --omit=dev` (PLD-L0-60).

Construct one double per test file and hand its pool where the data layer takes one:

```ts
import { PGlite } from '@electric-sql/pglite';
import { createDatabaseDouble, migrationsFrom } from '@turnzero/database/testing';

const double = await createDatabaseDouble({ engine: new PGlite(), files: migrationsFrom('migrations') });
const db = createDataLayer(double.pool);
```

Use the application's own factory over a pool for `createDataLayer`; `migrationsFrom` takes the folder's path, absolute or relative to the test process's working directory. A data layer that builds its `pg.Pool` from `APP_DATABASE_URL` at module load has no seam for the double, so it takes the pool as an argument and the process entry alone composes the live one from the setting. Between cases, `await double.reset()` truncates every table but the ledger and empties the record; after the file, `await double.close()` closes the engine.

You can make these assertions over the double:

```ts
expect(await db.note(1)).toEqual({ id: '1', title: 'first' });
await expect(db.addNote('')).rejects.toMatchObject({ code: '23514' });
expect(double.statements.at(-1)).toContain('INSERT INTO notes');
expect(double.applied).toEqual(['0001_notes.sql']);
```

Rows read as node-pg answers them — an `int8` such as `count(*)` or a `bigserial` key a string, `bytea` a `Buffer`, `date` a `Date` at local midnight — and a refusal carries the SQLSTATE in `code` with the server's message and members, so a `CHECK`, a foreign key, and a unique index refuse as they refuse over the operated database. A `pool.query` or a second `connect()` issued while a client is checked out waits for its release and rejects with `session_held` past the bound, so a flow that holds a client queries through that client; a factory handed no engine rejects with `engine_required`. The contract's Verification section lists what the double does not reproduce — one session, no TLS, no connection limit, no failover, the engine's own version and time zone — and those stay the subject of the live probes.

`query` takes a text with its values or node-pg's query-config object, `{ text, values }`, with the same rows. An object asking for `rowMode: 'array'`, `types`, or `binary`, or passing a callback, rejects with a code naming the member, such as `query_row_mode_unsupported`.

## Updating and removing

- Taking a newer version is the served update skill's act (SPM-L0-49): for the installed package, `npm install` of the new version's address, the pin moved through the registrar, and the `packages` member regenerated; for a vendored copy, the folder replaced whole, the pin moved, the member regenerated, and the build re-run; the contract's Lifecycle, Migration, and Removal section states what each boundary needs (FTR-L0-49).
- Removing the declaration deprovisions nothing. The database remains until the platform's deprovisioning act (the contract's Lifecycle, Migration, and Removal; DBS-L0-08). While the provisioned database exists, the platform keeps composing the connection settings, whatever the manifest declares (DBS-L0-01; DBS-L0-02). A deployed server keeps both connection strings, and a function environment keeps `APP_DATABASE_URL` alone, until `delete_environment` or `delete_application`. A local run keeps whatever its environment file holds.
