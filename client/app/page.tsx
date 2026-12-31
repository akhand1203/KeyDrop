"use client";
import { useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
type FileRow = { id: string; original_name: string; size_bytes: string };

async function call(path: string, init: RequestInit = {}) {
  const res = await fetch(`${API}/api${path}`, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Request failed. Try again later.");
  return data;
}

export default function Home() {
  const [space, setSpace] = useState<{ shareKey: string; ownerKey: string }>();
  const [key, setKey] = useState("");
  const [files, setFiles] = useState<FileRow[]>([]);
  const [status, setStatus] = useState("");

  const run = (task: () => Promise<void>) =>
    task().catch((e) => setStatus(e.message));

  const create = () => run(async () => {
    setSpace(await call("/spaces", { method: "POST" }));
    setStatus("Space created. Now choose files.");
  });

  const upload = (list: FileList) => run(async () => {
    const headers = { "Content-Type": "application/json", "x-owner-key": space!.ownerKey };
    for (const file of Array.from(list)) {
      setStatus(`Uploading ${file.name}...`);
      const type = file.type || "application/octet-stream";
      const { url, fileId } = await call("/files/upload-url", {
        method: "POST", headers,
        body: JSON.stringify({ name: file.name, type, size: file.size }),
      });
      const put = await fetch(url, { method: "PUT", headers: { "Content-Type": type }, body: file });
      if (!put.ok) throw new Error(`Upload failed for ${file.name}`);
      await call("/files/complete", { method: "POST", headers, body: JSON.stringify({ fileId }) });
    }
    setStatus("Upload complete.");
  });

  const access = () => run(async () => {
    setFiles([]);
    const rows = await call("/spaces/files", { headers: { "x-share-key": key } });
    setFiles(rows);
    setStatus(rows.length ? "" : "No files yet.");
  });

  const download = (id: string) => run(async () => {
    const { url } = await call(`/files/${id}/download-url`, {
      method: "POST", headers: { "x-share-key": key },
    });
    window.location.href = url;
  });

  const button = "rounded bg-blue-600 px-4 py-2 text-white";

  return (
    <main className="mx-auto w-full max-w-xl space-y-8 p-6">
      <h1 className="text-3xl font-bold">KeyDrop</h1>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Send files</h2>
        {!space ? (
          <button className={button} onClick={create}>Create Share Space</button>
        ) : (
          <>
            <p>Share Key: <strong className="font-mono">{space.shareKey}</strong></p>
            <input type="file" multiple onChange={(e) => e.target.files && upload(e.target.files)} />
          </>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Receive files</h2>
        <div className="flex gap-2">
          <input className="min-w-0 flex-1 rounded border px-3" placeholder="XXXX-XXXX-XXXX"
            value={key} onChange={(e) => setKey(e.target.value)} />
          <button className={button} onClick={access}>Access</button>
        </div>
        <ul className="space-y-2">
          {files.map((f) => (
            <li key={f.id} className="flex justify-between gap-3">
              <span className="break-all">{f.original_name} ({(Number(f.size_bytes) / 1048576).toFixed(2)} MB)</span>
              <button className={button} onClick={() => download(f.id)}>Download</button>
            </li>
          ))}
        </ul>
      </section>

      <p role="status">{status}</p>
    </main>
  );
}
