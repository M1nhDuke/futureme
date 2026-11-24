// Fires the scheduled (cron) handler of a running `npm run dev` (wrangler dev --test-scheduled).
//
//   npm run cron:local
//   npm run cron:local -- 8788        (custom port)
const port = process.argv[2] ?? "8787";
const url = `http://localhost:${port}/cdn-cgi/handler/scheduled?cron=${encodeURIComponent("0 * * * *")}`;

try {
  const response = await fetch(url);
  console.log(`${response.status} ${response.statusText}: ${await response.text()}`);
  console.log("Check the `npm run dev` terminal for the delivery_run log line.");
} catch (err) {
  console.error(`Could not reach ${url}. Is \`npm run dev\` running?`, err.message);
  process.exitCode = 1;
}
