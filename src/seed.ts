import { openDatabase, migrateDatabase } from "./db";
import { seedDatabase } from "./services/seed";

const db = openDatabase();
try {
  migrateDatabase(db);
  seedDatabase(db);
  console.log("Demo users and leads inserted (existing data was left unchanged).");
} finally {
  db.close();
}
