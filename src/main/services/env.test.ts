import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseEnvFile } from "./env.js";

describe("parseEnvFile", () => {
  it("reads key/value pairs while ignoring comments and blank lines", () => {
    assert.deepEqual(
      parseEnvFile(`
# comment
GOOGLE_CLIENT_ID=my-client-id

GOOGLE_CLIENT_SECRET = "my-secret"
      `),
      {
        GOOGLE_CLIENT_ID: "my-client-id",
        GOOGLE_CLIENT_SECRET: "my-secret",
      }
    );
  });

  it("ignores malformed lines and empty keys", () => {
    assert.deepEqual(parseEnvFile("not-a-pair\n=value\nGOOD=1"), { GOOD: "1" });
  });
});
