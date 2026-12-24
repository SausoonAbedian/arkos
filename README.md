# Arkos

Source code for [arkos.am](https://arkos.am), the Arkos website.

| Folder | What's in it |
| --- | --- |
| `frontend` | The website: Next.js, TypeScript, Tailwind |
| `backend` | The API: ASP.NET Core on .NET 10, PostgreSQL |
| `deploy` | Staging, built and updated by `deploy/staging/install.ps1` |
| `infra` | Production in Azure, described in `main.bicep` and created or updated by `infra/deploy.sh` |
| `scripts` | `check.mjs`, which runs every check on your own machine |
| `design` | The Arkos logo files |

## Where the content is

What the site says is in its code, so a change of a text is a change like any other. Admin only shows how the site is doing.

| What | Where |
| --- | --- |
| Headline, About, contact details | `frontend/src/content/site.ts` |
| Changelog | `frontend/src/content/changelog.ts` |
| Resume, for the page and both PDFs | `backend/src/Arkos.Api/Resume/resume.json` |
| Whose GitHub and LeetCode are followed, how often, and which projects are shown | `Trackers` in `backend/src/Arkos.Api/appsettings.json` |
| Labels, buttons, the privacy page | `frontend/src/content/en.ts` |

The only thing entered in Admin is the LeetCode session, because it is a secret.

## Run it

With Docker running:

```
docker compose up --build --wait
```

Then open http://localhost:3100.

## The copies of the site

| Name | Address | What it's for |
| --- | --- | --- |
| Local copy | `localhost:3100` | Started by the command above. Its data is throwaway |
| Check copy | `localhost:3200` | Made by `scripts/check.mjs` for its tests, and removed when they pass |
| Staging | `localhost:3000` | The `dev` branch, before a release |
| Prod | [arkos.am](https://arkos.am) | What visitors see. Only a release changes it |

To run one more copy beside these, give it a project name and ports of its own:

```
ARKOS_PORT=3110 ARKOS_DB_PORT=5440 docker compose -p arkos-second up --build --wait
```

## The admin account

There is one account and no sign-up page. With the site running, create it from the command line. It asks for an email address and a password, then shows a code to scan with an authenticator app:

```
docker compose exec api dotnet Arkos.Api.dll admin create
```

Then sign in at http://localhost:3100/admin. If you lose the password or the phone, use `admin reset-password` or `admin reset-authenticator` in the same way.

Staging signs in by itself, because only the computer it runs on can open its Admin. The setting is `Admin__AutomaticSignIn` in `deploy/staging/compose.yaml`; the API refuses to start with it on the live site.

## Visitors' countries

Visits are counted anonymously per hour (in UTC), page, country and device. Admin shows the hours in the time zone of the device it is opened on. The country comes from MaxMind's free GeoLite file, which each installation downloads for itself. To turn it on, set `MAXMIND_ACCOUNT` and `MAXMIND_KEY` in a `.env` file beside the Compose file. Without them, countries are unknown and everything else works. On your own machine, `PRETEND_COUNTRY=AM` makes every visitor come from Armenia.

## Backups

The API backs up its database once a day, at 00:00 UTC, and at the first start of a day that has no backup yet. In production the files go to a storage of their own in another region (`infra/backups.bicep`), where the site can add files and do nothing else, and where none can be changed or deleted for 30 days. They are plain zips with one CSV file for each table; the Admin account, the sign-in keys and the LeetCode session are never in them. Admin says on top of Logs how the last one went.

Only the owner of the Azure subscription can open them, in the Azure portal or with a script that also puts one back:

```
bash infra/restore.sh
```

On your own machine the same commands run in the API's container. The backups are in the storage emulator, in the container `backups`:

```
docker compose exec api dotnet Arkos.Api.dll backup make
docker compose cp my-backup.zip api:/tmp/my-backup.zip
docker compose exec api dotnet Arkos.Api.dll backup check /tmp/my-backup.zip
docker compose exec api dotnet Arkos.Api.dll backup restore /tmp/my-backup.zip
```

## Test it

```
cd backend && dotnet test
cd frontend && npm test
```

The browser tests need the site running with a made-up GitHub, LeetCode and Azure Monitor:

```
docker compose -f compose.yaml -f compose.test.yaml up --build --wait
cd frontend && npm run e2e
```

## How changes get in

Each change is made on a `feature/*` branch and goes to `dev` by pull request, once the checks it needs pass on the machine it was made on. What the change touches decides which:

| Level | The change touches | Checks |
| --- | --- | --- |
| 1 | Settings, documents | Passwords and keys |
| 2 | The look or the texts of one page | Also the frontend tests, and that page's whole-site tests |
| 3 | How one feature works, or the resume, whose PDFs the API makes | Also the backend tests, the search for unsafe code and Admin's whole-site tests |
| 4 | Shared parts, such as sign-in, the database or packages | Everything |

```
node scripts/check.mjs level 2 "card by card"
node scripts/check.mjs
```

The words pick the homepage's whole-site tests by name; Admin's always run together. Level 3 can go without words. Without a level, everything runs.

After the push, tell GitHub about the result. It merges nothing into `dev` without it:

```
node scripts/check.mjs report
```

A pull request from `dev` to `main` is a release. Only then do the checks also run on GitHub, with CodeQL for the search for unsafe code, and all of them must pass.

After a merge, `deploy/staging/install.ps1` builds staging from `dev` and updates it.

The repository is public, so switch on the search for passwords and keys before every push:

```
git config core.hooksPath .githooks
```

## Copyright

© 2026 Sausoon Abedian. All rights reserved. The code is public to read. No permission is given to reuse it, or the Arkos name and logos.
