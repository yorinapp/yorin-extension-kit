// Starts the local mock site for the examples (and any of your extensions that use
// *.example.invalid URLs in tests.json). Leave it running and, in another terminal:
//
//   npm run debug -- manga-example popular 1 --mock
//   npm run live -- manga-example anime-example --mock
//
// Options: --port <n> (default 4555, or the port in $YORIN_MOCK_URL)
import { parseArgs } from "node:util";
import { loadRoutes, mockBase, startMock } from "./lib/mock.mjs";

const { values } = parseArgs({ options: { port: { type: "string" } } });
const port = Number(values.port ?? new URL(mockBase()).port) || 4555;
try {
  await startMock({ port });
} catch (error) {
  console.error(error.code === "EADDRINUSE" ? `Port ${port} is in use; try npm run mock -- --port ${port + 1} (and set YORIN_MOCK_URL=http://127.0.0.1:${port + 1})` : error.message);
  process.exit(1);
}
console.log(`Mock site on http://127.0.0.1:${port}/ (${loadRoutes().length} routes). Ctrl+C stops it.`);
if (port !== 4555 && !process.env.YORIN_MOCK_URL) console.log(`Other terminals need YORIN_MOCK_URL=http://127.0.0.1:${port}`);
