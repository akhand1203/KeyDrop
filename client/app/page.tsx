"use client";
import { useState } from "react";
import { Bricolage_Grotesque } from "next/font/google";

const font = Bricolage_Grotesque({ subsets: ["latin"] });
const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
type FileRow = { id: string; original_name: string; size_bytes: string };
type Progress = Record<string, number>;

async function call(path: string, init: RequestInit = {}) {
  const res = await fetch(`${API}/api${path}`, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Request failed. Try again later.");
  return data;
}

// XMLHttpRequest is used because fetch cannot report upload progress.
function put(url: string, file: File, type: string, onProgress: (p: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", type);
    xhr.upload.onprogress = (e) => onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`Upload failed for ${file.name}`)));
    xhr.onerror = () => reject(new Error("Upload failed. Check your connection."));
    xhr.send(file);
  });
}

const css = `
@keyframes beam { 50% { transform: translateX(-50%) rotate(7deg); opacity: .75 } }
@keyframes drift { to { background-position: 0 -600px } }
@keyframes reveal { from { opacity: 0; letter-spacing: .5em; filter: blur(14px) } }
@keyframes pop { from { opacity: 0; transform: translateY(24px); filter: blur(6px) } }
@keyframes swing { 0% { transform: translateY(-30px) rotate(-12deg); opacity: 0 } 60% { transform: rotate(4deg); opacity: 1 } 100% { transform: rotate(-2deg) } }
@keyframes stripes { to { background-position: 40px 0 } }
.scene { background: radial-gradient(ellipse at 50% -10%, #1e3a5f 0%, #0a1224 45%, #03050c 100%) }
.beam { position: absolute; top: -10%; left: 50%; width: 70vw; height: 110%; transform: translateX(-50%) rotate(-7deg); transform-origin: top; background: linear-gradient(rgba(255,214,140,.28), transparent 75%); clip-path: polygon(46% 0, 54% 0, 100% 100%, 0 100%); filter: blur(24px); animation: beam 12s ease-in-out infinite }
.dust { position: absolute; inset: 0; background-image: radial-gradient(1px 1px at 20% 30%, #fff8, transparent), radial-gradient(1.5px 1.5px at 70% 60%, #ffd98a99, transparent), radial-gradient(1px 1px at 45% 80%, #fff6, transparent); background-size: 200px 300px, 300px 200px, 150px 150px; animation: drift 40s linear infinite }
.title { animation: reveal 1.6s cubic-bezier(.2,.7,.2,1) both; background: linear-gradient(#fff 30%, #e9b44c); -webkit-background-clip: text; background-clip: text; color: transparent }
.pop { animation: pop .8s cubic-bezier(.2,.8,.2,1) both }
.swing { animation: swing .9s ease-out both }
.bar { background: repeating-linear-gradient(45deg,#f5c665 0 10px,#d99a2b 10px 20px); background-size: 56px 56px; animation: stripes 1s linear infinite; transition: width .2s }
@media (prefers-reduced-motion: reduce) { .beam,.dust,.title,.pop,.swing,.bar { animation: none } }
`;

const button =
  "rounded-full bg-amber-300 px-6 py-3 font-bold text-slate-950 transition duration-300 hover:bg-amber-200 hover:shadow-[0_0_30px_rgba(252,211,77,.55)] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-40 disabled:hover:shadow-none";
const panel = "pop space-y-5 rounded-3xl border border-white/15 bg-white/5 p-7 shadow-2xl backdrop-blur-xl [animation-delay:.5s]";

function Bar({ value }: { value: number }) {
  return (
    <div className="h-3 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <div className="bar h-full rounded-full" style={{ width: `${value}%` }} />
    </div>
  );
}

