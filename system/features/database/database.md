---
package: database
prefix: DB
version: 0.16.4
license: Apache-2.0
supersedes: [database@0.1.0, database@0.2.0, database@0.2.1, database@0.2.2, database@0.2.3, database@0.2.4, database@0.2.5, database@0.3.0, database@0.4.0, database@0.4.1, database@0.4.2, database@0.4.3, database@0.4.4, database@0.4.5, database@0.4.6, database@0.5.0, database@0.5.1, database@0.5.2, database@0.6.0, database@0.7.0, database@0.8.0, database@0.8.1, database@0.8.2, database@0.9.0, database@0.9.1, database@0.9.2, database@0.10.0, database@0.10.1, database@0.10.2, database@0.11.0, database@0.11.1, database@0.11.2, database@0.12.0, database@0.12.1, database@0.13.0, database@0.13.1, database@0.13.2, database@0.14.0, database@0.14.1, database@0.15.0, database@0.16.0, database@0.16.1, database@0.16.2, database@0.16.3]
description: A provisioned, operated PostgreSQL database an application declares in its manifest and reaches over the PostgreSQL wire protocol.
scope: application
cardinality: one
platforms: [server]
backend: operated
dependencies: []
surfaces: []
slots: []
configuration: []
operations: []
events: []
invariants: []
out_of_scope: []
---

# Database — package L1 entry point

## Package Contract

The contract is the adoption contract the package PRD states — declare the manifest kind, hold the migration files, read the named connection setting, speak PostgreSQL over TLS — with the platform's database service behind it (cloud:DBS-L0-01; the protocol rule SVC-L0-02). The package defines no operation vocabulary of its own: SQL over the wire is the whole act surface, which is the point. TLS is required (DBS-L0-03), selected by `sslmode=verify-full` in the connection string: the `pg` driver reads that token as full certificate verification against the public roots, discarding any `ssl` option a caller passes beside the string, and connects, because the managed server's chain is publicly rooted; a libpq client reads `verify-full` as verification against a root certificate it must be given (`sslrootcert`), a reading not verified in this repository, and a consumer on `pg` that wants libpq's encrypt-only reading passes `uselibpqcompat=true&sslmode=require`. A client that pins a private chain would refuse some managed servers' chains. The package ships its runtime reference modules, `platforms: [server]` their declared execution home (FTR-L0-26; FTR-L0-47): the boot migration walk (`lib/migrations.js` — DB-L0-03), the ledger and lock mechanics as importable code, the connection's query surface and the migration files injected by the application, served as the main entry of the npm package `@turnzero/database`; and the test double (`lib/testing.js` — DB-01), a pool of the `pg.Pool` shape over a PGlite engine the test injects, the application's migration files applied through the walk, served at the package's `testing` subpath, `@turnzero/database/testing`, imported by an application's tests alone and never by its running process.

A third runtime reference module, the failover pool (`lib/pool.js` — DB-02), is re-exported from the main entry beside the walk. It composes the application's live pool over the driver pool the application's factory builds, installs the listeners that keep a process alive when a restart ends its sessions, and retries the boot walk across the failover window.

A fourth runtime reference module, the migration files reader (`lib/files.js` — DB-03), is re-exported from the main entry and from the testing subpath. A running process reads its migration folder with it, and its tests read the same folder through the same function.

## Scope and Cardinality

Application-scoped, cardinality one: one database per environment of the application at this version, the application's connection setting naming its own environment's database (cloud:DBS-L0-01). A further database for one environment is a contract change of this package, never a second instance.

## Dependencies

None — `dependencies: []` is the explicit closure answer (FTR-L0-25). The package references no other library package.

## Configuration

Three settings for a server application. `APP_DATABASE_URL` and `APP_DATABASE_DIRECT_URL` are secure connection strings. The platform injects both for a deployed server, and the command's `provision` writes both locally (DB-L0-02). On a hosted server deploy, `APP_DATABASE_URL` names the transaction-mode pooler on port 6432, apart from the cases cloud:DBS-L0-02 keeps on direct port 5432. The unlimited plan and a dedicated database server use the direct port at every server act (cloud:DBS-L0-02). Otherwise promote, rollback and restart keep the server version's recorded port, and no recorded port means direct. `APP_DATABASE_DIRECT_URL` always names the direct port. Locally, `APP_DATABASE_URL` names port 6432 and `APP_DATABASE_DIRECT_URL` names port 5432, whatever the plan (cloud:DBS-L0-02).

The server's pool and startup walk read `APP_DATABASE_URL`. Use `APP_DATABASE_DIRECT_URL` for work that must keep one server connection across statements, including session locks, `LISTEN` and session-level `SET`.

A function environment receives one database connection setting, `APP_DATABASE_URL`. It names direct port 5432 where the environment's database stands on a dedicated server, and pooler port 6432 otherwise. It receives no `APP_DATABASE_DIRECT_URL` and uses no version's recorded port. The platform's serverless migration walk opens its own direct connection (cloud:DBS-L0-02; cloud:DBS-L0-06).

