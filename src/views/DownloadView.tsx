"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Copy } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { useLanguage } from "@/context/LanguageContext";
import { useSiteCopy, container, pageTitle, h2, lead, body, btnPrimary, textLink, GITHUB_URL } from "@/components/site/ui";
import type { SiteCopy } from "@/lib/i18n/siteCopy";
import { FALLBACK_RELEASES, GITHUB_REPO, type GitHubRelease, type ReleaseAsset } from "@/lib/releases";

const CACHE_KEY = "fucuflow_github_releases_v3";
const CACHE_TTL_MS = 10 * 60 * 1000;

type DownloadCopy = SiteCopy["download"];
type Platform = keyof DownloadCopy["platforms"];
type Kind = keyof DownloadCopy["kinds"];
type System = keyof DownloadCopy["systems"];

interface Installer {
  asset: ReleaseAsset;
  platform: Platform;
  kind: Kind;
  system: System;
  order: number;
}

// Read the platform and installer type from a release file name.
function describeAsset(asset: ReleaseAsset): Installer | null {
  const file = asset.name.toLowerCase();
  if (file.endsWith(".exe")) return { asset, platform: "win", kind: "exe", system: "win", order: 0 };
  if (file.endsWith(".msi")) return { asset, platform: "win", kind: "msi", system: "win", order: 1 };
  if (file.endsWith(".dmg")) {
    const arm = file.includes("aarch64") || file.includes("arm64");
    return { asset, platform: arm ? "macArm" : "macIntel", kind: "dmg", system: "mac", order: arm ? 2 : 3 };
  }
  if (file.endsWith(".appimage")) return { asset, platform: "linux", kind: "appimage", system: "linux", order: 4 };
  if (file.endsWith(".deb")) return { asset, platform: "deb", kind: "deb", system: "linux", order: 5 };
  if (file.endsWith(".rpm")) return { asset, platform: "rpm", kind: "rpm", system: "linux", order: 6 };
  return null;
}

function installersOf(release: GitHubRelease): Installer[] {
  return release.assets
    .map(describeAsset)
    .filter((item): item is Installer => item !== null)
    .sort((a, b) => a.order - b.order);
}

// A command that downloads this exact file from GitHub and installs it.
function installCommand({ asset, kind }: Installer): string {
  const url = asset.browser_download_url;
  const file = asset.name;
  switch (kind) {
    case "exe":
      return [
        `$ProgressPreference = "SilentlyContinue"`,
        `$file = "$env:TEMP\\${file}"`,
        `Invoke-WebRequest -Uri "${url}" -OutFile $file`,
        `Start-Process $file`,
      ].join("\n");
    case "msi":
      return [
        `$ProgressPreference = "SilentlyContinue"`,
        `$file = "$env:TEMP\\${file}"`,
        `Invoke-WebRequest -Uri "${url}" -OutFile $file`,
        `msiexec /i "$file"`,
      ].join("\n");
    case "dmg":
      return [
        `curl -L -o ~/Downloads/${file} "${url}"`,
        `hdiutil attach -nobrowse -mountpoint /Volumes/FucuFlow ~/Downloads/${file}`,
        `cp -R /Volumes/FucuFlow/FucuFlow.app /Applications/`,
        `hdiutil detach /Volumes/FucuFlow`,
        `xattr -cr /Applications/FucuFlow.app`,
      ].join("\n");
    case "appimage":
      return [
        `curl -L --create-dirs -o ~/Applications/FucuFlow.AppImage "${url}"`,
        `chmod +x ~/Applications/FucuFlow.AppImage`,
        `~/Applications/FucuFlow.AppImage`,
      ].join("\n");
    case "deb":
      return [`curl -L -o /tmp/${file} "${url}"`, `sudo apt install /tmp/${file}`].join("\n");
    case "rpm":
      return [`curl -L -o /tmp/${file} "${url}"`, `sudo dnf install /tmp/${file}`].join("\n");
  }
}

function formatSize(bytes: number) {
  const mb = bytes / (1024 * 1024);
  return `${mb >= 20 ? Math.round(mb) : mb.toFixed(1)} MB`;
}

