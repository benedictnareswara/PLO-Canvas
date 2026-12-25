# Testing

How PLO-Canvas is tested, how to run the tests, and the results of the last full run (**30 November 2026**). The same plan and results are handed to the client as the separate *Test Plan & Report*.

**Contents**

1. [Running the tests](#1-running-the-tests)
2. [Test plan](#2-test-plan)
3. [Automated tests](#3-automated-tests)
4. [Role smoke test](#4-role-smoke-test)
5. [Manual and system test cases](#5-manual-and-system-test-cases)
6. [Defect log](#6-defect-log)
7. [Not yet done](#7-not-yet-done)

---

## 1. Running the tests

| Command | What it runs | Needs |
|---|---|---|
| `npm test` | All unit and component tests (Vitest, `tests/`) | Node.js only, no database |
| `npm run check` | Types, lint, tests, production build and `npm audit`: everything a change must pass before merging | Node.js only |
| `npm run smoke` | Signs in as each demo role and checks what each one can open ([section 4](#4-role-smoke-test)) | The app running on `APP_URL` and freshly seeded data |

To run the smoke test against the Docker setup, the way the client runs the app:

```bash
docker compose up -d --build --wait
docker compose exec app npm run seed
npm install        # once, so the smoke script can run on your computer
npm run smoke
```

GitHub Actions runs `npm run check` and the Docker setup with the smoke test on every pull request and every push to `main` ([`.github/workflows/check.yml`](../.github/workflows/check.yml)). A change is merged only when both jobs pass.

When you fix a bug, add a test in `tests/` that fails without the fix. Tests import pure functions from `src/lib/` and don't need a database.

---

## 2. Test plan

Testing follows four levels: development testing (unit and component tests by the developers), release testing (the whole system against the requirements, including scenario and performance tests), user testing (people from the client's side use the system), and defect testing (inputs chosen to expose faults, such as blank, excused, negative and conflicting values). A test that has not been run is shown as such and is not counted as passed.

| Level | Goal | Method and tool | Pass criterion | Status on 30 Nov 2026 |
|---|---|---|---|---|
| Unit and component | Formulas, parsing, validation, access scoping and grid logic are correct | Vitest, 19 files, pure functions without a database | All tests pass; proposal worked example within 0.1 point (O2) | **Run: 239 of 239 pass** |
| Static checks | No type errors, consistent code style, no known vulnerable packages | `tsc --noEmit`, ESLint, `npm audit` | 0 type errors, 0 lint problems, no high vulnerabilities | **Run: 0 errors, 0 warnings, 0 vulnerabilities** |
| System (integration) | Pages and APIs respond correctly for each role | `scripts/smoke.ts` against the running app and seed data; the `docker` CI job | Every check returns the expected status code | **Run: 31 of 31 pass** |
| Release: requirements | Each requirement has a check | Manual cases M-01 to M-16 ([section 5](#5-manual-and-system-test-cases)) | Every case passes | **Run: 14 of 16 pass; 2 need the client's side** |
| Release: performance | NFR-01, NFR-02 | Large demo data (`npm run seed -- --large`, about 775 students) | Grid ≤ 200 ms per interaction; dashboards ≤ 2 s | **Run: pass** (M-02, M-03) |
| Release: accessibility and phone | NFR-05, NFR-13 | Automated contrast test; keyboard walkthrough; 375 px width | WCAG 2.2 AA contrast; all features usable by keyboard and at 375 px | **Run: pass** after fixing D-16 |
| User testing | NFR-04, usability of import and PLO views | 3 lecturers and 3 students with task scripts | Import ≤ 10 minutes without help; tasks completed | Not yet run |
| Acceptance (client) | Objective O7 | The client runs the agreed use cases | ≥ 90% of FR-01 to FR-25 accepted | Not yet run |

---

## 3. Automated tests

19 files, 239 tests, all passing. Each file tests one part of `src/lib/`.

| File | Tests | What it checks |
|---|---|---|
| `engine.test.ts` | 25 | Attainment formulas: the proposal's worked example (72.5 / 75.0 / 70.6 / 68.5), ungraded work skipped, at-risk only strictly below target, cohort means, letter grades |
| `canvas-parse.test.ts` | 18 | Reading a Canvas export: titles, Canvas IDs, points possible, Test Student and computed columns skipped, blank / `-` / EX, negative scores, email and NIM matching |
| `parse-score.test.ts` | 17 | Score input: `85.5` and `85,5`, limits up to 150% of max points |
| `validators.test.ts` | 9 | Request rules: ranges, PLO weights total 100%, student fields, optional class target |
| `gradebook-state.test.ts` | 9 | Unsaved edits, undo, discard and conflict handling in the gradebook |
| `gradebook-paste.test.ts` | 8 | Pasting a block from Excel or Google Sheets, clipped at the grid edge |
| `aggregate-equivalence.test.ts` | 6 | Pre-aggregated attainment equals the row-by-row result for random data |
| `export.test.ts` | 6 | CSV export: UTF-8 BOM, CRLF, quoting, formula text neutralised |
| `ranges-and-blanks.test.ts` | 6 | No negative numbers; "Count blanks as 0" |
| `audit-diff.test.ts` | 5 | History records new, changed and cleared values and skips unchanged ones |
| `canvas-merge.test.ts` | 5 | A student in two sections with different scores is reported, not guessed |
| `hotkeys.test.ts` | 5 | Keyboard shortcuts |
| `search-scope.test.ts` | 5 | Search only returns records the role may open |
| `throttle.test.ts` | 4 | Sign-in lock after five wrong passwords, unlock after 15 minutes |
| `i18n-keys.test.ts` | 3 | English and Indonesian files have the same keys and placeholders |
| `i18n-usage.test.ts` | 1 | Code only uses message keys that exist |
| `back-link.test.ts` | 2 | "Back" links only follow internal pages |
| `no-raw-colors.test.ts` | 2 | Components use the colour tokens, not raw colours |
| `tokens-contrast.test.ts` | 103 | Every text and background colour pair meets WCAG AA contrast, light and dark theme |

Main cases with expected output:

| ID | Requirement | Input | Expected output | Result |
|---|---|---|---|---|
| TC-01 | FR-15, O2 | COMP1401 example: shares × PLO weights and Andi's scores | Course PLO 1 = 72.5%, PLO 6 = 75.0% | Pass |
| TC-02 | FR-16, FR-18 | Course values 72.5 and 75 in a 4-SKS course plus other courses | Cumulative PLO 1 = 70.6% (on target), PLO 6 = 68.5% (at risk) | Pass |
| TC-03 | FR-15 | One assessment has no score yet | Skipped, not counted as 0 | Pass |
| TC-04 | FR-18 | Values 69.9, 70.0 and none, target 70 | 69.9 at risk; 70.0 not; none not flagged | Pass |
| TC-05 | FR-10, NFR-10 | The sample Canvas CSV | Titles, Canvas IDs, points possible read; Test Student and computed columns skipped | Pass |
| TC-06 | NFR-03, O6 | Blank, `-` and EX cells | No grade produced; EX kept apart from blank | Pass |
| TC-07 | FR-10 | Negative score; score far above max | Negative skipped with a warning; too-high score invalid | Pass |
| TC-08 | FR-08 | PLO weights 60 + 40, then 60 + 30 | First accepted, second refused | Pass |
| TC-09 | FR-10 | Student in two sections, different scores for one cell | Conflict reported, nothing guessed | Pass |
| TC-10 | FR-14, O6 | Save with a new, a changed, a cleared and an unchanged score | Three history entries with old and new values | Pass |
| TC-11 | FR-09 | 2 × 2 block pasted near the last column | Fills from the cell, cut at the edge | Pass |
| TC-12 | FR-01, NFR-06 | Five wrong passwords for one email | Fifth locks the email; unlocks after the lock time | Pass |
| TC-13 | FR-02, FR-25 | Search as lecturer, head and student | Each sees only what their role may open | Pass |
| TC-14 | FR-12 | Export with commas, quotes, Indonesian text, a cell starting with `=` | Opens correctly in Excel; formula neutralised | Pass |
| TC-15 | FR-16, NFR-02 | Four random data sets | Fast and row-by-row attainment are equal | Pass |
| TC-16 | FR-03, NFR-09 | English and Indonesian message files | Same keys and placeholders, no empty text | Pass |

---

## 4. Role smoke test

`npm run smoke` ([`scripts/smoke.ts`](../scripts/smoke.ts)) signs in as the superadmin, faculty head, lecturer and student of the seed data and checks the status code of each page and API. It writes nothing.

| Signed in as | Request | Expected |
|---|---|---|
| Superadmin | `/admin`, `/admin/users`, `/admin/curriculum`, `/admin/courses`, `/admin/offerings`; `GET /api/admin/users`; history of any class | 200 |
| Faculty head | `/head`, `/head/at-risk`, `/head/courses`, `/reports/cohort`; a department class page and its history; a student profile | 200 |
| Faculty head | `GET /api/admin/users` | 403 |
| Lecturer | `/lecturer`, `/lecturer/advisees`, own class page, report and history | 200 |
| Lecturer | History of a class they don't teach; `GET /api/admin/users` | 403 |
| Lecturer | `/head` | 307 (sent to their home page) |
| Student | `/student`, own report | 200 |
| Student | Any class history; `GET /api/admin/users` | 403 |
| Student | `/head`, `/admin` | 307 |
| Not signed in | `GET /api/admin/users`; `/student` | 401; 307 |

Last run 30 Nov 2026: **31 of 31 checks pass.**

---

## 5. Manual and system test cases

Run on 30 November 2026 against a production build (`next build` + `next start`) with MongoDB 7 as a replica set, using Chromium. Seed data unless stated.

| ID | Requirement | Steps | Expected output | Result |
|---|---|---|---|---|
| M-01 | O1, NFR-04 | As lecturer1, import `samples/canvas-gradebook-sample.csv` into COMP4334: map each column to PLO 5, set shares to 25%, review, import | Class radar updated; no spreadsheet step | **Pass.** 4 assessments created, 11 grades written, 1 excused cell skipped; the radar showed PLO 5 after closing the wizard. The 5-minute and 10-minute targets are for a new lecturer working alone and are part of user testing ([section 7](#7-not-yet-done)) |
| M-02 | NFR-01 | Seed with `--large`; open a class of 158 students; move between cells and type | Each interaction within 200 ms | **Pass.** Page ready in 0.7 s; cursor moves 11–20 ms; typing and committing a score 53–117 ms |
| M-03 | NFR-02, O3 | Seed with `--large` (775 students); open the head's pages | Ready within 2 s | **Pass.** Cohort Overview, At-Risk Detection and Course Attainment each loaded in under 0.6 s and settled in about 1.2 s |
| M-04 | NFR-05 | Open the gradebook, import wizard, student dashboard, head and admin pages at 375 px | Everything usable, no sideways scrolling of the page | **Pass.** No page scrolls sideways; the gradebook becomes the phone grader. The wizard's mapping table scrolls sideways inside its own box |
| M-05 | NFR-13 | Use the app by keyboard only: sign-in, menus, Ctrl+K search, gradebook, dialogs | Every control reachable, focus visible, dialogs close with Escape | **Pass after fix.** The gradebook's cell cursor had no visible outline (D-16); fixed and re-tested. Everything else passed |
| M-06 | NFR-10 | Import a real "Export Entire Gradebook" file from one of the client's courses | Columns, max points and students read correctly | **Not run.** Needs a real export from the client's Canvas |
| M-07 | NFR-03 | Save grades against a standalone MongoDB (no replica set) | Nothing saved; error shown; counts unchanged | **Pass.** API answered 503 "The database must run as a replica set…"; the gradebook showed the message; grade and history counts unchanged |
| M-08 | NFR-03 | Import the same file twice | Second import updates; no duplicates | **Pass.** Second import: 0 created, 4 updated, 0 grades written; still 4 assessments and 11 grades |
| M-09 | FR-26, D-04 | As the head, change the PLO weights of a department class; as the lecturer, re-import | Change in history and attainment recalculated; dry run lists changes before they overwrite anything | **Pass.** Title, max points and share were read-only for the head; weights of 0% were refused; the edit appeared in History and the radar gained PLO 10. The lecturer's wizard kept the head's weights and the dry run listed the share changes |
| M-10 | FR-14 | Two browsers edit the same cell; the second saves after the first | 409; "Use theirs / Keep mine"; nothing lost | **Pass.** Nothing saved; the panel showed "theirs 19, yours 17" with both buttons; the API answered 409 |
| M-11 | FR-22 | As student6, filter the chart: all, Year 1, Year 3, Semester 4 | Values change and match the engine | **Pass.** All PLO values matched an independent SKS-weighted calculation from the database for every filter |
| M-12 | FR-24 | Print the student, class and cohort reports to PDF on A4 | Readable; charts and tables not cut | **Pass.** 2, 2 and 3 A4 pages; tables break between rows. Small cosmetic point: in the class report the PLO column headings show "1", "6" without "PLO" |
| M-13 | NFR-06, NFR-11 | As student21, change the ID in `/students/[id]` and report addresses to another student's, and open class and cohort pages | Access refused | **Pass.** Another student's profile shows "Page not found"; their report answers 404; class and cohort pages redirect to the student's home |
| M-14 | NFR-09 | A native speaker reviews the Bahasa Indonesia interface (SKS, NIM, CPL, UTS, UAS, Dosen Wali) | Terms correct and consistent | **Not run.** Needs a native speaker. An automated check found the terms used consistently; two strings mix "CPL" with "PLO n" codes, for the reviewer to decide |
| M-15 | O4 | From the head dashboard, count the clicks to a printable cohort report | At most 3 clicks | **Pass.** 1 click (Print report), 2 to the print dialog |
| M-16 | FR-01 | `npm run smoke` after `npm run seed` | All checks pass | **Pass.** 31 of 31 |

---

## 6. Defect log

D-01 to D-13 come from the earlier test log (see [CHANGES.md](../CHANGES.md)). D-14 and D-15 were found while writing the final report, and D-16 during the manual tests above.

| ID | Defect | Status on 30 Nov 2026 | Verified by |
|---|---|---|---|
| D-01 | Missing work isn't counted as zero | Fixed without changing the rule; "Count blanks as 0" | `ranges-and-blanks.test.ts` |
| D-02 | EX cell keeps an old grade | Fixed; optional "Remove these grades" in the import | `canvas-parse`, `canvas-merge` tests |
| D-03 | Scores above max accepted by the import | Fixed; refused above 150% of max | `parse-score.test.ts` |
| D-04 | Re-import can undo the head's weight fixes | Fixed; wizard pre-fills stored weights; dry run lists changes | M-09 |
| D-05 | Hand-made columns duplicated by the import | Fixed; same-title column is adopted | Manual |
| D-06 | Stale results after curriculum edits | Fixed; PLO edits recalculate every class using the PLO | Manual |
| D-07 | Curriculum changes aren't in the audit history | **Open.** Needs a new audit scope (a database change) | – |
| D-08 | Deleting a class deletes its history | Not a defect: history is kept | – |
| D-09 | Assessments can map to PLOs the course doesn't support | Flagged in the Assessments tab for the head | M-09 |
| D-10 | SKS weighting ignores PLO coverage | **Open by decision:** the agreed formula; raise with the client | – |
| D-11 | Import needs a replica set | Handled: Docker starts one; standalone answers 503 | M-07 |
| D-12 | Matching by email only | Not a defect: falls back to NIM | `canvas-parse.test.ts` |
| D-13 | Blank advisor removes advisors in bulk | Works as specified; removal is an explicit choice | Manual |
| D-14 | Lint warning: unused import in `api/me` | Fixed (30 Nov 2026) | `npm run lint` |
| D-15 | Docs said the import falls back to sequential writes on a standalone database | Fixed (30 Nov 2026): docs now say 503 | M-07 |
| D-16 | Gradebook cell cursor had no visible focus outline for keyboard users | Fixed (30 Nov 2026) | M-05 |

---

## 7. Not yet done

- **User testing** (3 lecturers, 3 students) and the timed import of M-01 by a new lecturer.
- **Client acceptance** at the final presentation.
- **M-06**, a real Canvas export from the client, and **M-14**, a native-speaker review of the Indonesian text.

---

## 8. Added after the 30 November run

The results above are the record of that run and are left as they were. Later changes added these tests; run `npm test` for the current totals.

| File | What it checks |
|---|---|
| `evidence.test.ts` | The parts of a PLO value add up to it and to the gap from the target; the score needed on remaining work is exact. Both are compared with the engine on 200 random transcripts |
| `polar.test.ts` | The spider chart leaves a gap where there is no evidence instead of drawing 0%; dots in a lane don't hide each other |
| `demo.test.ts` | Demo mode is off by default, and only the listed API routes may accept a write request in it |

The smoke test also checks that passwordless demo sign-in answers 404 on a normal installation. Recharts was replaced by the app's own SVG charts, so the chart parts of M-02 to M-04, M-11 and M-12 should be repeated before the next hand-over.
