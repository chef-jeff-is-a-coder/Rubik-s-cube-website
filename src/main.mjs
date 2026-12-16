// src/main.mjs, the process entry the start script runs
import { createDataLayer, migrate, openLivePool } from './db.mjs';
import { attachBattles } from './battle.mjs';
import { createAppServer } from './server.mjs';

const pool = openLivePool();
const applied = await migrate(pool);
console.log(applied.length > 0 ? `migrations applied at this start: ${applied.join(', ')}` : 'migrations: none pending at this start');
const port = Number(process.env.PORT ?? 8080);
const db = createDataLayer(pool);
const server = createAppServer({ db });
attachBattles(server, db);
server.listen(port, () => console.log(`listening on ${port}`));
