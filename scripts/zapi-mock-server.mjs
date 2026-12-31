import http from "node:http";

const port = Number(process.env.PORT || 9999);
const requests = [];

const server = http.createServer((req, res) => {
  const url = req.url || "/";

  if (req.method === "GET" && url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (req.method === "GET" && url === "/__requests") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(requests));
    return;
  }

  if (req.method === "DELETE" && url === "/__requests") {
    requests.length = 0;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ cleared: true }));
    return;
  }

  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const raw = Buffer.concat(chunks).toString("utf8");
    let body = raw;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      /* keep raw */
    }
    requests.push({
      method: req.method,
      url,
      headers: req.headers,
      body,
      receivedAt: new Date().toISOString(),
    });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ zaapId: "mock-zaap-id", messageId: `mock-${requests.length}` }));
  });
});

server.listen(port, "0.0.0.0", () => {
  console.log(`[zapi-mock] Listening on http://0.0.0.0:${port}`);
});
