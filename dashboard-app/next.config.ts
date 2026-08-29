import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // Silences the "detected multiple lockfiles" warning: this app is nested
  // inside the lantern repo (which has its own bun.lock), so Next's
  // file-tracing needs to be told its root is this directory, not the
  // parent repo's.
  outputFileTracingRoot: path.join(__dirname),
  // This is a generated scaffold copied onto a consumer's machine, not a
  // hand-written app — AGENTS.md/CLAUDE.md have no reason to exist there.
  agentRules: false,
};

export default nextConfig;
