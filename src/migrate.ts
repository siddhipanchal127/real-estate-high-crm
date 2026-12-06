import { openDatabase, migrateDatabase } from "./db";

const db = openDatabase();
try {
  migrateDatabase(db);
  console.log("Database migrations applied.");
} finally {
  db.close();
}
