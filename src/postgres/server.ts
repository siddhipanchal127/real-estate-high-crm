import "dotenv/config";
import { createApp } from "./app";
import { closeDatabase, migrateDatabase, openDatabase } from "./db";
import { bootstrapAdmin } from "./services";

async function main(): Promise<void> {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error("JWT_SECRET must be set to at least 32 characters");
  }

  const pool = openDatabase();
  try {
    await migrateDatabase(pool);
    const bootstrappedAdmin = await bootstrapAdmin(pool, {
      name: process.env.BOOTSTRAP_ADMIN_NAME,
      email: process.env.BOOTSTRAP_ADMIN_EMAIL,
      password: process.env.BOOTSTRAP_ADMIN_PASSWORD,
    });
    if (bootstrappedAdmin) {
      console.log("Created the first admin. Remove BOOTSTRAP_ADMIN_* secrets from the hosting environment.");
    }
  } catch (error) {
    await closeDatabase(pool);
    throw error;
  }

  const port = Number(process.env.PORT ?? 3000);
  const server = createApp(pool, jwtSecret).listen(port, () => {
    console.log(`Real Estate High CRM listening on http://localhost:${port}`);
  });
  const shutdown = () => {
    server.close(() => {
      void closeDatabase(pool).catch((error: unknown) => {
        console.error("Failed to close PostgreSQL pool", error);
        process.exitCode = 1;
      });
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
