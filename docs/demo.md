# A public demo

With `DEMO_MODE=1` the sign-in page shows one button per role instead of asking for a password, a banner says the students are made up, and the server refuses every request that would change data. Visitors can still type in the gradebook, move the sliders and take a Canvas import up to the check before saving.

**Only point it at a database that holds nothing but the seed data.** In demo mode anyone can open every record as an administrator.

## Try it on your computer

After the [normal setup](../README.md#2-set-up-and-run), add `DEMO_MODE=1` to `.env` and run `docker compose up -d --wait` again.

## Put it online

The app needs a Node.js host and a MongoDB that supports transactions, for example Vercel and a MongoDB Atlas cluster.

1. Create an empty database whose name starts with `plo_canvas`, for example `plo_canvas_demo`, and allow the host to connect to it.
2. Load the sample data from your computer: `MONGODB_URI="<connection string>" npm run seed`. This **deletes everything** in that database first.
3. Deploy the repository with `MONGODB_URI`, a new random `JWT_SECRET`, `DEMO_MODE=1`, and `APP_URL` set to the public `https://` address.

The block is in `apiHandler` ([`rbac.ts`](../src/lib/auth/rbac.ts)) and covers every API route built with it. The few that opt out are listed in [`tests/demo.test.ts`](../tests/demo.test.ts).