The server's client pool maximum is `APP_DATABASE_CONNECTION_LIMIT`: the plan's `connection_limit` (cloud:DBS-L0-04), which the platform injects beside the connection strings and the command's `provision` writes locally, a process reading 1 where it is absent. No other configuration exists at this version.

The front matter's `configuration` member is nonetheless `[]`, because FTR-L0-62 admits only the contract's own identifiers there, and no DB-nn statement of this contract declares these settings. The product statement DB-L0-02 names the connection strings.

## State and Data

The application defines its own tables and evolves them through migration files. The package's migration helper also creates `schema_migrations` in that database to record applied files and their content hashes; this is the ledger name exported by the helper. It defines no application business tables.

## Services and Credentials

The platform's database service provisions, operates, backs up, and meters the database (cloud:DBS-L0-01; cloud:DBS-L0-05; cloud:DBS-L0-07). The one credential is the role password the platform mints and holds; it reaches the application only through the connection settings, is named and never valued in requirements (SCRT-L0-01), and rotates by the platform's own act when that act arrives. The billable unit is the platform's daily size-and-activity sample.

## Operations and Events

The package defines no management actions or emitted events. Applications execute SQL through a PostgreSQL driver. The shipped `applyMigrations` helper and its arguments, results, and failure behavior are documented in `integration.md`.

## Surfaces and Slots

Stub — headless: no surface, no slot.

## Integration Invariants and Default Policy

A server application reads `APP_DATABASE_URL` and applies migrations at boot before serving. A process that cannot reach its database or complete its startup walk refuses to serve.

For a serverless application, the platform runs the package's walk before the version serves at deploy, promote or rollback (DB-L0-03; cloud:DBS-L0-06). It reads the lowercase `.sql` files directly under the artifact's root `migrations/` folder, keeping them beside the version's function tree for promote and rollback. A function never calls the walk. The platform opens one direct connection as the application's database role, with verified TLS. A failed walk fails the act and keeps the earlier version serving. Where none was serving, nothing serves afterwards. Earlier files committed by that walk remain applied. A rollback undoes no committed migration. Restart and platform redeploy run no serverless migration.

Each transaction of the walk takes `pg_advisory_xact_lock(hashtext('mark_one_database_migrations'))` before its ledger or migration statements (DB-L0-03). The key is the shipped walk's exported constant, deliberately naming no application. Each file's transaction rechecks its ledger row under that lock, so concurrent replicas apply it once. Commit or rollback releases the lock. The walk runs on the direct port or through a pooler in transaction mode, with no session state held between transactions.

Pooling guidance for server applications: the application opens one connection pool whose maximum is its plan's `database-connection-limit` quantity (cloud:DBS-L0-04; the quantity cloud:PRC-L0-16 serves) and never more. `submit_manifest` answers it as `connection_limit` beside the development pair's facts, and `read_status` beside the plan. It is the connections each process of the application holds open at once.

The role's CONNECTION LIMIT is twice that quantity, the second half for a deploy, which runs the previous and the new container against the role at once. An environment runs as one process otherwise (cloud:PLD-L0-63). On the direct port, an excess connection is refused `too many connections for role`. On the pooled port, client connections share server connections for the role and database, across both containers during a deploy. A transaction waits for a server connection until the pooler's query-wait bound, then fails (cloud:DBS-L0-04). A client pool larger than the quantity is therefore not refused at once; the package's guidance still sets its maximum to the quantity and never more.

The pool reads its maximum from `APP_DATABASE_CONNECTION_LIMIT` at the process entry's composer, never at module load, and reads 1 where the setting is absent. The platform injects it at each deploy, promote, and restart. A running process keeps the value it started with, so a plan change reaches the pool at the environment's next deploy, promote, or `restart_application` with no code edit (cloud:PLD-L0-63; cloud:DBS-L0-04).

The pool makes each checkout once, under a connect bound of five seconds by default; a request answers that attempt's error. `bootWalk` alone repeats a lost connection's checkout and walk every second, starting no attempt past the 120-second failover window. The window is for a production server's restart, or its failover where the server has a standby.

## Lifecycle, Migration, and Removal

Taking the current version replaces the vendored copy of `features/database/` whole with the served closure, refreshes the application's copy of the entry's `package.json` and `lib/` where the application holds one (FTR-L0-26), and needs no consumer edit unless an entry below says otherwise (SPM-L0-49; LC-04; FTR-L0-49). The entries below record each boundary at which a promise moved or at which the route by which the library delivers the package's compiled modules changed, in version order; the front matter's `supersedes:` list enumerates the versions taken.

