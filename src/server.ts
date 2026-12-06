import "dotenv/config";
import { createApp } from "./app";
import { openDatabase, migrateDatabase } from "./db";
import { bootstrapAdmin } from "./services/bootstrap-admin";

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 32) {
  throw new Error("JWT_SECRET must be set to at least 32 characters");
}

const db = openDatabase();
migrateDatabase(db);
const bootstrappedAdmin = bootstrapAdmin(db, {
  name: process.env.BOOTSTRAP_ADMIN_NAME,
  email: process.env.BOOTSTRAP_ADMIN_EMAIL,
  password: process.env.BOOTSTRAP_ADMIN_PASSWORD,
});
if (bootstrappedAdmin) {
  console.log("Created the first admin. Remove BOOTSTRAP_ADMIN_* secrets from the hosting environment.");
}

const port = Number(process.env.PORT ?? 3000);
const app = createApp(db, jwtSecret);
app.listen(port, () => {
  console.log(`Real Estate High CRM listening on http://localhost:${port}`);
});
