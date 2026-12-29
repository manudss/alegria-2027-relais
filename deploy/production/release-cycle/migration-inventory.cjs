// Read-only TypeORM inventory. `migration:show` can create a tracking table.
const app = process.cwd();  // The build image provides WORKDIR /app.
const requireApp = require('node:module').createRequire(`${app}/package.json`);
requireApp('ts-node').register({ project: `${app}/tsconfig.json`, transpileOnly: true,
  compilerOptions: { module: 'Node16', moduleResolution: 'Node16' } });
const { default: dataSource } = requireApp(`${app}/apps/api/src/database/typeorm.config.ts`);
async function main() {
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  try {
    await runner.startTransaction();
    await runner.query('SET TRANSACTION READ ONLY');
    const rows = await runner.query('SELECT name FROM public.migrations');
    const applied = new Set(rows.map((row) => row.name));
    const known = new Set(dataSource.migrations.map((migration) => migration.name || migration.constructor.name));
    if (known.size === 0 || known.size !== dataSource.migrations.length || applied.size !== rows.length ||
        [...applied].some((name) => !known.has(name))) {
      throw new Error('Migration history is not compatible with the selected image');
    }
    process.stdout.write(`${JSON.stringify({ pending: known.size - applied.size })}\n`);
    await runner.rollbackTransaction();
  } finally {
    if (runner.isTransactionActive) await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
}
main().catch(() => {
  console.error('Read-only migration inventory failed; do not modify production schema.');
  process.exitCode = 1;
});