0.2.0 moved the minor part: the boot migration walk ships as the package's runtime module. An application holding its own boot walk re-points it onto the package's `applyMigrations` (one connection's query surface and its migration files the arguments); the ledger table name matches the convention the hand-written walks used, so an existing ledger is read as-is and no data act rides the move, while the advisory lock key becomes the package constant — during a rolling deploy an old replica still locking under a hand-chosen key lands as one replica's refused boot rather than a double apply.

Removing the package from an application deprovisions nothing: the database stands until the platform's deprovisioning act. The adopting agent's integration guidance is this package's `integration.md`; no `prompt.md` exists (Q-217).

### Migration to 0.3.0

0.3.0 moved the minor part: DB-L0-03 states that the migration walk's session advisory lock is taken on a connection to the server's direct port and never through a pooler in transaction mode, and the Integration Invariants and Default Policy section gained the pooling guidance. The reference walk's behaviour is unchanged. A consumer of 0.2.5 confirms that the connection its walk uses reaches the direct port and sizes its pool from the served quantity; no instance-file edit is needed.

### Migration to 0.4.0

0.4.0 moved the minor part: DB-L0-01 and DB-L0-05 state that the platform provisions one database and one role per environment of the application at manifest submission, where 0.3.0 stated one database and one role for the application, so the development environment holds a database of its own apart from the production one (cloud:DBS-L0-01). The reference walk's behaviour is unchanged. A consumer of 0.3.0 changes nothing: its one setting, `APP_DATABASE_URL`, names its own environment's database, injected by that environment's deploy for a hosted process and set by the developer from the provisioning answer for a local one (DB-L0-02).

### Migration to 0.4.1

0.4.1 moved the patch part, the text of three promises corrected with the delivered behaviour unchanged: the Package Contract's TLS token is `sslmode=verify-full` in place of `sslmode=require`, the `pg` driver reading both tokens as full verification against the public roots; DB-L0-01 states that the development environment's database and role are provisioned at manifest submission and the production environment's at the first promote, where 0.4.0's text placed both at the submission (cloud:DBS-L0-01; cloud:PLD-L0-44); and the Integration Invariants section's pooling guidance names the role's CONNECTION LIMIT on the server's direct port as the bound a client meets, where 0.4.0's text presumed the server pooler in the path, and sizes the pool for a deploy's overlap. A hosted consumer changes nothing; a consumer that composes the string locally uses the new token, and one on a libpq client under `verify-full` supplies a root certificate.

### Migration to 0.4.3

0.4.3 moved the patch part: the route by which the library delivers the migration walk changed, and no promise of this contract moved (FTR-L0-100; Q-235). The library entry serves the package's runtime modules compiled, as the npm package `@turnzero/database` in the entry's `lib/` folder with its `package.json` beside it, and serves neither the TypeScript source under `reference/` nor the `tests/` folder (FTR-L0-26; FTR-L0-47; FTR-L0-101); the tarball served at `https://turnzero.ai/packages/` under the retired Q-233 stays as published history and is not updated. The modules' behaviour is unchanged. A consumer of 0.4.2 that installed the tarball by its address copies the entry's `package.json` and `lib/` from its vendored copy into its application's `lib/database/` folder, declares the dependency as `"@turnzero/database": "file:lib/database"` in place of the address, runs `npm install`, and includes the `lib/` folder in its deployable artifact; its imports by the npm name are unchanged. A consumer that imported the source module by a relative path into its vendored copy makes the same copy and declaration and imports `@turnzero/database` instead.

### Migration to 0.5.0

0.5.0 moved the minor part: a new promise, the test double (DB-L0-06; DB-01) — a second runtime reference module served compiled as `lib/testing.js` with its declaration at the package's `testing` subpath, `@turnzero/database/testing`, the generated `package.json` naming that subpath in its `exports` map, and the main entry unchanged (FTR-L0-26; FTR-L0-47; FTR-L0-100). The boot walk's behaviour is unchanged. A consumer of 0.4.6 changes nothing: its setting, its migration files, its walk call, and its imports from `@turnzero/database` stand as they are, and its copy under `app/lib/database/` is refreshed as any take refreshes it. A consumer that takes the double installs `@electric-sql/pglite` as a development dependency at the version the contract names as proved, imports `createDatabaseDouble` and `migrationsFrom` from `@turnzero/database/testing` in its tests, constructs the double once per test file over a PGlite instance and its `migrations/` folder, hands `double.pool` where its data layer takes a pool, resets between cases, and closes the double after the file; the Test setup section of `integration.md` shows the composition, and no instance-file edit is needed beyond the pin's move.

### Migration to 0.6.0

0.6.0 moved the minor part: the boot walk rejects with its unlock's failure where nothing earlier failed, where 0.5.2 suppressed that failure and answered the names it applied; the files the walk committed stay applied and recorded, and where an earlier failure propagates that failure is still the rejection (DB-L0-03; `integration.md`, the Migration function reference). A consumer of 0.5.2 whose boot refuses to serve on a rejected walk keeps working with no code change. A consumer that checks the walk's connection out of a pool changes its release to the pattern the integration guide's Migration files, the ledger, and the walk section shows: the rejection's error when the walk rejects, `client.release(error)` on `pg`, and a plain release when the walk answers. No instance-file edit is needed beyond the pin's move.

### Migration to 0.7.0

0.7.0 moved the minor part: the Integration Invariants and Default Policy section's pooling guidance sets the client pool's maximum to the plan's `database-connection-limit` quantity itself — the connections each process holds open at once, answered as `connection_limit` by `submit_manifest` and `read_status` — where 0.6.0 sized a pool that must never be refused during a deploy to half the quantity rounded down (cloud:DBS-L0-04; cloud:PLD-L0-63). The reference walk and the test double are unchanged. A consumer of 0.6.0 that halved changes nothing, its pool already the new quantity on every plan; one that pooled the whole role limit sets its pool's maximum to `connection_limit` (`integration.md`, the connection setting).

### Migration to 0.8.0

0.8.0 moved the minor part: the boot walk strips one leading byte-order mark, U+FEFF, from each migration file's text before it runs the file, where 0.7.0 passed the mark to the server with the text (DB-L0-03; `integration.md`, the Migration function reference). A U+FEFF elsewhere in a file is passed as written, and the ledger records the file's name as before. The test double applies files through the same walk. A consumer of 0.7.0 changes nothing: a file saved without a mark applies as before, and one saved with a mark now applies. No instance-file edit is needed beyond the pin's move.

### Migration to 0.9.0

0.9.0 moved the minor part: a new configuration value with a default, `APP_DATABASE_CONNECTION_LIMIT`, the client pool's maximum, which the platform injects beside `APP_DATABASE_URL` and the local run's setup writes locally (the Configuration section; cloud:DBS-L0-04). The integration guide's composer reads it and reads 1 where it is absent. The reference walk and the test double are unchanged. A consumer of 0.8.2 changes nothing: a pool sized from `connection_limit` in its code keeps working. One that takes the composer's reading gets a plan change at the environment's next deploy, promote, or `restart_application` with no code edit. No instance-file edit is needed beyond the pin's move.

### Migration to 0.9.2

0.9.2 moved the patch part under FTR-L0-100's correction clause, and the behaviour the published closure delivers is unchanged. DB-L0-06 and DB-01 named the test double by its TypeScript source, which the published closure has never served. DB-L0-03 named the boot walk by its TypeScript source, and DB-L0-05 placed the two modules' suites in a folder, neither of which the published closure has served since 0.4.3. DB-L0-03, DB-L0-06, and DB-01 now name the compiled modules the consumer imports, and DB-L0-05 names the suites by what they prove. A consumer of 0.9.1 changes nothing: the vendored copy is replaced whole.

### Migration to 0.10.0

0.10.0 moved the minor part: a new promise, the failover pool (DB-02), a third runtime module served compiled as `lib/pool.js` and re-exported from the main entry. The walk and the test double are unchanged. A consumer of 0.9.2 changes nothing: its composer, its two listeners, and its boot loop keep working. One that takes the pool replaces its composer's pool, its listeners, its connect bound, and its boot loop with `createFailoverPool` and `bootWalk`, its composer still reading `APP_DATABASE_CONNECTION_LIMIT` and handing it over as `max`, as `integration.md` shows. No instance-file edit is needed beyond the pin's move.

### Migration to 0.11.0

0.11.0 moved the minor part: a new promise, the migration files reader (DB-03), a fourth runtime module served compiled as `lib/files.js` and re-exported from the main entry and the testing subpath. Its `migrationsFrom(dir)` is the function 0.10.2 served on the testing subpath alone, and that subpath still exports it (DB-01). The walk, the failover pool, and the test double are unchanged. A consumer of 0.10.2 changes nothing. A running process that reads its migration folder with a reader of its own may import `migrationsFrom` from `@turnzero/database` in its place.

### Migration to 0.11.1

0.11.1 moved the patch part, restoring DB-01's promise that a statement the engine refuses rejects with the engine's error unchanged. The test double now sends a `boolean` parameter to the engine as node-pg sends it, its text, so a value a boolean column cannot read rejects with `22P02` as over the operated database. 0.11.0's double let the embedded engine's own serializer judge the value first, which threw an error carrying no SQLSTATE, so a service under the double answered 500 where it answers 400 over PostgreSQL. A consumer of 0.11.0 changes nothing: the vendored copy is replaced whole.

### Migration to 0.11.2

0.11.2 moved the patch part under FTR-L0-100's correction clause, and the behaviour the published closure delivers is unchanged. The Configuration section now says why the front matter's `configuration` member is `[]`: FTR-L0-62 admits identifiers alone there. DB-L0-01 now names both moments production's database is provisioned: the first promote, or the first production deploy of an application with one environment (cloud:DBS-L0-01). A consumer of 0.11.1 changes nothing: the vendored copy is replaced whole.

### Migration to 0.12.0

0.12.0 moved the minor part: the test double's `query`, on the pool and on a checked-out client, takes node-pg's query-config object beside the text form (DB-01). 0.11.2 took `(text, values?)` alone and ran an object as if it were text, so a call such as `pool.query({ text, query_timeout })` failed under the double and ran over the operated database.

Values given beside the object replace its own, as node-pg reads them. A `name` or `queryMode: 'extended'` runs the text through the extended protocol, and `query_timeout` and `portal` are accepted. `rowMode: 'array'`, `types`, `binary`, a callback, a submittable, and an object with no string `text` reject with a `DatabaseDoubleError` whose code names the member.

The testing module exports the type `DoubleQueryConfig`, and the failover pool module exports `DriverQueryConfig`, its `query` typed to take the object it already handed to the driver unchanged (DB-02). A consumer of 0.11.2 changes nothing: the vendored copy is replaced whole, and a test that passed a query-config object now runs it.

### Migration to 0.12.1

0.12.1 moved the patch part, and the behaviour the published closure delivers is unchanged. The Configuration section and the integration note's connection setting name the command that writes the local settings by its released name, `turnzero`, which replaced `turnzero-cloud` at the switch release (cloud:PLD-L0-94). A consumer of 0.12.0 changes nothing.

### Migration to 0.13.0

0.13.0 moved the minor part: the boot walk records each applied migration file's content hash in the ledger and refuses to start where a recorded file was edited (DB-L0-03). 0.12.1 compared names alone, so a file edited after a database recorded its name never ran again there, and nothing said so.

At its next start the walk adds the column `sha256 text` to `schema_migrations` under its lock, and the platform runs nothing. A row recorded by 0.12.1 or earlier takes the current file's hash at that start, so an edit made before the upgrade stays unseen. The hash strips one leading byte-order mark and reads each CRLF or lone CR as LF, so a Windows checkout reads the hash of the commit.

Where a recorded file's hash differs, the walk throws `MigrationEditedError` before any file runs, naming the file and both hashes' first 12 hex characters, and the application refuses to serve. The remedy is a new migration file for the change. Where only the development database recorded the edited file, clear the development database (`clear_development_database`) so the next start applies it. A consumer of 0.12.1 whose applied files are unedited changes nothing: the vendored copy is replaced whole.

### Migration to 0.13.1

0.13.1 moved the patch part, and the behaviour the published closure delivers is unchanged. The package's documents cite the platform's database service by the statements that state it (cloud:DBS-L0-01; cloud:DBS-L0-05; cloud:DBS-L0-07), the catalog row they cited having retired into them. A consumer of 0.13.0 changes nothing.

### Migration to 0.14.0

0.14.0 moves the minor part: the walk changes from a session advisory lock to a transaction advisory lock, and `APP_DATABASE_DIRECT_URL` is a new secure setting (DB-L0-02; DB-L0-03; FTR-L0-100). The walk issues no unlock, so an unlock failure can no longer reject it.

Take the new copy through the library's usual update steps and deploy. Startup code does not change, and no command runs by hand on the database. The pool and walk keep using `APP_DATABASE_URL`. Both connection settings name the direct port and have equal values at this version.

A copy on an earlier version may run beside it. Both locks use the same key, and PostgreSQL makes session and transaction locks on that key wait for each other. Each new file's transaction rechecks the ledger and skips a file another copy recorded.

### Migration to 0.14.1

0.14.1 moves the patch part under FTR-L0-100's correction clause, and the published closure's behaviour is unchanged. The failover window is stated for a production server's restart and stays 120 seconds, replacing the text that gave that interval to a production standby's answer after failover. A consumer of 0.14.0 changes nothing: the vendored copy is replaced whole.

### Migration to 0.15.0

0.15.0 moves the minor part: a new hosted deploy serves `APP_DATABASE_URL` on the transaction-mode pooler, while `APP_DATABASE_DIRECT_URL` keeps the direct port (DB-L0-02; cloud:DBS-L0-02). A version of an application deployed before this change keeps the port it was served on across promote, rollback and restart (cloud:DBS-L0-02). That statement also gives the cases that keep the direct port. The turnzero command's provision writes a local run's two settings; their ports follow that command's releases. At this release, both name the direct port. A deploy refuses Database below 0.14.0 and, where its target holds a database, an unreadable library copy. Its answer carries a notice naming the pooled setting's limits.

A consumer of 0.14.x changes nothing in the package's own pool or migration walk. Consumer code that holds session state across transactions uses `APP_DATABASE_DIRECT_URL` instead, including session locks, `LISTEN` and session-level `SET`.

Two text corrections ride this version under FTR-L0-100's correction clause; reference code is unchanged. DB-L0-03, this contract and the integration note now distinguish each checkout's single bounded attempt from `bootWalk`'s retry window. The 0.14.1 migration entry names the standby text it replaced. The consumer's request path still answers its own connect error; only its boot walk repeats across the window.

### Migration to 0.16.0

0.16.0 moves the minor part under FTR-L0-100: DB-L0-03 adds the platform's serverless migration walk before serving at deploy, promote and rollback. The walk uses the package's existing ledger, transaction lock and edited-file refusal. A function environment receives `APP_DATABASE_URL` alone. It names direct port 5432 where the environment's database stands on a dedicated server, and pooler port 6432 otherwise (DB-L0-02; cloud:DBS-L0-02). The platform opens its own direct connection for migrations (cloud:DBS-L0-06).

A consumer of 0.15.0 changes nothing in its package code or server startup. To adopt the serverless path, keep the SQL files directly under the artifact's root `migrations/` folder and call no migration walk from a function. The platform keeps the version's files for promote and rollback. A failed walk keeps the earlier version serving, while earlier files committed by that walk remain applied. Where none was serving, nothing serves afterwards. Rollback undoes none of them. Neither walk increments a backend version or takes a pre-migration snapshot.

### Migration to 0.16.1

0.16.1 moves the patch part as a correction. `bootWalk` rechecks the failover deadline after every retry wait. No new attempt starts past the window. A consumer of 0.16.0 changes nothing unless it expected an attempt after that deadline.

### Migration to 0.16.2

0.16.2 corrects the wording of DB-01 under FTR-L0-100. The old text suggested that the test double always reports the same error codes as a managed database. The double still passes through the test engine's error unchanged. Check version-dependent error codes on the managed server your application uses. For example, PostgreSQL 18 returns SQLSTATE `23001` for a `RESTRICT` foreign-key violation. The test double behaves as it did in 0.16.1.

### Migration to 0.16.3

0.16.3 is a patch correction under FTR-L0-100. At startup, the Database package checks whether the migration ledger already has its `sha256` column. It asks PostgreSQL to add the column only if it is missing. An account export can therefore run alongside that check on an up-to-date ledger. A consumer of 0.16.2 changes nothing.

### Migration to 0.16.4

0.16.4 is a patch correction under FTR-L0-100. Delivered behaviour is unchanged. DB-L0-03 said the 120-second window is for a production server to answer again after a restart. A server that has a standby fails over to it, and the statement now names a failover beside a restart and a zone loss. The window stays 120 seconds. A consumer of 0.16.3 changes nothing.

## Verification

Operated-backend (FTR-L0-12): the service contract ships no package-local tests. Its conformance lands in the operating consumer's citing suites and the platform's recorded live probes. The four runtime reference modules' conformance is package-local, with no live database in the loop (FTR-L0-47).

The walk's shared cases run over a scripted session and the double's recorded PGlite session. Both legs hold the same recorded statements and returned names. A case only one leg can express is marked for it and listed under `Untested` (SPM-L0-54; SPM-L0-55).

A scripted transaction-mode pooler additionally shows two concurrent walks apply each file once, in name order. The failover pool's suite proves `bootWalk` over the same pooler (DB-02).

The double's suite holds its own cases, cited to DB-01, with one engine per file. These cover the pool surface, exclusive checkout, prevented interleaving, bounded `session_held` refusal, recorded statements, `rowCount`, type parsing, schema refusals by SQLSTATE, `reset`, `close`, and `engine_required`. The subsection below states what the double reproduces, records and leaves to the platform's live probes.

The package's operational evidence (FTR-L0-49) is the platform's provisioning records and daily meter samples, the service's emitted signals. The boot walk's record of which files stand applied is readable in the ledger table an operator queries.

The failover pool's suite runs over a scripted driver pool whose sessions end with SQLSTATE 57P01, as a server restart ends them. It runs the boot walk under fake timers and over the double (DB-02).

The migration files module's suite holds its one export and the two routes that carry it, the main entry and the testing subpath (DB-03).

DB-01: The test-double module is served compiled as `lib/testing.js` with its declaration at the package's `testing` subpath, `@turnzero/database/testing`, and is never re-exported from `lib/index.js` (DB-L0-06; FTR-L0-26; FTR-L0-47). `createDatabaseDouble({ engine, files?, waitMs? })` answers a promise of a `DatabaseDouble` once the walk has run; a factory handed no `files` runs no walk and answers `applied: []`. `engine` is a `DatabaseEngine`, the structural interface `{ query(text, values?, options?), exec(text, options?), close?() }` that a PGlite instance satisfies; the factory rejects with a `DatabaseDoubleError` whose `code` is `engine_required` where `engine` is absent, lacks `query` or `exec`, or answers the factory's one probe statement, `SELECT 1`, run before the walk and never recorded, with no `rows` array or no numeric `rowCount`, the message naming what the answer lacks and the proved version; `close` is called where the engine has one. `files` is the walk's own `MigrationFiles` seam, which `migrationsFrom(dir)` (DB-03), re-exported beside the factory, answers over a folder. `waitMs` is the wait bound stated below, 5,000 milliseconds by default. The factory applies the files through the package's own `applyMigrations` over one checked-out client (DB-L0-03), so the ledger table and the lock statements run on the engine as they run on the operated database, and answers `pool`, `applied`, `statements`, `reset`, and `close`. `pool` has the `pg.Pool` surface an application consumes: `query(text, values?)`, `connect()` answering a client with `query(text, values?)` and `release(error?)`, an error passed to `release` ignored and the one session going back as a plain release returns it, and `end()`. Every statement runs on the engine's one session: `connect()` hands the session to one caller at a time; a second `connect()` or a `pool.query` issued while a client is checked out waits for the holder's `release()` and, past `waitMs`, rejects with a `DatabaseDoubleError` whose `code` is `session_held` rather than waiting on, so a flow that holds a client queries through that client, and two callers never interleave `BEGIN` and `COMMIT` on the one session; `end()` refuses every later `connect()` and `pool.query` with the code `pool_ended` and closes nothing. A statement with values runs through the engine's parameterized `query` and one without through `exec`, a multi-statement text running whole with the last statement's envelope answered, as through node-pg's simple protocol; the envelope's `rows` and `fields` are the engine's, and its `rowCount` is node-pg's — the command tag's count of the answered statement, the rows of a `SELECT` or a `RETURNING`, the rows affected otherwise, and null where the tag carries none — never the engine's `affectedRows`, which accumulates across the statements of one text. The double installs type parsers for `int8`, `int8[]`, `bytea`, and `date` answering what node-pg's default parsers answer — a string, an array of strings, a `Buffer`, and a `Date` at local midnight — where the engine answers a number, numbers, a `Uint8Array`, and UTC midnight, so `count(*)` reads alike on both; `interval` is not aligned. When the engine refuses a statement, the double preserves the engine's error (`message`, SQLSTATE `code`, `detail`, `constraint`, `table`). SQLSTATEs include `23505`, `23503`, `23514`, `22P02`. Check version-specific errors on the managed server. `statements` is the record of every statement issued through the pool or a checked-out client, the walk's own included, in issue order, each entry the statement's text, or the text followed by ` -- ` and the JSON of its values where values were passed, the encoding the package suite reads; `applied` is the list of names the walk applied. `reset()` runs `TRUNCATE ... RESTART IDENTITY CASCADE` over every table of the public schema except the ledger table and empties `statements`, so a test file constructs one double and resets between cases; `close()` calls the engine's `close()` and ends the pool. The module's bounds: it imports the package's own `migrations` and `files` modules and nothing else; it declares no dependency on the engine — the customer installs `@electric-sql/pglite` as a development dependency, the double proved against 0.5.8, the version the platform's own suites pin, and admitting a version whose `query` and `exec` answer the same members; it reads no environment variable, starts no timer beyond the wait bound, registers no process hook, names no application (FTR-L0-98), and holds no state beyond the double's own. It exports `createDatabaseDouble`, `migrationsFrom`, `encodeStatement` (the record's encoding of one statement), `DatabaseDoubleError`, `DEFAULT_WAIT_MS`, and `ALIGNED_TYPE_OIDS` (the four type OIDs the parsers align), and the TypeScript types `DatabaseEngine`, `EngineResult`, `EngineField`, `EngineQueryOptions`, `DatabaseDoubleOptions`, `DatabaseDouble`, `DoublePool`, `DoubleClient`, `DoubleQueryResult`, and `DatabaseDoubleRefusal`; a later version adds exports and removes none.

