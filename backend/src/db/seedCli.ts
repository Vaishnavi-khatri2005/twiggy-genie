import { config } from "../config.js";
import { openDatabase } from "./connection.js";
import { seedFromDataset } from "./seed.js";

const db = openDatabase(config.dbPath);
const result = seedFromDataset(db, config.datasetDir);
console.log("Twiggy dataset seeded successfully:", result);
db.close();
