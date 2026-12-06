import { closeDatabase, migrateDatabase, openDatabase } from "./db";
import { seedDatabase } from "./services";

async function main(): Promise<void> {
  const pool = openDatabase();
  try {
    await migrateDatabase(pool);
    await seedDatabase(pool);
    console.log("Demo users and leads inserted (existing data was left unchanged).");
  } finally {
    await closeDatabase(pool);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