Each `query` also takes node-pg's query-config object in place of the text and reads it as node-pg reads it: `text` is the statement, and values given beside the object replace its `values`. Any truthy `name`, read as its text, a `queryMode: 'extended'`, or a truthy `rows` runs the text through the engine's parameterized `query` even with no values, as node-pg prepares it, so a text of several statements is refused `42601`. A `name` whose statement has already answered with another text rejects with node-pg's own error, `Prepared statements must be unique - '<name>' was used for a different statement`, and records nothing. `query_timeout` and `portal` are accepted and change nothing, because the engine answers in the test's own thread before any timer could fire.

A member the double does not reproduce rejects with a `DatabaseDoubleError` naming it in `code` and records nothing. The codes are `query_row_mode_unsupported` for `rowMode: 'array'`, `query_types_unsupported` for a non-null `types`, `query_binary_unsupported` for a truthy `binary`, and `query_callback_unsupported` for a non-null `callback` member or a function given as the values. They also include `query_submittable_unsupported` for an object with its own `submit()`, and `query_text_required` for a value that is neither a text nor an object whose `text` is a string. The module also exports the type `DoubleQueryConfig`, the object `query` takes.

DB-02: The failover pool module is served compiled as `lib/pool.js` with its declaration and is re-exported from `lib/index.js`, so the main entry carries it beside the walk. It serves the failover clause of DB-L0-03 to a consumer that composes its pool through it.