// Release notes arrive as Markdown; keep the bullet lines as plain text.
function releaseNotes(markdown: string) {
  return markdown
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^[-*]\s+/.test(line))
    .map((line) => line.replace(/^[-*]\s+/, "").replace(/[*_`]/g, ""))
    // Some releases list their installer files as bullets; those are not release notes.
    .filter((line) => !/\.(exe|msi|dmg|deb|rpm|appimage)\b/i.test(line))
    .slice(0, 12);
}

function detectSystem(): System {
  if (typeof navigator === "undefined") return "win";
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("mac")) return "mac";
  if (ua.includes("linux") && !ua.includes("android")) return "linux";
  return "win";
}

const cell = "border-t border-white/[0.12] py-[18px] pr-6 align-baseline";
const head = "pb-3 pr-6 text-left font-display text-[15px] font-normal text-studio-slate";

function InstallerTable({ installers, copy }: { installers: Installer[]; copy: DownloadCopy }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[680px] border-collapse">
        <thead>
          <tr>
            <th scope="col" className={head}>{copy.computer}</th>
            <th scope="col" className={head}>{copy.installer}</th>
            <th scope="col" className={head}>{copy.size}</th>
            <th scope="col" className={`${head} pr-0`}>
              <span className="sr-only">{copy.get}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {installers.map(({ asset, platform, kind }) => (
            <tr key={asset.name}>
              <th scope="row" className={`${cell} whitespace-nowrap text-left font-display text-[19px] font-medium`}>
                {copy.platforms[platform]}
              </th>
              <td className={`${cell} text-studio-body`}>{copy.kinds[kind]}</td>
              <td className={`${cell} whitespace-nowrap tabular-nums text-studio-body`}>{formatSize(asset.size)}</td>
              <td className={`${cell} whitespace-nowrap pr-0 text-right font-display text-[17px]`}>
                <a href={asset.browser_download_url} aria-label={`${copy.get} ${asset.name}`} className={textLink}>
                  {copy.get}
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CommandBlock({ installer, copy }: { installer: Installer; copy: DownloadCopy }) {
  const command = installCommand(installer);
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const label = `${copy.platforms[installer.platform]}, ${copy.kinds[installer.kind]}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setState("copied");
      setTimeout(() => setState("idle"), 2500);
    } catch {
      setState("failed");
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-display text-xl font-medium">{label}</h3>
        <span className="font-display text-[15px] text-studio-slate">{copy.runIn[installer.system]}</span>
      </div>
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-[#0F161D]/90 to-[#05080C]/90 text-studio-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_20px_44px_-20px_rgba(0,0,0,0.7)] backdrop-blur-xl">
        <pre className="overflow-x-auto px-5 pb-5 pt-5 pr-28 font-mono text-[14px] leading-[1.7]">
          <code>{command}</code>
        </pre>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={`${copy.copy}: ${label}`}
          className="absolute right-2.5 top-2.5 inline-flex min-h-[40px] items-center gap-2 rounded-full border border-white/15 bg-white/[0.08] px-3.5 font-display text-[15px] text-studio-ink backdrop-blur-md transition-colors hover:bg-white/[0.08]"
        >
          {state === "copied" ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
          <span>{state === "copied" ? copy.copied : copy.copy}</span>
        </button>
      </div>
      <p role="status" className="text-base text-[#FF8A75]">
        {state === "failed" ? copy.copyFailed : ""}
      </p>
    </div>
  );
}

export function DownloadView() {
  const { isKhmer, localePath } = useLanguage();
  const site = useSiteCopy();
  const copy = site.download;
  const [releases, setReleases] = useState<GitHubRelease[]>(FALLBACK_RELEASES);
  const [system, setSystem] = useState<System>("win");
  const [pickedTag, setPickedTag] = useState<string | null>(null);

  useEffect(() => {
    setSystem(detectSystem());
    let cancelled = false;

    async function load() {
      try {
        const cached = localStorage.getItem(CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed.timestamp && Date.now() - parsed.timestamp < CACHE_TTL_MS && Array.isArray(parsed.data) && parsed.data.length > 0) {
            if (!cancelled) setReleases(parsed.data);
            return;
          }
        }
      } catch {
        // Unreadable cache: fetch fresh.
      }

      try {
        const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=100`, {
          headers: { Accept: "application/vnd.github.v3+json" },
        });
        if (!res.ok) return;
        const data: GitHubRelease[] = await res.json();
        if (!Array.isArray(data) || data.length === 0 || cancelled) return;
        setReleases(data);
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify({ timestamp: Date.now(), data }));
        } catch {
          // Storage full or blocked: the page still works from memory.
        }
      } catch {
        // Offline or rate limited: keep the bundled release list.
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  // Newest first, whatever order the API or the bundled list uses.
  const sorted = useMemo(
    () => [...releases].sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at)),
    [releases]
  );
  const withInstallers = sorted.filter((release) => installersOf(release).length > 0);
  const latest = withInstallers.find((release) => !release.prerelease) ?? withInstallers[0] ?? sorted[0];
  const picked = withInstallers.find((release) => release.tag_name === pickedTag) ?? latest;

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleDateString(isKhmer ? "km-KH" : "en-GB", { day: "numeric", month: "long", year: "numeric" });
  const versionOf = (release: GitHubRelease) => release.tag_name.replace(/^v/, "");
  const fill = (text: string, values: Record<string, string | number>) =>
    Object.entries(values).reduce((out, [key, value]) => out.replace(`{${key}}`, String(value)), text);

  const pickedInstallers = installersOf(picked).filter((item) => item.system === system);
  const systems: System[] = ["win", "mac", "linux"];

  return (
    <SiteShell>
      <section className={`${container} flex flex-col gap-5 pt-14`}>
        <h1 className={pageTitle}>{copy.title}</h1>
        <p className={`${lead} max-w-[34em]`}>
          {fill(copy.lead, { version: versionOf(latest), date: formatDate(latest.published_at) })}
        </p>
      </section>

      <section className={`${container} pt-14`}>
        <div className="site-glass overflow-x-auto px-6 pb-2 pt-5 sm:px-8">
          <InstallerTable installers={installersOf(latest)} copy={copy} />
        </div>
        <p className="mt-5 text-base text-studio-slate">{copy.macHint}</p>
      </section>

      <section id="install" className={`${container} pt-[104px]`}>
        <div className="flex flex-col gap-5">
          <h2 className={h2}>{copy.installTitle}</h2>
          <p className={`${body} max-w-[34em]`}>{copy.installLead}</p>
        </div>

        <div className="site-glass mt-8 flex flex-wrap items-end justify-between gap-x-10 gap-y-5 px-6 py-5 sm:px-8">
          <div role="group" aria-label={copy.system} className="flex flex-wrap gap-x-1 font-display text-lg">
            {systems.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setSystem(item)}
                aria-pressed={system === item}
                className={`-mb-px min-h-[44px] border-b-2 px-3 transition-colors ${
                  system === item
                    ? "border-studio-key font-medium text-studio-ink"
                    : "border-transparent text-studio-slate hover:text-studio-ink"
                }`}
              >
                {copy.systems[item]}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="install-version" className="font-display text-[15px] text-studio-slate">
              {copy.version}
            </label>
            <select
              id="install-version"
              value={picked.tag_name}
              onChange={(e) => setPickedTag(e.target.value)}
              className="min-h-[44px] min-w-[200px] rounded-full border border-white/[0.12] bg-white/[0.09] px-4 font-display text-[17px] text-studio-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] backdrop-blur-md"
            >
              {withInstallers.map((release) => (
                <option key={release.tag_name} value={release.tag_name}>
                  {release.tag_name}
                  {release.tag_name === latest.tag_name ? ` (${copy.latest})` : ""}
                  {release.prerelease ? ` (${copy.prerelease})` : ""}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-8 flex flex-col gap-8">
          {pickedInstallers.length > 0 ? (
            pickedInstallers.map((installer) => (
              <CommandBlock key={`${picked.tag_name}-${installer.asset.name}`} installer={installer} copy={copy} />
            ))
          ) : (
            <p className={body}>{copy.noFiles}</p>
          )}
          <p className="max-w-[40em] text-base text-studio-slate">{copy.notes[system]}</p>
        </div>
      </section>

      <section id="versions" className={`${container} pt-[104px]`}>
        <div className="flex flex-col gap-5">
          <h2 className={h2}>{copy.allTitle}</h2>
          <p className={`${body} max-w-[34em]`}>{fill(copy.allLead, { count: sorted.length })}</p>
        </div>
        <div className="mt-8 flex flex-col gap-3">
          {sorted.map((release) => {
            const installers = installersOf(release);
            const notes = releaseNotes(release.body ?? "");
            return (
              <details key={`${release.id}-${release.tag_name}`} className="site-glass !rounded-2xl px-6 open:bg-white/[0.09]">
                <summary className="flex min-h-[64px] cursor-pointer flex-wrap items-baseline gap-x-6 gap-y-1 py-5 font-display">
                  <span className="text-2xl font-medium">{release.tag_name}</span>
                  <span className="text-lg text-studio-body">{formatDate(release.published_at)}</span>
                  {release.tag_name === latest.tag_name && (
                    <span className="text-[15px] text-studio-keydeep">{copy.latest}</span>
                  )}
                  {release.prerelease && <span className="text-[15px] text-studio-slate">{copy.prerelease}</span>}
                  <span className="ml-auto text-[15px] tabular-nums text-studio-slate">
                    {fill(copy.files, { count: installers.length })}
                  </span>
                </summary>
                <div className="flex flex-col gap-6 pb-10 pt-1">
                  {notes.length > 0 && (
                    <ul className="max-w-[46em] border-b border-studio-rail">
                      {notes.map((note) => (
                        <li key={note} className="border-t border-white/[0.12] py-3">
                          {note}
                        </li>
                      ))}
                    </ul>
                  )}
                  {installers.length > 0 ? (
                    <InstallerTable installers={installers} copy={copy} />
                  ) : (
                    <p className={body}>{copy.noFiles}</p>
                  )}
                  <p className="font-display text-[17px]">
                    <a href={release.html_url} target="_blank" rel="noreferrer" className={textLink}>
                      {copy.releasePage}
                    </a>
                  </p>
                </div>
              </details>
            );
          })}
        </div>
        <p className="mt-6 font-display text-[17px]">
          <a href={`${GITHUB_URL}/releases`} target="_blank" rel="noreferrer" className={textLink}>
            {copy.older}
          </a>
        </p>
      </section>

      <section className={`${container} flex flex-col items-start gap-5 pb-28 pt-[104px]`}>
        <h2 className={h2}>{copy.studioTitle}</h2>
        <p className={`${body} max-w-[28em]`}>{copy.studioBody}</p>
        <Link href={localePath("/editor")} className={btnPrimary}>
          {site.nav.openStudio}
        </Link>
      </section>
    </SiteShell>
  );
}
