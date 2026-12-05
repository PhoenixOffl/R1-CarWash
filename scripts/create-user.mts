// Usage: DATABASE_URL=... npx tsx scripts/create-user.mts <username> <password> <staff|admin> "<Display Name>"
import bcrypt from "bcryptjs";
import postgres from "postgres";
const [username, password, role, display] = process.argv.slice(2);
if (!username || !password || !["staff", "admin"].includes(role) || password.length < 8) {
  console.error("Usage: create-user <username> <password (8+ chars)> <staff|admin> [Display Name]"); process.exit(1);
}
const sql = postgres(process.env.DATABASE_URL!);
const hash = await bcrypt.hash(password, 12);
await sql`INSERT INTO users (username, display_name, password_hash, role) VALUES (${username.toLowerCase()}, ${display ?? username}, ${hash}, ${role})
  ON CONFLICT (username) DO UPDATE SET password_hash = ${hash}, role = ${role}, is_active = true`;
console.log(`User ${username} (${role}) saved.`); await sql.end();