`createFailoverPool({ connect, max, windowMs?, connectTimeoutMs?, onConnectionLoss? })` calls `connect`, the consumer's pool factory, once with `{ max, connectionTimeoutMillis }`. It answers a pool with `query`, `connect`, and `end` over the factory's pool, which it names `driverPool` beside `max`, `windowMs`, and `connectTimeoutMs`. Its `query` hands a text, or `pg`'s query-config object, to the factory pool's `query` unchanged, with the values beside it. `max` is the one place the connection limit enters: the process entry's composer reads it from `APP_DATABASE_CONNECTION_LIMIT`, and the module reads no environment variable. `windowMs` defaults to 120,000 milliseconds, the platform's failover window, and `connectTimeoutMs`, each connect's bound, to 5,000. A `max`, `windowMs`, or `connectTimeoutMs` that is not a positive integer, a missing factory, or a factory that answers no pool throws a `TypeError` before any pool stands.

The pool installs a listener for the factory pool's `error` event and, at each checkout, one for the client's `error` event, removed at that client's release. Each listener hands the ended session's error to `onConnectionLoss` where one is given, a throw there swallowed, so a session the server ends never ends the process. A checked-out client whose session ended goes back to the factory pool with that error at its release, even where the caller releases it plainly, so the factory pool discards it. The statement in flight still rejects to its caller, and the next checkout opens a new connection. A loss the factory pool meets inside its own `query`, with no client checked out, is discarded by that pool and reaches no listener of this module, so `onConnectionLoss` reports the sessions ended at a checkout alone.

