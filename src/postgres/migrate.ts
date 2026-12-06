import { closeDatabase, migrateDatabase, openDatabase } from "./db";

async function main(): Promise<void> {
  const pool = openDatabase();
  try {
    await migrateDatabase(pool);
    console.log("PostgreSQL migrations applied.");
  } finally {
    await closeDatabase(pool);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
