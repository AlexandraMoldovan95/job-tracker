# Job Tracker

A single-file job application tracker with real authentication and database-level data isolation — built with plain HTML/CSS/JS and Supabase (Postgres + Auth + Row Level Security), no framework, no build step.

**[Live demo →](https://job-tracker-69cc42.netlify.app/)**

![Job Tracker screenshot](og-cover.webp)

## Why this exists

A job tracker is a simple CRUD problem on the surface, but it's a good vehicle to demonstrate something that's easy to get wrong: real multi-user data isolation, enforced where it actually matters — the database — not just hidden in the UI. Every row a user creates is tied to their own `auth.uid()` through Postgres Row Level Security policies, so even a broken or malicious client can't read another user's companies or applications. That isolation is verified, not assumed (see *Security* below).

## Features

- **Auth.** Email/password registration and login via Supabase Auth.
- **Companies.** Add, edit, delete, and list the companies you're applying to.
- **Applications.** Each tied to a company, with status (`applied`, `interview`, `offer`, `rejected`, `withdrawn`, `no answer`), date, estimated salary, and notes.
- **Interviews.** Each interview belongs to an application, and an application with its interviews is one hiring process. The *Interviews* tab shows the processes grouped by company (two roles at the same company are two processes in one card), in progress first, with a filter (*All*, *In progress*, *Finished*). Each round has a date and optional time, a type (HR / intro, technical, test / assignment, manager / final, other), a format (online, on-site, phone), whether a test was given and which, a rating from 1 to 5, the next steps and notes; upcoming ones are marked. *Close process* ends it with the application's final status (offer, rejected, withdrawn or no answer), and it can be reopened. Adding an interview to an application still at *Applied* moves it to *Interview*. The Dashboard counts processes in progress and finished (by outcome), interviews, upcoming ones and the average rating.
- **Dashboard.** Total applications, response rate, offers received, a breakdown by status, and your top companies by application count.
- **Resumes.** Up to 20 versions, one per kind of job or company, built in a full-screen editor with a live A4 preview (on a phone, *Edit* / *Preview*). Each version has a format: **Classic** (a round photo, a colour accent, contact details in two columns), **Two columns** (photo, name, contact and the short sections on the left, the rest on the right, each section's column chosen by the person) or **Simple** (black on white, no photo, for companies that read resumes with ATS software), a header (name, headline, email, phone, location, LinkedIn, website, GitHub, all optional) and the sections the person wants: add from presets or their own, rename, hide, reorder, delete. Jobs, schools and projects are entries with a title, organisation, period, location and bullet points. *Print / PDF* opens the browser's print dialog with only the resume on an A4 page; *HTML* downloads a standalone file with the same look (it opens in a browser or in Word); *Duplicate* starts a new version from an existing one. Resumes saved before December 2026 (six plain-text sections) open in the editor with their text in the same sections.
- **Offline-aware PWA.** Installable, with a proper fallback screen when there's no connection — the app talks live to Supabase, so there's no real offline mode, and the service worker deliberately avoids caching the app shell itself (see *Design notes*).

## Security

- **Row Level Security on every table**, scoped to `auth.uid()` — a user can only select, insert, update, or delete their own rows. This isn't just an app-level filter; it's enforced by Postgres itself. The first three tables and their 12 policies are in [`supabase/schema.sql`](supabase/schema.sql); the interviews table and its 4 policies in [`supabase/interviews.sql`](supabase/interviews.sql).
- **An application can only point to one of your own companies.** The insert and update policies on `aplicari` also check that its `companie_id` belongs to you ([`supabase/aplicari_own_company.sql`](supabase/aplicari_own_company.sql)), so a direct API call can't attach an application to someone else's company; the app's own form only ever offers yours anyway.
- **Isolation was tested, not assumed.** A second test account was created specifically to confirm it saw zero companies and zero applications from the first account's data — not just that the queries "looked" scoped correctly. Re-checked on the live project in November 2026: the second account also couldn't rename or delete the first account's company (0 rows affected) or save a row in another user's name (HTTP 403). Every check, with its result and what wasn't checked: [`docs/security-checks.md`](docs/security-checks.md).
- **Size limits on what can be stored** ([`supabase/text_limits.sql`](supabase/text_limits.sql), from a security review in December 2026): RLS keeps each row private, but a signed-in user could still save huge texts through the API and fill the free database. Each text column now has a length cap (200 characters for names and positions, 500 for a website, 5,000 for notes, 20,000 for each resume section) and the salary must be between 0 and 9,999,999,999. The form fields carry the same limits, so typing stops before them; a test checks the page and the SQL agree.
- **A cap on the number of rows per account** ([`supabase/row_limits.sql`](supabase/row_limits.sql)): at most 200 companies, 1,000 applications and 20 resume versions. Without it, one account could still add short rows until the database was full. A trigger counts the account's rows before each new one and refuses past the limit; a lock per account makes two saves at the same moment wait for each other, so both can't slip past the count. The page checks the same numbers when *Add* is clicked, so nobody fills in a form only to have it refused. Checked on the live project with [`supabase/row_limits_check.sql`](supabase/row_limits_check.sql): the shared demo account, with 1 row in each table, could add exactly 199 companies, 999 applications and 19 resume versions before the database refused; the check undoes everything it adds ([details](docs/security-checks.md#3-limits-on-size-and-number-of-rows-7-december-2026)).
- **Interviews follow the same rules** ([`supabase/interviews.sql`](supabase/interviews.sql)): RLS on the new table, and an interview can only point to one of your own applications (checked on insert and on update, like applications and companies). They are deleted with their application (`on delete cascade`), so *Delete account* needs no change. Size limits (500 characters for the test and the next steps, 5,000 for notes) and at most 2,000 interviews per account; a test checks the page and the SQL agree, including the lists of statuses, interview types and formats.
- **Resumes are stored as one object, checked on the way in and on the way out.** The structured resume lives in a `jsonb` column, `continut_json` ([`supabase/cv_structured.sql`](supabase/cv_structured.sql)), capped at 300,000 characters (the page stops at 200,000). When it is drawn, every text goes through escaping, only `http(s)` addresses become links (`javascript:` stays text), and the photo is shown only if it is a small JPEG or PNG inside the resume (a `data:` image): a value changed through the API can't make the page load or run anything. The photo is shrunk to a 320-pixel square in the browser before it is saved, so the original file never leaves the device; the CSP allows `data:` images for it and nothing else new.
- **Users can delete their account and all their data** (header → *Delete account*, confirmed by typing DELETE). The browser can't delete an account with the public key, so this goes through a `security definer` database function, [`supabase/delete_my_account.sql`](supabase/delete_my_account.sql), that only ever acts on the user calling it (`auth.uid()`). The shared demo account is protected from deletion.
- **Strict CSP**: no `'unsafe-inline'` for scripts or styles. All CSS is in `styles.css` and all JS in `logic.js` and `app.js`, so the pages have no `<style>` blocks and no `style=""` or `onclick=""` attributes. Delivered as a real HTTP header via `_headers` on Netlify (not just a `<meta>` tag, which can't carry `frame-ancestors`), plus `X-Frame-Options`, `X-Content-Type-Options`, and a locked-down `Referrer-Policy`.
- **Supabase key in the client is the publishable key** (Supabase's current name for what used to be called the anon key) — it's designed to be public; the real access control is the RLS policies above, not key secrecy.
- **Registration errors are deliberately ambiguous** about whether an email is already registered, to avoid account enumeration.

## Tech stack

- **HTML5 / CSS3 / vanilla JavaScript** — no framework, no bundler, no build step.
- **Supabase** (Postgres + Auth + Row Level Security); the pinned supabase-js file is self-hosted in `vendor/`, checked with Subresource Integrity, so the page loads nothing from other websites.
- **Netlify** for static hosting and the CSP/security headers.

## Design notes

- **Visual direction:** a vaporwave/outrun theme (cyan/magenta on near-black, skewed buttons, CRT scanline overlay, Orbitron + Share Tech Mono) — a deliberate choice to make a CRUD app memorable rather than generic.
- **Light and dark.** The same look in daylight: a pale lavender sky, deep ink, and the same neons darkened until they pass WCAG AA as text (every text measured, in both themes, on every screen). A button on the login card and in the header switches it and remembers the choice; a first visit follows the system setting. `theme-init.js` sets it before the page is drawn, so there's no flash of the other theme. Measuring the dark theme found two status badges under AA (Applied 3.2:1, Withdrawn about 2:1); both were lightened.
- **Modal UX fix:** modals used to close on any click outside them, which meant selecting text inside a field (a click-and-drag that visually ends over the backdrop) could silently discard unsaved input. Fixed by removing backdrop-close entirely — only explicit Cancel or Save — plus a visual cue (the Save button highlights) when there are unsaved changes. From the keyboard, Escape works like Cancel, Tab stays inside the window, and focus returns to the button that opened it; screen readers announce it as a dialog.
- **Service worker scope, deliberately narrow:** it exists only to make the app installable and to show a proper offline fallback page — it does **not** cache `index.html`/CSS/JS, because the app is live-data-dependent anyway, and caching the app shell would just produce the classic PWA bug of users stuck on a stale version after a deploy.
- **Stripe integration is demonstration-only**, explicitly in test mode (`buy.stripe.com/test_...`) — it opens a Stripe-hosted Payment Link with no backend or webhook behind it; no real payment is possible, and the app never grants access based on payment.

## Run it yourself

No build step and nothing to install. To try it without an account, open the live demo and press **Login demo**: sample data, stored only in your browser.

To run it on your own database:

1. Create a free project at [supabase.com](https://supabase.com).
2. In **SQL Editor**, run [`supabase/schema.sql`](supabase/schema.sql) (the three tables and their RLS policies), then [`supabase/aplicari_own_company.sql`](supabase/aplicari_own_company.sql) (an application can only point to your own company), then [`supabase/delete_my_account.sql`](supabase/delete_my_account.sql) (the "Delete account" function), then [`supabase/text_limits.sql`](supabase/text_limits.sql) (the size limits), then [`supabase/row_limits.sql`](supabase/row_limits.sql) (the number of rows per account; [`supabase/row_limits_check.sql`](supabase/row_limits_check.sql) checks it without leaving anything behind), then [`supabase/cv_structured.sql`](supabase/cv_structured.sql) (the column the resume editor saves to), then [`supabase/interviews.sql`](supabase/interviews.sql) (the interviews table and the "no answer" status).
3. In **Settings → API**, copy the project URL and the publishable (anon) key into the two constants at the top of [`app.js`](app.js). The publishable key is meant to be public; RLS is what protects the data.
4. Put the same project URL in the `connect-src` part of the CSP, in [`_headers`](_headers) and in the `<meta>` CSP in `index.html`, or the browser will block the requests.
5. Serve the folder over HTTP (for example `npx serve .`), or drag it into Netlify. Opening `index.html` straight from the disk won't register the service worker.

## Tests

```bash
node --test "tests/*.test.js"
```

50 unit tests for `logic.js`, the part with no DOM and no Supabase, and the size limits: escaping user text (markup typed into a company name or anywhere in a resume stays text, in the app and in the exported file), the auth messages (registering with an email that already has an account doesn't confirm it), the Dashboard numbers (response rate with no applications, rounding, top 5 companies; "no answer" isn't an answer), the interviews (grouped by company, in progress first, rounds in order of day and hour, the filters, the average rating, the Dashboard counts, the endings are exactly the statuses that close a process), the resumes (an old six-section resume, or one from the first version's single text column, opens with nothing cut; whatever comes back from the database becomes a well-formed resume; the three formats, and which column each section goes to; hidden and empty sections left out; only http(s) links; only a small JPEG or PNG photo; the HTML file has its styles inside and loads nothing from other websites; every class has a rule in `cv-templates.css`; a safe file name), when "Back to top" shows (only on a page at least two screens tall, after half a screen of scrolling) the theme choice (a saved choice wins over the system setting), and the limits (the form fields and `text_limits.sql`, the *Add* buttons and `row_limits.sql`, use the same numbers; a refused save gets a plain sentence). Plain Node, nothing to install; they run in CI on every push. Writing them found one small bug, fixed: a resume named with spaces only was exported as `.html`, with no name. The parts that need a browser or the database (login, CRUD, RLS, the modals) were tested by hand and with scripted browser runs, see [Security](#security).

## Project structure

```
index.html         — the application shell and markup
styles.css         — all the app's styles, both themes
logic.js           — the pure logic, no DOM: escaping, auth messages, Dashboard numbers, resumes (structure, formats, export), theme choice
cv-templates.css   — how a resume looks (Classic, Two columns, Simple): the preview, the print and the downloaded file use it
theme-init.js      — puts the light or dark theme on the page before it's drawn
app.js             — auth, CRUD, rendering and events (the page side), demo mode
tests/             — unit tests for logic.js (node --test)
sw.js              — service worker (install + offline fallback only)
offline.html       — offline fallback page, with offline.css
manifest.json      — PWA manifest
_headers           — Netlify security headers (CSP, X-Frame-Options, ...)
icons/             — PWA icons
supabase/          — schema.sql (tables + RLS policies), aplicari_own_company.sql, delete_my_account.sql, text_limits.sql, row_limits.sql, cv_structured.sql, interviews.sql
docs/              — security-checks.md (the isolation and delete-account checks, with results)
```

## License

MIT — see [LICENSE](LICENSE).