`bootWalk(pool, files, { onRetry? })` checks out one client, runs `applyMigrations` over it, and releases it, plainly where the walk answers and with the error where it throws. Where the error is a connection loss, it calls `onRetry` with the error and the attempt's number, waits `BOOT_RETRY_MS`, 1,000 milliseconds, and tries again. It starts no attempt past the pool's `windowMs` from the first attempt, reading 120,000 milliseconds for a pool that carries none, the double's among them. A loss at the window's end rejects with a `FailoverPoolError` whose `code` is `failover_window_ended` and whose `cause` is the last loss; any other error rejects at once, unchanged.

`isConnectionLoss(error)` answers true for the socket codes `ECONNREFUSED`, `ECONNRESET`, `ETIMEDOUT`, `EPIPE`, `EHOSTUNREACH`, `ENETUNREACH`, and `EAI_AGAIN` and for the SQLSTATE codes `57P01`, `57P02`, `57P03`, `08000`, `08001`, `08003`, and `08006`. It answers true too for the driver's uncoded messages of the same class and for an error whose `errors` list holds a loss; a refusal the server answered on a live session is none.

The module imports the package's own `migrations` module and nothing else, starts no timer beyond the boot walk's wait, registers no process hook, and names no application. It exports `createFailoverPool`, `bootWalk`, `isConnectionLoss`, `FailoverPoolError`, `DEFAULT_FAILOVER_WINDOW_MS`, `DEFAULT_CONNECT_TIMEOUT_MS`, `BOOT_RETRY_MS`, and `FAILOVER_WINDOW_ENDED`, and the TypeScript types `DriverClient`, `DriverPool`, `DriverPoolSettings`, `DriverQueryConfig`, `FailoverPoolOptions`, `FailoverPool`, `BootPool`, `BootWalkOptions`, and `ErrorListener`; a later version adds exports and removes none.

