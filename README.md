# KeyDrop

Share photos, videos, PDFs and other files between devices with a secret key. No account or app needed.

**Live demo:** https://key-drop-roan.vercel.app
The backend runs on a free server, so the first request may take about a minute.

## Features
- Create a share space and get a 12-character Share Key
- Upload multiple files (up to 100 MB each), with drag and drop and progress bars
- Download files on any device using the Share Key
- Files not downloaded within 6 hours are deleted automatically
- Share spaces expire after 7 days

## How it works
1. The sender creates a space. The server returns a read-only Share Key and a separate sender key.
2. The browser uploads files directly to Backblaze B2 using short-lived presigned URLs.
3. The receiver enters the Share Key and gets a short-lived download link.

## Tech stack
| Layer | Technology |
|---|---|
| Frontend | Next.js, React, TypeScript, Tailwind CSS (Vercel) |
| Backend | Node.js, Express, TypeScript (Render) |
| Database | PostgreSQL (Neon) |
| Storage | Backblaze B2, S3-compatible API |

## Security
- Only HMAC-SHA256 hashes of keys are stored
- Uploading needs the sender key; the Share Key can only list and download
- The storage bucket is private
- Rate limits on creating spaces, listing files and downloading

Anyone with a Share Key can download its files, so treat it like a password.

## Run locally

### 1. Clone
```bash
git clone https://github.com/akhand1203/KeyDrop.git
cd KeyDrop
```

### 2. Create the database tables
```sql
create table share_spaces (
  id uuid primary key default gen_random_uuid(),
  key_hash text unique not null,
  owner_hash text unique not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  revoked_at timestamptz
);

create table files (
  id uuid primary key default gen_random_uuid(),
  share_space_id uuid not null references share_spaces(id) on delete cascade,
  object_key text unique not null,
  original_name text not null,
  mime_type text not null,
  size_bytes bigint not null,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  downloaded_at timestamptz
);
```

### 3. Add `server/.env`
```
DATABASE_URL=
KEY_SECRET=
B2_ENDPOINT=
B2_REGION=
B2_BUCKET=
B2_KEY_ID=
B2_APP_KEY=
```

Your B2 bucket also needs a CORS rule that allows `PUT`, `GET` and `HEAD` from your frontend's address. See `server/set-cors.ts`.

### 4. Start both apps
```bash
cd server && npm install && npx tsx index.ts
```
In a second terminal:
```bash
cd client && npm install && npm run dev
```
Open http://localhost:3000.

## Planned
- Delete files and revoke a Share Key
- Download all files as a ZIP
- Automated tests

## Author
Akhand Pratap Singh ([@akhand1203](https://github.com/akhand1203))
