/**
 * Creates a superadmin account, or resets the password of an existing one.
 * Use it to make the first real account without the demo data, or when the
 * superadmin has forgotten their password (there is no email reset).
 *
 *   docker compose exec app npm run create-admin -- --email registry@example.ac.id --name "Academic Registry"
 *   npm run create-admin -- --email registry@example.ac.id --name "Academic Registry"   (outside Docker)
 *
 * The password is asked for and not shown. If the email already exists, that account
 * gets the superadmin role, is made active and gets the new password; its other data is kept.
 */
import { config } from "dotenv";
config({ path: ".env.local" });
config();

import mongoose from "mongoose";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { hashPassword } from "../src/lib/auth/password";
import { User } from "../src/models";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Asks for the password twice without echoing what is typed. */
async function askPasswordTwice(): Promise<[string, string]> {
  // Typed characters are echoed through this stream, which stays silent.
  const silent = new Writable({ write: (_chunk, _enc, done) => done() });
  const rl = createInterface({ input: process.stdin, output: silent, terminal: process.stdin.isTTY ?? false });
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (question: string) => {
    process.stdout.write(question);
    const { value } = await lines.next();
    process.stdout.write("\n");
    return typeof value === "string" ? value : "";
  };
  const first = await ask("New password (at least 8 characters): ");
  const second = await ask("Type it again: ");
  rl.close();
  return [first, second];
}

async function main() {
  const email = arg("email")?.trim().toLowerCase();
  const name = arg("name")?.trim();
  if (!email || !/^[^@\s]+@[^@\s]+$/.test(email)) {
    throw new Error('Give an email: npm run create-admin -- --email you@example.ac.id --name "Your Name"');
  }

  const [password, again] = await askPasswordTwice();
  if (password.length < 8 || password.length > 200) throw new Error("The password must be 8 to 200 characters.");
  if (again !== password) throw new Error("The two passwords are different.");

  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set. Copy .env.example to .env.");
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });

  const passwordHash = await hashPassword(password);
  const existing = await User.findOne({ email });
  if (existing) {
    await User.updateOne(
      { _id: existing._id },
      { $addToSet: { roles: "superadmin" }, $set: { passwordHash, isActive: true, passwordChangedAt: new Date(), ...(name ? { name } : {}) } },
    );
    console.log(`Updated ${email}: superadmin, active, new password. Other sessions of this account are signed out.`);
  } else {
    if (!name) throw new Error('Give a name for the new account: --name "Your Name"');
    await User.create({ email, name, roles: ["superadmin"], passwordHash });
    console.log(`Created superadmin ${email}. Sign in at the app's address.`);
  }
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await mongoose.disconnect();
  process.exit(1);
});
