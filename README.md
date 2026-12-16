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
