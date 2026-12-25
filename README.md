# PLO-Canvas

A gradebook for **Outcome-Based Education (OBE)**, built by a student team for The American University of Indonesia. Lecturers type grades or import a Canvas CSV, each assessment is mapped to **Program Learning Outcomes (PLOs)**, and the app shows which outcomes each student, class and cohort has reached.

It also answers the two questions a percentage always raises: *where does this number come from*, and *what would it take to reach the target?*

![One PLO value explained: the average still needed to reach the target, and the courses and assessments behind the number](docs/images/evidence.png)

| At-risk students, and who can still catch up this term | Cohorts compared, PLO by PLO |
|---|---|
| ![At-risk table with a "This term" column](docs/images/at-risk.png) | ![Cohort spider chart beside one lane per PLO](docs/images/cohorts.png) |

**What is worth a look in the code**

- **Every number can be traced.** [`evidence.ts`](src/lib/obe/evidence.ts) splits a cumulative PLO value into courses and assessments whose points add up exactly to the gap from the target. Tests check it against the main engine on 200 random transcripts.
- **"What do I still need?" has an exact answer.** With the average on ungraded work as the unknown, the cumulative value is a straight line, so the needed score is solved instead of guessed. If even 100% isn't enough, it says so.
- **Missing is not zero.** An outcome nobody has assessed yet leaves a gap in the spider chart; it is never drawn as 0%.
- **All-or-nothing saves.** A grade save, its audit entries and the recalculation share one database transaction, and two people editing the same cell get a conflict to resolve instead of a lost grade.
- **A real grid.** The gradebook works by keyboard, pastes blocks from Excel, undoes, and becomes a one-assessment grader on phones.

The sample data is the university's **Computer Science 2024 curriculum** (10 PLOs and the 51 courses of its Table 7) with 25 made-up students.