DB-03: The migration files module is served compiled as `lib/files.js` with its declaration and is re-exported from `lib/index.js` and from `lib/testing.js`, so the main entry and the testing subpath carry one function (DB-01; FTR-L0-26; FTR-L0-47). It exports `migrationsFrom(dir)`, which answers the walk's `MigrationFiles` seam over a folder: `list()` the folder's file names and `read(name)` the named file's text as UTF-8, through Node's file-system module, the walk selecting and ordering the `.sql` names (DB-L0-03). The folder's path is absolute or relative to the process's working directory. The module reads the folder only when its seam is called, reads no environment variable, names no application (FTR-L0-98), and imports Node's file-system module and the walk's type alone. A later version adds exports and removes none.

### The test double

The double (DB-01) reproduces a PostgreSQL engine's SQL over the application's applied schema in the test process: the schema's refusals under their SQLSTATE codes with the server's message text and error members, the transaction statements, `ON CONFLICT DO UPDATE`, `ANY($1)` over an array, `unnest` over two arrays, the advisory-lock functions the walk calls, `timestamptz DEFAULT now()`, a fractional number bound to a `bigint` column refused with `22P02`, node-pg's result envelope, and node-pg's default parsing of `int8`, `int8[]`, `bytea`, and `date`, each measured against `@electric-sql/pglite` 0.5.8 on 2026-09-15 UTC. It records every statement issued through its pool or a checked-out client with the statement's values, the walk's own statements included, and the names the walk applied.

