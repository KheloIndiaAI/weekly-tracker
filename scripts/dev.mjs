// Runs the Worker (API + local D1) and the Vite dev server together. Ctrl+C stops both.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

mkdirSync("dist", { recursive: true });
const run = (args) => spawn("npx", args, { stdio: "inherit", shell: true });
const children = [
  run(["wrangler", "dev", "--port", "8787", "--ip", "127.0.0.1"]),
  run(["vite", ...process.argv.slice(2)]),
];
const stop = () => children.forEach((child) => child.kill());
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
children.forEach((child) => child.on("exit", (code) => code && process.exit(code)));
