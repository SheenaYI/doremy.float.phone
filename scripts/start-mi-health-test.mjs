import { readFile } from "node:fs/promises";
import { createServer } from "node:https";
import next from "next";

const [keyFile, certificateFile] = process.argv.slice(2);
if (!keyFile || !certificateFile) {
  console.error("Usage: node scripts/start-mi-health-test.mjs <server-key.pem> <server-cert.pem>");
  process.exit(1);
}

const hostname = "127.0.0.1";
const port = 3443;
const [key, cert] = await Promise.all([readFile(keyFile), readFile(certificateFile)]);
const app = next({ dev: false, hostname, port });
await app.prepare();
const handle = app.getRequestHandler();
createServer({ key, cert }, async (request, response) => {
  try {
    await handle(request, response);
  } catch {
    if (!response.headersSent) response.statusCode = 500;
    response.end();
  }
}).listen(port, hostname, () => console.log("F 健康测试站已启动 https://127.0.0.1:3443"));