What it does not reproduce, each left to the operating consumer's citing suites and the platform's live probes, which prove the operated promises: the engine has one session, so `pg_advisory_xact_lock` never blocks a second session. Concurrent walks are shown over the scripted transaction-mode pooler; the managed server's lock remains a live-probe subject (DB-L0-03).

No TLS or connection string is in the loop, so neither connection setting (DB-L0-02) nor `sslmode=verify-full` is exercised. No role connection limit or failover window exists in the double. It exercises neither `too many connections for role` nor the boot walk's 120-second retry window stated under Integration Invariants and Default Policy. No provisioning, backup, or metering happens (DB-L0-01; DB-L0-04).

The engine's PostgreSQL version is PGlite's rather than the managed server's, and its session time zone is the engine's own fixed offset rather than UTC, so a timestamp the server renders as text can differ while a `timestamptz` instant round-trips unchanged. `interval` values are not aligned to node-pg's parsing.

A `pool.query` or a second `connect()` issued while a client is checked out waits for that client's release and refuses by name, `session_held`, past the bound, where a real pool would open a second connection. The pool emits no events and answers no `totalCount`, `idleCount`, or `waitingCount`, and a client released with an error returns the engine's one session to the pool as a plain release does, where a real pool discards the client. `pool.end()` refuses further checkouts and queries and leaves the engine open until `close()`. `reset()` truncates every table of the public schema except the ledger, a row a migration file inserted included, so a test re-seeds after a reset what it needs.

`query` takes a text or node-pg's query-config object (DB-01). It refuses by name the members that would change node-pg's answer: rows as arrays, per-query type parsers, binary results, a callback, and a submittable. A `query_timeout` never fires, since the engine answers in the test's own thread.

## Out of Scope

Version keeping and point-in-time restore as package acts (the platform's operated concern); connection-pooling middleware; any schema or query abstraction — the package hands the application PostgreSQL whole; record semantics (the structured-records candidate Q-184 set aside).
