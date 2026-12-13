# GitHub League API

Standalone Express service using a local SQLite file database (`prisma/dev.db`).

## Run

`cp .env.example .env`, set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and then run:

```sh
npm install
npx prisma db push
npm run prisma:seed
npm run dev
```

Run `npm test` for the scoring and external-repository filtering tests.

## Quick verification

```sh
curl http://localhost:4000/health
curl 'http://localhost:4000/leaderboard?page=1&pageSize=20'
curl 'http://localhost:4000/communities?page=1&pageSize=20'
```

Authenticate in a browser through `GET /auth/github`; its signed, httpOnly `session` cookie is used for the protected endpoints. Use `curl -b cookies.txt -c cookies.txt` after OAuth to test `/auth/me`, `/sync/me`, and admin endpoints. The API returns list envelopes as `{ data, meta: { total, page, pageSize } }` and errors as `{ error: { code, message } }`.
