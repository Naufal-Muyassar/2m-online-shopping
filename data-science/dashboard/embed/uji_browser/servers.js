const http = require("http"), fs = require("fs");
const inner = (sandbox, js) => `<iframe sandbox="${sandbox}" srcdoc="&lt;script&gt;${js.replace(/"/g, "&quot;")}&lt;/script&gt;"></iframe>`;
const msg = (o) => `window.top.postMessage(${JSON.stringify(o)},'*')`;
const paginas = {
  "/siap-nested": inner("allow-scripts allow-same-origin", msg({ type: "2m-dashboard-siap" })),
  "/siap-null": inner("allow-scripts", msg({ type: "2m-dashboard-siap" })),
  "/galat": inner("allow-scripts allow-same-origin", msg({ type: "2m-dashboard-galat", pesan: "Token kedaluwarsa" })),
  "/tidur": "<h1>Zzzz This app has gone to sleep due to inactivity</h1>",
  "/lambat": `<script>setTimeout(()=>{${msg({ type: "2m-dashboard-siap" })}},1000)</script><p>memuat</p>`,
};
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/") { res.setHeader("content-type", "text/html"); return res.end('<div id="root"></div><script src="/bundle.js"></script>'); }
  if (u.pathname === "/bundle.js") { res.setHeader("content-type", "text/javascript"); return res.end(fs.readFileSync("bundle.js")); }
  res.end("");
}).listen(5000);
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x"); res.setHeader("content-type", "text/html");
  res.end(paginas[u.pathname] || "<p>404</p>");
}).listen(5001);
console.log("server siap");
