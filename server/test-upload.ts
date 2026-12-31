const API = "http://localhost:4000/api";

async function main() {
  const space: any = await (await fetch(`${API}/spaces`, { method: "POST" })).json();
  const headers = { "Content-Type": "application/json", "x-owner-key": space.ownerKey };
  const body = Buffer.from("Hello from KeyDrop");

  const up: any = await (await fetch(`${API}/files/upload-url`, {
    method: "POST", headers,
    body: JSON.stringify({ name: "hello.txt", type: "text/plain", size: body.length }),
  })).json();

  const put = await fetch(up.url, { method: "PUT", headers: { "Content-Type": "text/plain" }, body });
  console.log("Upload to B2:", put.status);

  const done = await fetch(`${API}/files/complete`, {
    method: "POST", headers, body: JSON.stringify({ fileId: up.fileId }),
  });
  console.log("Complete:", await done.json());
}

main();