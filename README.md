# Arkos

Source code for [arkos.am](https://arkos.am), the Arkos website.

| Folder | What's in it |
| --- | --- |
| `frontend` | The website: Next.js, TypeScript, Tailwind |
| `backend` | The API: ASP.NET Core on .NET 10, PostgreSQL |
| `deploy` | The self-updating dev site. After changing it, run `deploy/dev/install.ps1` again |
| `design` | The Arkos logo files |

## Run it

With Docker running:

```
docker compose up --build --wait
```

Then open http://localhost:3100.

## The admin account

There is one account and no sign-up page. With the site running, create it from the command line. It asks for an email address and a password, then shows a code to scan with an authenticator app:

```
docker compose exec api dotnet Arkos.Api.dll admin create
```

Then sign in at http://localhost:3100/admin. If you lose the password or the phone, use `admin reset-password` or `admin reset-authenticator` in the same way.

## Visitors' countries

Visits are counted anonymously per day, page, country and device. The country comes from MaxMind's free GeoLite file, which each installation downloads for itself. To turn it on, set `MAXMIND_ACCOUNT` and `MAXMIND_KEY` in a `.env` file beside the Compose file. Without them, countries are unknown and everything else works. On your own machine, `PRETEND_COUNTRY=AM` makes every visitor come from Armenia.

## Languages

The site has words in English, Armenian and Russian, in `frontend/src/content`. Pages have the same address in every language; the visitor's choice is kept in a cookie. All of this is hidden for now: `LANGUAGES_ON` in `frontend/src/content/languages.ts` switches it on. Armenian and Russian are then offered once they are switched on in Admin.

## Test it

```
cd backend && dotnet test
cd frontend && npm test
```

The browser tests need the site running with a made-up GitHub and LeetCode:

```
docker compose -f compose.yaml -f compose.test.yaml up --build --wait
cd frontend && npm run e2e
```

## How changes get in

Each change is made on a `feature/*` branch and goes to `dev` by pull request, once every test and security scan passes. Every merge to `dev` updates the dev site. A pull request from `dev` to `main` is a release.

## Copyright

© 2026 Sausoon Abedian. All rights reserved. The code is public to read. No permission is given to reuse it, or the Arkos name and logos.
