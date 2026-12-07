import { readFileSync } from "node:fs";

/** @type {import('next').NextConfig} */
// Static HTML export (generates the "out" directory) for Render, Tauri, and static web hosts.
// Only enabled during production builds when NEXT_EXPORT is set or not explicitly false.
const isDev = process.env.NODE_ENV === "development";
const isExport = !isDev && process.env.NEXT_EXPORT !== "false";

// Single source of truth for the app version: package.json. Inlined at build time so the
// in-app updater compares GitHub releases against the version actually being shipped.
const { version: appVersion } = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8")
);

const nextConfig = {
  env: {
    NEXT_PUBLIC_APP_VERSION: appVersion,
  },
  ...(isExport && {
    output: "export",
    trailingSlash: true,
    images: { unoptimized: true },
  }),
};

export default nextConfig;
