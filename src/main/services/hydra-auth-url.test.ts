import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DEFAULT_HYDRA_AUTH_URL,
  resolveHydraAuthBaseUrl,
} from "./hydra-auth-url.js";

describe("Hydra auth base URL", () => {
  it("uses the current Hydra auth host when no URL is configured", () => {
    assert.equal(resolveHydraAuthBaseUrl(), DEFAULT_HYDRA_AUTH_URL);
    assert.equal(resolveHydraAuthBaseUrl(""), DEFAULT_HYDRA_AUTH_URL);
  });

  it("replaces the retired hydra.la host that returns Cloudflare 522", () => {
    assert.equal(
      resolveHydraAuthBaseUrl("https://hydra.la"),
      DEFAULT_HYDRA_AUTH_URL
    );
    assert.equal(
      resolveHydraAuthBaseUrl("https://www.hydra.la/"),
      DEFAULT_HYDRA_AUTH_URL
    );
    assert.equal(
      resolveHydraAuthBaseUrl("HTTP://HYDRA.LA"),
      DEFAULT_HYDRA_AUTH_URL
    );
  });

  it("keeps a configured staging or custom auth host", () => {
    assert.equal(
      resolveHydraAuthBaseUrl("https://auth.staging.hydralauncher.gg/"),
      "https://auth.staging.hydralauncher.gg"
    );
  });

  it("trims whitespace and trailing slashes from valid URLs", () => {
    assert.equal(
      resolveHydraAuthBaseUrl("  https://auth.hydralauncher.gg///  "),
      "https://auth.hydralauncher.gg"
    );
  });
});