export default function Home() {
  const [space, setSpace] = useState<{ shareKey: string; ownerKey: string }>();
  const [key, setKey] = useState("");
  const [files, setFiles] = useState<FileRow[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploads, setUploads] = useState<Progress>({});
  const [downloads, setDownloads] = useState<Progress>({});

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
    setUploads({});
    run(async () => {
      const headers = { "Content-Type": "application/json", "x-owner-key": space!.ownerKey };
      for (const file of chosen) {
        const set = (p: number) => setUploads((u) => ({ ...u, [file.name]: p }));
        set(0);
        setStatus(`Uploading ${file.name}…`);
        const type = file.type || "application/octet-stream";
        const { url, fileId } = await call("/files/upload-url", {
          method: "POST", headers,
          body: JSON.stringify({ name: file.name, type, size: file.size }),
        });
        await put(url, file, type, (p) => set(Math.min(p, 99)));
        await call("/files/complete", { method: "POST", headers, body: JSON.stringify({ fileId }) });
        set(100);
      }
      setStatus("🎉 Upload complete. Share your key.");
    });
  };

  const access = () => run(async () => {
    setFiles([]);
    setDownloads({});
    const rows = await call("/spaces/files", { headers: { "x-share-key": key } });
    setFiles(rows);
    setStatus(rows.length ? "" : "No files in this space yet.");
  });

  const download = (file: FileRow) => run(async () => {
    const set = (p: number) => setDownloads((d) => ({ ...d, [file.id]: p }));
    set(0);
    const { url } = await call(`/files/${file.id}/download-url`, {
      method: "POST", headers: { "x-share-key": key },
    });
    try {
      const res = await fetch(url);
      if (!res.ok || !res.body) throw new Error();
      const reader = res.body.getReader();
      const parts: BlobPart[] = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        got += value.length;
        set(Math.min(99, Math.round((got / Number(file.size_bytes)) * 100)));
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob(parts));
      link.download = file.original_name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      set(100);
    } catch {
      window.location.href = url; // plain download if progress tracking fails
    }
  });

  const copy = async () => {
    await navigator.clipboard.writeText(space!.shareKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className={`${font.className} scene relative min-h-screen w-full overflow-hidden text-slate-100`}>
      <style>{css}</style>
      <div aria-hidden className="beam" />
      <div aria-hidden className="dust" />

      <main className="relative mx-auto max-w-4xl px-5 py-16 sm:py-24">
        <header className="mb-8 text-center">
          <h1 className="title text-6xl font-extrabold tracking-tight sm:text-9xl">KeyDrop</h1>
          <p className="pop mt-4 text-lg text-slate-300 [animation-delay:.9s]">Drop files, share a key, pick them up anywhere. No account needed.</p>
        </header>

        <div role="status" className="mb-5 flex min-h-11 justify-center">
          {status && <p key={status} className="pop rounded-full border border-amber-300/40 bg-black/40 px-5 py-2 font-semibold text-amber-200">{status}</p>}
        </div>

        <div className="grid items-start gap-6 md:grid-cols-2">
          <section className={panel}>
            <h2 className="text-2xl font-extrabold">Send files</h2>
            {!space ? (
              <button className={`${button} w-full`} onClick={create} disabled={busy}>
                {busy ? "Please wait…" : "Create share space"}
              </button>
            ) : (
              <>
                <div className="swing relative rounded-l-[2.5rem] rounded-r-2xl bg-gradient-to-br from-amber-200 to-amber-400 py-4 pl-14 pr-4 text-slate-950 shadow-[0_10px_40px_rgba(252,211,77,.3)]">
                  <span aria-hidden className="absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full bg-white shadow-inner" />
                  <p className="text-sm">Your share key</p>
                  <p className="break-all text-2xl font-extrabold tracking-wide">{space.shareKey}</p>
                  <button onClick={copy} className="font-bold underline">{copied ? "✓ Copied" : "Copy key"}</button>
                </div>
                <label
                  className={`block cursor-pointer rounded-2xl border-3 border-dashed p-8 text-center font-bold transition focus-within:outline-2 focus-within:outline-amber-300 ${dragging ? "scale-105 border-amber-300 bg-amber-300/20" : "border-white/25 bg-black/20 hover:border-amber-300/70"}`}
                  onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => { e.preventDefault(); setDragging(false); if (!busy) upload(e.dataTransfer.files); }}
                >
                  <span aria-hidden className={`block text-5xl ${busy ? "animate-bounce" : ""}`}>↑</span>
                  Drop files or click to choose
                  <span className="mt-1 block text-sm font-normal">Up to 100 MB each. Deleted if not downloaded within 6 hours.</span>
                  <input type="file" multiple className="sr-only" disabled={busy}
                    onChange={(e) => { if (e.target.files) upload(e.target.files); e.target.value = ""; }} />
                </label>
                <ul className="space-y-3">
                  {Object.entries(uploads).map(([name, p]) => (
                    <li key={name} className="pop">
                      <p className="mb-1 flex justify-between gap-3 text-sm font-semibold">
                        <span className="break-all">{name}</span>
                        <span>{p === 100 ? "✅" : `${p}%`}</span>
                      </p>
                      <Bar value={p} />
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section className={panel}>
            <h2 className="text-2xl font-extrabold">Receive files</h2>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); access(); }}>
              <input aria-label="Share key" placeholder="XXXX-XXXX-XXXX" value={key}
                onChange={(e) => setKey(e.target.value.toUpperCase())}
                className="min-w-0 flex-1 rounded-full border border-white/25 bg-black/30 px-5 font-bold text-white placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-amber-300" />
              <button className={button} disabled={busy || !key.trim()}>Open</button>
            </form>
            <ul className="space-y-3">
              {files.map((f, i) => (
                <li key={f.id} className="pop space-y-2 rounded-2xl border border-white/10 bg-black/30 p-4" style={{ animationDelay: `${i * 80}ms` }}>
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-all font-bold">{f.original_name}</p>
                      <p className="text-sm">{(Number(f.size_bytes) / 1048576).toFixed(2)} MB</p>
                    </div>
                    <button className={button} onClick={() => download(f)} disabled={busy}>
                      {downloads[f.id] === 100 ? "✓ Saved" : "Download"}
                    </button>
                  </div>
                  {downloads[f.id] !== undefined && <Bar value={downloads[f.id]} />}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
    </div>
  );
}