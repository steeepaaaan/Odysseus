// Evaluate a JS expression in the running Electron renderer over CDP.
// Usage: node scripts/cdp-eval.mjs <expression-file> [timeout-ms]
import fs from "node:fs";

const file = process.argv[2];
if (!file) {
  console.error(
    "usage: node scripts/cdp-eval.mjs <expression-file> [timeout-ms]"
  );
  process.exit(1);
}
const expression = fs.readFileSync(file, "utf8");
const timeoutMs = Number(process.argv[3] ?? 10 * 60 * 1000);

const targets = await (await fetch("http://127.0.0.1:9222/json/list")).json();
const target = targets.find((entry) => entry.type === "page");
if (!target) {
  console.error("No page target found on port 9222");
  process.exit(1);
}
console.error(`[cdp] target: ${target.title} ${target.url}`);

const ws = new WebSocket(target.webSocketDebuggerUrl);
const pending = new Map();
let nextId = 1;

const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

ws.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
    return;
  }
  if (message.method === "Runtime.consoleAPICalled") {
    const text = (message.params.args ?? [])
      .map((arg) => arg.value ?? arg.description ?? arg.type)
      .join(" ");
    console.error(`[console.${message.params.type}] ${text}`);
  } else if (message.method === "Runtime.exceptionThrown") {
    const details = message.params.exceptionDetails;
    console.error(
      `[exception] ${details.text} ${details.exception?.description ?? ""}`
    );
  }
};

await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = (error) =>
    reject(new Error(`WebSocket error: ${error.message ?? error}`));
});

const timer = setTimeout(() => {
  console.error(`[cdp] timed out after ${timeoutMs} ms`);
  ws.close();
  process.exit(1);
}, timeoutMs);

try {
  await send("Runtime.enable");
  const result = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (result.exceptionDetails) {
    console.error(
      "EVALUATION EXCEPTION:",
      result.exceptionDetails.exception?.description ??
        result.exceptionDetails.text
    );
    process.exitCode = 1;
  } else {
    console.log(JSON.stringify(result.result?.value ?? null, null, 2));
  }
} finally {
  clearTimeout(timer);
  ws.close();
}
