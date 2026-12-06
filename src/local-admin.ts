import "dotenv/config";
import { openDatabase, migrateDatabase } from "./db";
import { configureLocalAdmin } from "./services/configure-local-admin";

function requiredInput(value: string | undefined, variable: string): string {
  if (!value) {
    throw new Error(`${variable} is required. Set it in this PowerShell session before running this command.`);
  }
  return value;
}

const db = openDatabase();
try {
  migrateDatabase(db);
  const created = configureLocalAdmin(db, {
    name: requiredInput(process.env.BOOTSTRAP_ADMIN_NAME, "BOOTSTRAP_ADMIN_NAME"),
    email: requiredInput(process.env.BOOTSTRAP_ADMIN_EMAIL, "BOOTSTRAP_ADMIN_EMAIL"),
    password: requiredInput(process.env.BOOTSTRAP_ADMIN_PASSWORD, "BOOTSTRAP_ADMIN_PASSWORD"),
  });
  console.log(created
    ? "Local admin account created; existing CRM records were preserved."
    : "Local admin account updated; existing CRM records were preserved.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not configure the local admin.");
  process.exitCode = 1;
} finally {
  db.close();
}
