import { appendFileSync } from "node:fs";
import { createServer, request as proxyRequest } from "node:http";

const script = String.raw`
const tracks = [];
let stalled = false;
const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
navigator.mediaDevices.getUserMedia = async (constraints) => {
  const stream = await capture(constraints);
  tracks.push(...stream.getAudioTracks());
  return stream;
};

const Context = window.AudioContext;
window.AudioContext = class extends Context {
  constructor(...args) {
    super(...args);
    const worklet = this.audioWorklet;
    if (!worklet) return;
    const addModule = worklet.addModule.bind(worklet);
    worklet.addModule = (...args) => {
      if (stalled) return addModule(...args);
      stalled = true;
      return new Promise(() => {}); // Hold setup after real microphone permission on the first attempt.
    };
  }
};

let previous = "";
setInterval(() => {
  const next = JSON.stringify({
    view: document.body?.dataset.view,
    stalled,
    tracks: tracks.map(track => track.readyState),
  });
  if (next === previous) return;
  previous = next;
  void fetch("/__test_state", { method: "POST", body: next });
}, 200);
`;

createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/__test_mic.js") {
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(script);
  }
  if (url.pathname === "/__test_state" && req.method === "POST") {
    let json = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => { json += chunk; });
    req.on("end", () => {
      const { view, stalled, tracks } = JSON.parse(json);
      appendFileSync("android-weblibre.jsonl", JSON.stringify({ at: new Date().toISOString(), view, stalled, tracks }) + "\n");
      res.writeHead(204).end();
    });
    return;
  }

  const headers = { ...req.headers, "accept-encoding": "identity" };
  const outgoing = proxyRequest({ hostname: "localhost", port: 4322, method: req.method, path: req.url, headers }, (upstream) => {
    if (url.pathname !== "/" || url.searchParams.get("micProof") !== "1" || req.method !== "GET") {
      res.writeHead(upstream.statusCode, upstream.headers);
      return upstream.pipe(res);
    }
    upstream.setEncoding("utf8");
    let html = "";
    upstream.on("data", (chunk) => { html += chunk; });
    upstream.on("end", () => {
      const out = html.replace("<head>", '<head><script src="/__test_mic.js"></script>');
      res.writeHead(upstream.statusCode, { ...upstream.headers, "content-length": Buffer.byteLength(out) });
      res.end(out);
    });
  });
  outgoing.on("error", () => res.writeHead(502).end());
  req.pipe(outgoing);
}).listen(4323, "127.0.0.1", () => console.log("WebLibre verification proxy on 4323"));
