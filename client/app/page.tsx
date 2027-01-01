"use client";
import { useState } from "react";
import { Bricolage_Grotesque } from "next/font/google";

const font = Bricolage_Grotesque({ subsets: ["latin"] });
const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
type FileRow = { id: string; original_name: string; size_bytes: string };

async function call(path: string, init: RequestInit = {}) {
  const res = await fetch(`${API}/api${path}`, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Request failed. Try again later.");
  return data;
}

const button =
  "rounded-lg bg-[#2747D4] px-5 py-3 font-semibold text-white hover:bg-[#1d37ab] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2747D4] disabled:opacity-50";
const panel = "rounded-2xl border-2 border-[#14213D] bg-white p-6 space-y-4";

export default function Home() {
  const [space, setSpace] = useState<{ shareKey: string; ownerKey: string }>();
  const [key, setKey] = useState("");
  const [files, setFiles] = useState<FileRow[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    try {
      await task();
    } catch (e) {
      setStatus((e as Error).message);
    }
    setBusy(false);
  };

  const create = () => run(async () => {
    setSpace(await call("/spaces", { method: "POST" }));
    setStatus("Space created. Add your files.");
  });

  const upload = (list: FileList) => {
    const chosen = Array.from(list);
    run(async () => {
      const headers = { "Content-Type": "application/json", "x-owner-key": space!.ownerKey };
      for (const file of chosen) {
        setStatus(`Uploading ${file.name}…`);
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
  };

  const access = () => run(async () => {
    setFiles([]);
    const rows = await call("/spaces/files", { headers: { "x-share-key": key } });
    setFiles(rows);
    setStatus(rows.length ? "" : "No files in this space yet.");
  });

  const download = (id: string) => run(async () => {
    const { url } = await call(`/files/${id}/download-url`, {
      method: "POST", headers: { "x-share-key": key },
    });
    window.location.href = url;
  });

  const copy = async () => {
    await navigator.clipboard.writeText(space!.shareKey);
    setCopied(true);
  };

  return (
    <div className={`${font.className} min-h-screen w-full bg-[#E9EEF2] text-[#14213D]`}>
      <main className="mx-auto max-w-4xl px-5 py-12">
        <header className="mb-10">
          <h1 className="text-5xl font-extrabold tracking-tight sm:text-7xl">KeyDrop</h1>
          <p className="mt-3 text-lg">Drop files here, hand over a key, pick them up anywhere. No account needed.</p>
        </header>

        <p role="status" className="mb-4 min-h-6 font-semibold text-[#2747D4]">{status}</p>

        <div className="grid items-start gap-6 md:grid-cols-2">
          <section className={panel}>
            <h2 className="text-2xl font-bold">Send files</h2>
            {!space ? (
              <button className={`${button} w-full`} onClick={create} disabled={busy}>
                Create share space
              </button>
            ) : (
              <>
                <div className="relative -rotate-2 rounded-l-[2.5rem] rounded-r-xl bg-[#FFC845] py-4 pl-14 pr-4 shadow-[4px_4px_0_#14213D]">
                  <span aria-hidden className="absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full border-2 border-[#14213D] bg-white" />
                  <p className="text-sm">Your share key</p>
                  <p className="break-all text-2xl font-extrabold tracking-wide">{space.shareKey}</p>
                  <button onClick={copy} className="mt-1 font-semibold underline">
                    {copied ? "Copied" : "Copy key"}
                  </button>
                </div>
                <label
                  className="block cursor-pointer rounded-xl border-2 border-dashed border-[#2747D4] p-8 text-center font-semibold focus-within:outline-2 focus-within:outline-[#2747D4] hover:bg-[#eef1fd]"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); if (!busy) upload(e.dataTransfer.files); }}
                >
                  Drop files or click to choose
                  <span className="mt-1 block text-sm font-normal">Up to 100 MB each</span>
                  <input type="file" multiple className="sr-only" disabled={busy}
                    onChange={(e) => { if (e.target.files) upload(e.target.files); e.target.value = ""; }} />
                </label>
              </>
            )}
          </section>

          <section className={panel}>
            <h2 className="text-2xl font-bold">Receive files</h2>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); access(); }}>
              <input aria-label="Share key" placeholder="XXXX-XXXX-XXXX" value={key}
                onChange={(e) => setKey(e.target.value.toUpperCase())}
                className="min-w-0 flex-1 rounded-lg border-2 border-[#14213D] bg-white px-3 font-semibold focus-visible:outline-2 focus-visible:outline-[#2747D4]" />
              <button className={button} disabled={busy || !key.trim()}>Open</button>
            </form>
            <ul className="divide-y divide-[#14213D]/20">
              {files.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="break-all font-semibold">{f.original_name}</p>
                    <p className="text-sm">{(Number(f.size_bytes) / 1048576).toFixed(2)} MB</p>
                  </div>
                  <button className={button} onClick={() => download(f.id)} disabled={busy}>Download</button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
    </div>
  );
}
