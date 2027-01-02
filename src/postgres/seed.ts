import { closeDatabase, migrateDatabase, openDatabase } from "./db";
import { seedDatabase, seedDemoProperties } from "./services";

async function main(): Promise<void> {
  const environment = process.env.NODE_ENV;
  if (environment !== "development" && environment !== "test") {
    throw new Error("The demo seed command requires NODE_ENV=development or NODE_ENV=test");
  }

  const pool = openDatabase();
  try {
    await migrateDatabase(pool);
    await seedDatabase(pool, environment);
    if (environment === "development") {
      await seedDemoProperties(pool, environment);
      console.log("Demo users, leads, and properties inserted (existing data was left unchanged).");
    } else {
      console.log("Demo users and leads inserted (existing data was left unchanged).");
    }
  } finally {
    await closeDatabase(pool);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