**Team:** [@benedictnareswara](https://github.com/benedictnareswara), [@Maynice](https://github.com/Maynice), [@BANGLEPI](https://github.com/BANGLEPI), [@Datwandude1](https://github.com/Datwandude1) and [@Maa286](https://github.com/Maa286). The [commit history](https://github.com/benedictnareswara/PLO-Canvas/commits/main) shows who built what.

**Contents**

1. [What you need](#1-what-you-need)
2. [Set up and run](#2-set-up-and-run)
3. [Demo logins](#3-demo-logins)
4. [Everyday commands](#4-everyday-commands)
5. [Environment variables](#5-environment-variables)
6. [Troubleshooting](#6-troubleshooting)
7. [More documentation](#7-more-documentation)

---

## 1. What you need

**To run PLO-Canvas** you only need:

| Tool | Version | Check with |
|---|---|---|
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | any recent version | `docker compose version` |
| [Git](https://git-scm.com) | any | `git --version` |

Docker runs both the app and its MongoDB 7 database, so nothing else needs installing.

**To work on the code** you also need [Node.js](https://nodejs.org) 22.12 or newer (24 recommended), which includes npm. The main packages:

| Package | What it does |
|---|---|
| Next.js 16, React 19, TypeScript | The web app framework |
| MongoDB 7 + Mongoose 9 | Database and data models |
| Tailwind CSS 4 | Styling |
| PapaParse, exceljs | Reading Canvas CSV files, exporting to Excel |
| jose, bcryptjs | Login sessions and password hashing |
| next-intl | English and Bahasa Indonesia |
| Vitest | Tests |

The full list is in [`package.json`](package.json). For how it all fits together, see [docs/architecture.md](docs/architecture.md).

---

## 2. Set up and run

Make sure **Docker Desktop is open** before you start.

**Step 1: Download the code**

```bash
git clone https://github.com/benedictnareswara/PLO-Canvas.git
cd PLO-Canvas
```

**Step 2: Create your settings file**

```bash
cp .env.example .env
```

On Windows PowerShell, use `Copy-Item .env.example .env` instead.

Then open `.env` and replace the `JWT_SECRET` value with a long random string. On macOS or Linux this prints one:

```bash
openssl rand -base64 32
```

On Windows PowerShell: `[Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Maximum 256 }))`.

**Step 3: Start PLO-Canvas**

```bash
docker compose up -d --build --wait
```

The first run builds the app and takes a few minutes. Later runs start in seconds. The app and database restart on their own when Docker Desktop starts.

**Step 4: Load the sample data** (first time only)

```bash
docker compose exec app npm run seed
```

⚠️ This **deletes everything** in the database first, then loads the sample data. To protect real data it only runs on a database named `plo_canvas…`, `…_dev` or `…_test` unless you add `-- --yes`.

Open **http://localhost:3000** and sign in with one of the [demo logins](#3-demo-logins).

**To update** after pulling new code: `git pull`, then `docker compose up -d --build --wait`. Your data stays in the database volume.

### Starting real use (without the demo data)

On a new, empty database, load only the CS 2024 curriculum and its courses, then create the first superadmin account:

```bash
docker compose exec app npm run seed -- --curriculum-only
docker compose exec app npm run create-admin -- --email registry@your-university.ac.id --name "Academic Registry"
```

`create-admin` asks for a password and doesn't show it as you type. The superadmin then adds faculty heads, lecturers, students and classes in the app (see the user guide). If the superadmin forgets their password, run `create-admin` again with the same email: it sets a new password and keeps everything else.

Both seed commands **delete everything** in the database first, so only run them on a new installation.

### For development

Install the packages, start only the database, and run the app with live reload:

```bash
npm install
npm run db:up
npm run seed
npm run dev
```

`npm run db:up` starts just the database container, so the dev server can use port 3000. If the Docker app is running, stop it first with `docker compose stop app`.

---

## 3. Demo logins

Every account uses the password **`Password123!`**

| Role | Email | Try this |
|---|---|---|
| Admin | `admin@my.sampoernauniversity.ac.id` | Manage curricula, PLOs, courses, classes and users |
| Faculty Head | `head.cs@my.sampoernauniversity.ac.id` | Cohort charts, at-risk students, course attainment |
| Lecturer | `lecturer1@my.sampoernauniversity.ac.id` | Gradebook, Canvas import, class charts, advisees |
| Lecturer | `lecturer2@…`, `lecturer3@…` | Their own classes and advisees |
| Student | `student1@…` to `student25@…` | Personal spider chart and scores (compare `student6`, a senior, with `student21`, a freshman) |

These accounts are for local testing only. Remove them before deploying anywhere.

To try a Canvas import, follow [docs/canvas-import.md](docs/canvas-import.md).

---

## 4. Everyday commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the app for development at http://localhost:3000 |
| `npm run seed` | Reset the database and load sample data |
| `npm run create-admin -- --email … --name "…"` | Create a superadmin, or set a new password for one |
| `npm test` | Run the tests |
| `npm run typecheck` | Check TypeScript types |
| `npm run lint` | Check code style |
| `npm run build` | Build for production |
| `npm start` | Run the production build |
| `npm run check` | Everything a change must pass before merging: types, lint, tests, build and `npm audit` |
| `npm run smoke` | With the app running and freshly seeded data, sign in as each role and check what each can open (see [docs/testing.md](docs/testing.md)) |
| `docker compose up -d --build --wait` | Build and start the app and database |
| `npm run db:up` | Start only the database (for `npm run dev`) |
| `docker compose stop` | Stop everything (keeps your data) |
| `docker compose down -v` | Remove the containers, the database **and all its data** |

GitHub runs `npm run check`, and the Docker setup with `npm run smoke`, on every pull request ([`.github/workflows/check.yml`](.github/workflows/check.yml)).

---

## 5. Environment variables

These go in `.env` in the project folder (an older `.env.local` still works and takes precedence when you run with npm). Each person keeps their own copy; it is never committed.

| Variable | What it is | Default in `.env.example` |
|---|---|---|
| `MONGODB_URI` | Where the database is | `mongodb://localhost:27017/plo_canvas?replicaSet=rs0&directConnection=true` |
| `JWT_SECRET` | Secret used to sign login sessions. **Must be changed** to a long random string | `change-me-to-a-long-random-string` |
| `DEMO_MODE` | `1` turns the app into a read-only public demo: visitors pick a role instead of signing in. Never set it on a database with real people; see [docs/demo.md](docs/demo.md) | not set |
| `APP_URL` | The app's address. When it starts with `https://`, the sign-in cookie is marked Secure, so set it to the real HTTPS address when the app is served over HTTPS | `http://localhost:3000` |

The default `MONGODB_URI` is for `npm run dev`. The Docker app ignores it and uses the database container directly. To keep separate data sets, change only the database name (`plo_canvas`).

---

## 6. Troubleshooting

| Problem | Fix |
|---|---|
| `ECONNREFUSED` or "server selection timed out" | Docker Desktop isn't running, or the database isn't ready yet. Run `docker compose ps` and wait until it says `healthy`. |
| Port 27017 already in use | Another MongoDB is running. Stop it, or change the port in `docker-compose.yml` (e.g. `"27018:27017"`) and in `MONGODB_URI`. |
| Port 27017 is taken by `su-obe-mongo` | That container is from an older copy of this project. Stop it with `docker stop su-obe-mongo` (its data stays in its volume), then run step 3 again. |
| `JWT_SECRET is missing` (in the browser, or in `docker compose logs app`) | `.env` doesn't exist in the project folder, or still has the example value. Redo step 2, then `docker compose up -d --wait` again. |
| Port 3000 already in use | Something else (often `npm run dev`) is using it. Stop it, or change `"3000:3000"` in `docker-compose.yml` to e.g. `"3100:3000"` and open http://localhost:3100. |
| `npm run dev` stops after a Next.js upgrade notice | Run the command again. |
| Want a clean start | `docker compose down -v`, then `docker compose up -d --build --wait` and `docker compose exec app npm run seed`. |

---

## 7. More documentation

| Document | What's in it |
|---|---|
| [docs/seed-data.md](docs/seed-data.md) | Exactly what the sample data contains, and the large demo data set |
| [docs/canvas-import.md](docs/canvas-import.md) | Step-by-step Canvas CSV import test, with sample files |
| [docs/features.md](docs/features.md) | Features by role, keyboard shortcuts, and who can access what |
| [docs/obe-engine.md](docs/obe-engine.md) | The formulas for PLO attainment |
| [docs/demo.md](docs/demo.md) | Putting a read-only demo online |
| [docs/architecture.md](docs/architecture.md) | Tech stack, folder layout, notes and limitations |
| [docs/testing.md](docs/testing.md) | How to run the tests, the test plan, manual test results and the defect log |
| [CHANGES.md](CHANGES.md) | Changes made for the signed proposal |
