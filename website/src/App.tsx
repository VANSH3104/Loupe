import { useEffect, useRef, useState, type ComponentType } from "react";

const LATEST_RELEASE_PAGE = "https://github.com/VANSH3104/Loupe/releases/latest";
const LATEST_RELEASE_API = "https://api.github.com/repos/VANSH3104/Loupe/releases/latest";

type PlatformKey = "macos-arm64" | "macos-x64" | "windows" | "linux";
type CliId = "claude" | "codex" | "opencode" | "antigravity";

const PLATFORM_LABELS: Record<PlatformKey, string> = {
  "macos-arm64": "Download for macOS",
  "macos-x64": "Download for macOS (Intel)",
  windows: "Download for Windows",
  linux: "Download for Linux",
};

const CLI_TOOLS: Array<{
  id: CliId;
  name: string;
  iconSrc: string;
  invert?: boolean;
  samplePrompt: string;
}> = [
  {
    id: "claude",
    name: "Claude Code",
    iconSrc: "/assets/cli/claude.svg",
    invert: true,
    samplePrompt: "“Add a smooth slide-in and halftone effect on the intro clip.”",
  },
  {
    id: "codex",
    name: "Codex",
    iconSrc: "/assets/cli/codex.svg",
    invert: true,
    samplePrompt: "“Split at 3.1s, add B-roll on v2, and tighten pacing.”",
  },
  {
    id: "opencode",
    name: "OpenCode",
    iconSrc: "/assets/cli/opencode.svg",
    samplePrompt: "“Generate captions and balance the voiceover loudness.”",
  },
  {
    id: "antigravity",
    name: "Antigravity",
    iconSrc: "/assets/cli/antigravity.svg",
    invert: true,
    samplePrompt: "“Build a 15s product launch cut with animated Scene callouts.”",
  },
];

type ScatterCard = {
  id: string;
  title: string;
  image: string;
  effect: "motion" | "blur" | "stylize" | "broll";
  aspect: "landscape" | "portrait";
  sx: number;
  sy: number;
  srot: number;
  depthScale: number;
};

const ORBIT_CARDS: ScatterCard[] = [
  {
    id: "captions",
    title: "Word-by-Word Captions",
    image: "/assets/showcase/edit-timeline.jpg",
    effect: "broll",
    aspect: "landscape",
    sx: -450,
    sy: -165,
    srot: -6,
    depthScale: 0.34,
  },
  {
    id: "depth",
    title: "Behind-Subject Text",
    image: "/assets/showcase/studio-lens.jpg",
    effect: "blur",
    aspect: "portrait",
    sx: 455,
    sy: -160,
    srot: 8,
    depthScale: 0.34,
  },
  {
    id: "motion",
    title: "Smooth Camera Push",
    image: "/assets/showcase/studio-rig.jpg",
    effect: "motion",
    aspect: "landscape",
    sx: -480,
    sy: 15,
    srot: 4,
    depthScale: 0.32,
  },
  {
    id: "effects",
    title: "Real-Time Shaders",
    image: "/assets/showcase/amber-atmosphere.jpg",
    effect: "stylize",
    aspect: "portrait",
    sx: 475,
    sy: 25,
    srot: -7,
    depthScale: 0.34,
  },
  {
    id: "broll",
    title: "Layered B-Roll",
    image: "/assets/showcase/broll-urban.jpg",
    effect: "broll",
    aspect: "portrait",
    sx: -435,
    sy: 185,
    srot: -5,
    depthScale: 0.33,
  },
  {
    id: "color",
    title: "Film Color & LUTs",
    image: "/assets/showcase/stylize-tokyo.jpg",
    effect: "stylize",
    aspect: "landscape",
    sx: 430,
    sy: 185,
    srot: 6,
    depthScale: 0.32,
  },
  {
    id: "keyframes",
    title: "Keyframe Curves",
    image: "/assets/showcase/motion-mountain.jpg",
    effect: "motion",
    aspect: "landscape",
    sx: -365,
    sy: -215,
    srot: 3,
    depthScale: 0.3,
  },
  {
    id: "cutouts",
    title: "Instant Subject Matte",
    image: "/assets/showcase/blur-portrait.jpg",
    effect: "blur",
    aspect: "portrait",
    sx: 365,
    sy: -210,
    srot: -4,
    depthScale: 0.31,
  },
];

// Ambient edge-filling frames (never enter the center scroll transition)
const AMBIENT_FILLERS = [
  { id: "f1", image: "/assets/showcase/filler-1.jpg", x: "-640px", y: "-140px", rot: "-9deg", aspect: "portrait" },
  { id: "f2", image: "/assets/showcase/filler-2.jpg", x: "640px", y: "-120px", rot: "7deg", aspect: "landscape" },
  { id: "f3", image: "/assets/showcase/filler-3.jpg", x: "-630px", y: "170px", rot: "6deg", aspect: "landscape" },
  { id: "f4", image: "/assets/showcase/filler-4.jpg", x: "620px", y: "165px", rot: "-8deg", aspect: "portrait" },
  { id: "f5", image: "/assets/showcase/filler-5.jpg", x: "-190px", y: "245px", rot: "-4deg", aspect: "landscape" },
  { id: "f6", image: "/assets/showcase/filler-6.jpg", x: "200px", y: "240px", rot: "5deg", aspect: "portrait" },
] as const;

const FAQ_ITEMS = [
  {
    q: "Which devices does Loupe work on?",
    a: "Loupe Studio runs natively on macOS (Apple Silicon and Intel), Windows, and Linux as a local desktop app.",
  },
  {
    q: "What formats, codecs, and frame rates can I export?",
    a: "Export locally in MP4 (H.264 / H.265), ProRes, or WebM at 24, 30, or 60 fps up to 4K with custom bitrate and zero watermarks.",
  },
  {
    q: "Is it really free with no export limits?",
    a: "Yes. Loupe Studio is free and open source under MIT, with unlimited local renders and no subscription paywalls.",
  },
  {
    q: "Can I use my own AI agent?",
    a: "Yes. Connect Claude Code, Codex, OpenCode, or Antigravity in one click to cut, caption, and style your timeline.",
  },
  {
    q: "Does my footage stay private?",
    a: "Your video, audio, and .loupe project files stay on your machine. Playback, effects, and WebGL2 compositing run locally.",
  },
] as const;

function CliBrandLogo({ id }: { id: CliId }) {
  switch (id) {
    case "claude":
      return (
        <svg viewBox="0 0 32 32" className="cli-svg" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
          <path d="M16 4v24M5.6 10l20.8 12M26.4 10L5.6 22" />
        </svg>
      );
    case "codex":
      return (
        <svg viewBox="0 0 32 32" className="cli-svg" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M16 4.5a5.5 5.5 0 0 1 4.9 3 5.5 5.5 0 0 1 6.7 6 5.5 5.5 0 0 1-1.9 7.5 5.5 5.5 0 0 1-4.8 6 5.5 5.5 0 0 1-7.5 0 5.5 5.5 0 0 1-4.8-6 5.5 5.5 0 0 1-1.9-7.5 5.5 5.5 0 0 1 6.7-6A5.5 5.5 0 0 1 16 4.5Z" />
          <circle cx="16" cy="16" r="3.4" />
        </svg>
      );
    case "opencode":
      return (
        <svg viewBox="0 0 32 32" className="cli-svg" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 9l-5.5 7L10 23M22 9l5.5 7L22 23M18.5 7l-5 18" />
        </svg>
      );
    case "antigravity":
      return (
        <svg viewBox="0 0 32 32" className="cli-svg" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M16 5L6.5 26h4.2l5.3-12 5.3 12h4.2L16 5Z" />
          <path d="M11 20.5c3.2-1.8 6.8-1.8 10 0" />
        </svg>
      );
  }
}

function detectClientPlatform(): PlatformKey {
  if (typeof navigator === "undefined") return "macos-arm64";
  const ua = (navigator.userAgent || "").toLowerCase();
  const plat = (
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    navigator.platform ||
    ""
  ).toLowerCase();
  if (ua.includes("win") || plat.includes("win")) return "windows";
  if (ua.includes("linux") || plat.includes("linux")) return "linux";

  // Check WebGL renderer on macOS to distinguish Apple Silicon from Intel
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
    if (gl && "getExtension" in gl) {
      const dbg = (gl as WebGLRenderingContext).getExtension("WEBGL_debug_renderer_info");
      if (dbg) {
        const renderer = String(
          (gl as WebGLRenderingContext).getParameter(dbg.UNMASKED_RENDERER_WEBGL) || ""
        ).toLowerCase();
        if (renderer.includes("apple")) return "macos-arm64";
        if (renderer.includes("intel") || renderer.includes("amd")) return "macos-x64";
      }
    }
  } catch {
    // Fallback below
  }
  return "macos-arm64";
}

function PlatformIcon({ platform }: { platform: "windows" | "macos" | "linux" }) {
  if (platform === "windows") {
    return (
      <svg viewBox="0 0 16 16" className="platform-icon" fill="currentColor" aria-hidden="true">
        <path d="M1.5 2.5L7.3 1.7v5.6H1.5V2.5zm6.6-.9L14.5.7v6.6H8.1V1.6zM1.5 8.7h5.8v5.6l-5.8-.8V8.7zm6.6 0h6.4v6.6l-6.4-.9V8.7z" />
      </svg>
    );
  }
  if (platform === "macos") {
    return (
      <svg viewBox="0 0 16 16" className="platform-icon" fill="currentColor" aria-hidden="true">
        <path d="M11.6 8.4c0-1.9 1.6-2.9 1.7-3-.9-1.3-2.4-1.5-2.9-1.5-1.2-.1-2.4.7-3 .7-.6 0-1.6-.7-2.6-.7-1.4 0-2.6.8-3.3 2-1.4 2.4-.4 6 1 8 .7 1 1.5 2 2.5 2 1 0 1.4-.7 2.6-.7 1.2 0 1.5.7 2.6.7 1.1 0 1.8-.9 2.4-1.9.8-1.1 1.1-2.2 1.1-2.3-.1 0-2.1-.8-2.1-3.3zM9.6 2.6c.6-.7 1-1.6.9-2.6-.8 0-1.9.6-2.5 1.3-.5.6-1 1.6-.9 2.5.9.1 1.9-.5 2.5-1.2z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" className="platform-icon" fill="currentColor" aria-hidden="true">
      <path d="M8 1.2c-1.7 0-2.8 1.4-2.8 3.2 0 .8.2 1.5.4 2.1-.8 1-1.6 2.2-1.6 3.7 0 1.4.6 2.5 1.6 3.1-.4.3-.7.7-.7 1.1 0 .5.6.8 1.5.8.7 0 1.2-.2 1.6-.5.4.3.9.5 1.6.5.9 0 1.5-.3 1.5-.8 0-.4-.3-.8-.7-1.1 1-.6 1.6-1.7 1.6-3.1 0-1.5-.8-2.7-1.6-3.7.2-.6.4-1.3.4-2.1C10.8 2.6 9.7 1.2 8 1.2zm-1 3c.3 0 .5.3.5.6s-.2.6-.5.6-.5-.3-.5-.6.2-.6.5-.6zm2 0c.3 0 .5.3.5.6s-.2.6-.5.6-.5-.3-.5-.6.2-.6.5-.6zm-1 1.6c.6 0 1.1.3 1.1.6s-.5.7-1.1.7-1.1-.4-1.1-.7.5-.6 1.1-.6z" />
    </svg>
  );
}

function matchPlatformAssets(assets: unknown): Partial<Record<PlatformKey, string>> {
  const out: Partial<Record<PlatformKey, string>> = {};
  if (!Array.isArray(assets)) return out;
  for (const raw of assets) {
    const asset = raw as { name?: string; browser_download_url?: string };
    const name = String(asset.name || "").toLowerCase();
    const url = asset.browser_download_url;
    if (!url) continue;

    if (name.endsWith(".dmg")) {
      if (name.includes("aarch64") || name.includes("arm64")) {
        out["macos-arm64"] = url;
      } else if (name.includes("x64") || name.includes("x86_64")) {
        out["macos-x64"] = url;
      } else {
        out["macos-arm64"] ??= url;
        out["macos-x64"] ??= url;
      }
    } else if (name.endsWith("-setup.exe") || name.endsWith(".exe") || name.endsWith(".msi")) {
      if (!out.windows || name.endsWith(".exe")) {
        out.windows = url;
      }
    } else if (name.endsWith(".appimage") || name.endsWith(".deb")) {
      if (!out.linux || name.endsWith(".appimage")) {
        out.linux = url;
      }
    }
  }
  return out;
}

function DevAgentation() {
  const [AgentationComponent, setAgentationComponent] =
    useState<ComponentType<{ endpoint?: string }> | null>(null);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    let active = true;
    import("agentation")
      .then((mod) => {
        if (active && mod.Agentation) {
          setAgentationComponent(() => mod.Agentation);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!import.meta.env.DEV || !AgentationComponent) return null;
  return <AgentationComponent endpoint="http://localhost:4747" />;
}

export default function App() {
  const [selectedPlatform, setSelectedPlatform] = useState<PlatformKey>(() => detectClientPlatform());
  const [activeEffectIdx, setActiveEffectIdx] = useState(-1);
  const workflowTrackRef = useRef<HTMLDivElement | null>(null);
  const workflowStageRef = useRef<HTMLDivElement | null>(null);
  const scatterHeadRef = useRef<HTMLDivElement | null>(null);
  const scatterCardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [cursorPos, setCursorPos] = useState({ x: 50, y: 42 });
  const [page, setPage] = useState<"home" | "download">(() =>
    typeof window !== "undefined" && window.location.hash === "#download-page" ? "download" : "home"
  );
  const [isScrolled, setIsScrolled] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(null);
  const [releaseVersion, setReleaseVersion] = useState("0.1.3");
  const [releaseFallbackUrl, setReleaseFallbackUrl] = useState(LATEST_RELEASE_PAGE);
  const [platformAssetUrls, setPlatformAssetUrls] = useState<Partial<Record<PlatformKey, string>>>({});

  useEffect(() => {
    const onScroll = () => setIsScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const uad = (
      navigator as Navigator & {
        userAgentData?: {
          platform?: string;
          getHighEntropyValues?: (hints: string[]) => Promise<{ architecture?: string; platform?: string }>;
        };
      }
    ).userAgentData;
    if (!uad?.getHighEntropyValues) return;
    uad
      .getHighEntropyValues(["architecture", "platform"])
      .then(({ architecture, platform }) => {
        const plat = (platform || "").toLowerCase();
        const arch = (architecture || "").toLowerCase();
        if (plat.includes("mac")) {
          if (arch.includes("x86")) setSelectedPlatform("macos-x64");
          else if (arch.includes("arm")) setSelectedPlatform("macos-arm64");
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(LATEST_RELEASE_API, {
      headers: { Accept: "application/vnd.github+json" },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { tag_name?: string; name?: string; html_url?: string; assets?: unknown } | null) => {
        if (cancelled || !data) return;
        const raw = data.tag_name || data.name;
        if (raw) {
          setReleaseVersion(String(raw).trim().replace(/^(?:loupe-|v)+/i, ""));
        }
        if (data.html_url) {
          setReleaseFallbackUrl(data.html_url);
        }
        setPlatformAssetUrls(matchPlatformAssets(data.assets));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const openDownloadPage = () => {
    setPage("download");
    window.history.replaceState(null, "", "#download-page");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openHomeSection = (hash: string) => {
    setPage("home");
    window.history.replaceState(null, "", hash);
  };

  useEffect(() => {
    if (page !== "home") return;
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let currentProgress = 0;
    let targetProgress = 0;
    let currentMx = 0;
    let currentMy = 0;
    let targetMx = 0;
    let targetMy = 0;
    let rafId = 0;
    let lastChapter = -1;

    const applyProgress = (p: number, mx: number, my: number) => {
      const stage = workflowStageRef.current;
      if (!stage) return;
      const count = ORBIT_CARDS.length;
      const activeSpan = Math.max(0, (p - 0.1) / 0.9);
      const pos = p <= 0.1 ? -1 : activeSpan * (count - 1);
      const chapter = p <= 0.1 ? -1 : Math.min(count - 1, Math.max(0, Math.round(pos)));

      if (scatterHeadRef.current) {
        const headOpacity = p <= 0.04 ? 1 : Math.max(0, 1 - (p - 0.04) / 0.1);
        scatterHeadRef.current.style.opacity = headOpacity.toFixed(3);
      }

      const spread = Math.min(1, Math.max(0.58, window.innerWidth / 1440));
      const spreadY = Math.min(1, Math.max(0.66, (window.innerHeight - 120) / 720));
      stage.style.setProperty("--wf-mx", mx.toFixed(4));
      stage.style.setProperty("--wf-my", my.toFixed(4));
      stage.style.setProperty("--wf-spread", spread.toFixed(4));
      stage.style.setProperty("--wf-spready", spreadY.toFixed(4));

      for (let i = 0; i < count; i++) {
        const el = scatterCardRefs.current[i];
        if (!el) continue;
        const card = ORBIT_CARDS[i];
        const signedDist = pos < 0 ? -10 : pos - i;
        const dist = Math.abs(signedDist);
        const normalizedDist = Math.max(0, (dist - 0.22) / 0.52);
        const focus = Math.max(0, Math.min(1, 1 - normalizedDist));
        const eased = focus * focus * (3 - 2 * focus);
        const scatter = 1 - eased;
        const scrub = pos < 0 ? 0 : Math.max(0, Math.min(1, (signedDist + 0.65) / 1.3));

        const tx = card.sx * spread * scatter + mx * (scatter * 12);
        const ty = card.sy * spreadY * scatter + my * (scatter * 8);
        const rot = card.srot * scatter;
        const sc = card.depthScale + eased * (1 - card.depthScale);
        const dim = 0.55 + eased * 0.45;
        const fx = Math.max(0, Math.min(1, (eased - 0.2) / 0.8));

        el.style.setProperty("--tx", `${tx.toFixed(1)}px`);
        el.style.setProperty("--ty", `${ty.toFixed(1)}px`);
        el.style.setProperty("--rot", `${rot.toFixed(2)}deg`);
        el.style.setProperty("--sc", sc.toFixed(4));
        el.style.setProperty("--dim", dim.toFixed(3));
        el.style.setProperty("--fx", fx.toFixed(4));
        el.style.setProperty("--scrub", scrub.toFixed(4));
        el.style.zIndex = String(Math.round(1 + eased * 30));
      }

      if (chapter !== lastChapter) {
        lastChapter = chapter;
        setActiveEffectIdx(chapter);
      }
    };

    const tick = () => {
      const diffP = targetProgress - currentProgress;
      const diffX = targetMx - currentMx;
      const diffY = targetMy - currentMy;
      if (
        Math.abs(diffP) < 0.0005 &&
        Math.abs(diffX) < 0.001 &&
        Math.abs(diffY) < 0.001
      ) {
        currentProgress = targetProgress;
        currentMx = targetMx;
        currentMy = targetMy;
        applyProgress(currentProgress, currentMx, currentMy);
        rafId = 0;
        return;
      }
      currentProgress += diffP * 0.055;
      currentMx += diffX * 0.08;
      currentMy += diffY * 0.08;
      applyProgress(currentProgress, currentMx, currentMy);
      rafId = window.requestAnimationFrame(tick);
    };

    const ensureLoop = () => {
      if (!rafId) rafId = window.requestAnimationFrame(tick);
    };

    const onScroll = () => {
      const track = workflowTrackRef.current;
      if (!track || window.innerWidth < 900) return;
      const rect = track.getBoundingClientRect();
      const scrollable = Math.max(1, rect.height - window.innerHeight);
      const raw = Math.min(1, Math.max(0, -rect.top / scrollable));
      targetProgress = raw;

      if (reducedMotion) {
        currentProgress = raw;
        applyProgress(raw, 0, 0);
      } else {
        ensureLoop();
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (reducedMotion) return;
      targetMx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      targetMy = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      ensureLoop();
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("pointermove", onPointerMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [page]);

  const jumpToWorkflowChapter = (idx: number) => {
    setActiveEffectIdx(idx);
    const track = workflowTrackRef.current;
    if (!track || window.innerWidth < 900) return;
    const rect = track.getBoundingClientRect();
    const trackTop = window.scrollY + rect.top;
    const scrollable = Math.max(1, rect.height - window.innerHeight);
    const targetP = 0.1 + (idx / Math.max(1, ORBIT_CARDS.length - 1)) * 0.9;
    window.scrollTo({
      top: trackTop + scrollable * targetP,
      behavior: "smooth",
    });
  };

  const primaryDownloadUrl = platformAssetUrls[selectedPlatform] || releaseFallbackUrl;

  return (
    <>
      <header className={`site-header ${isScrolled ? "is-scrolled" : ""}`}>
        <div className="header-bar">
          <div className="header-left">
            <a
              href="#top"
              onClick={() => openHomeSection("#top")}
              className="brand"
              aria-label="Loupe Studio"
            >
              <span className="brand-wordmark">
                L<img src="/assets/favicon.svg" alt="o" className="brand-o" />upe
              </span>
            </a>

            <nav className="nav-links" aria-label="Primary">
              <a href="#workflow" onClick={() => openHomeSection("#workflow")}>Workflow</a>
              <a href="#bundle" onClick={() => openHomeSection("#bundle")}>Agent bridge</a>
              <a
                href="https://github.com/VANSH3104/Loupe"
                target="_blank"
                rel="noopener noreferrer"
              >
                GitHub
              </a>
              <a
                href="https://github.com/VANSH3104/Loupe/releases"
                target="_blank"
                rel="noopener noreferrer"
              >
                Releases
              </a>
            </nav>
          </div>

          <button
            type="button"
            onClick={openDownloadPage}
            className="btn btn-primary header-cta"
          >
            <span>Download</span>
          </button>
        </div>
      </header>

      {page === "download" ? (
        <main className="download-page">
          <div className="container">
            <button
              type="button"
              onClick={() => openHomeSection("#top")}
              className="back-link"
            >
              <span aria-hidden="true">←</span>
              <span>Back to Loupe Studio</span>
            </button>

            <div className="download-page-head">
              <h1>Download Loupe Studio</h1>
              <p className="download-sub">
                Choose your platform to download the desktop app directly, free and without watermarks.
              </p>
            </div>

            <div className="download-grid">
              <a
                className={`download-card ${selectedPlatform === "macos-arm64" ? "is-detected" : ""}`}
                href={platformAssetUrls["macos-arm64"] || releaseFallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <div className="download-card-icon">
                  <PlatformIcon platform="macos" />
                </div>
                <div className="download-card-top">
                  <span className="download-os">macOS · Apple Silicon</span>
                  <span className="mono download-ext">.dmg</span>
                </div>
                <div className="download-arch mono">M1 / M2 / M3 / M4</div>
              </a>

              <a
                className={`download-card ${selectedPlatform === "macos-x64" ? "is-detected" : ""}`}
                href={platformAssetUrls["macos-x64"] || releaseFallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <div className="download-card-icon">
                  <PlatformIcon platform="macos" />
                </div>
                <div className="download-card-top">
                  <span className="download-os">macOS · Intel</span>
                  <span className="mono download-ext">.dmg</span>
                </div>
                <div className="download-arch mono">x86_64</div>
              </a>

              <a
                className={`download-card ${selectedPlatform === "windows" ? "is-detected" : ""}`}
                href={platformAssetUrls.windows || releaseFallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <div className="download-card-icon">
                  <PlatformIcon platform="windows" />
                </div>
                <div className="download-card-top">
                  <span className="download-os">Windows</span>
                  <span className="mono download-ext">.exe / .msi</span>
                </div>
                <div className="download-arch mono">x64 installer</div>
              </a>

              <a
                className={`download-card ${selectedPlatform === "linux" ? "is-detected" : ""}`}
                href={platformAssetUrls.linux || releaseFallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <div className="download-card-icon">
                  <PlatformIcon platform="linux" />
                </div>
                <div className="download-card-top">
                  <span className="download-os">Linux</span>
                  <span className="mono download-ext">.AppImage / .deb</span>
                </div>
                <div className="download-arch mono">x86_64</div>
              </a>
            </div>

            <div className="install-tip-card">
              <div className="install-tip-text">
                <span className="install-tip-title">macOS Gatekeeper tip</span>
                <span className="install-tip-desc">
                  If macOS blocks the unsigned preview build on first launch, run this in Terminal after moving Loupe Studio to Applications.
                </span>
              </div>
              <div className="install-tip-cmd">
                <code className="mono">
                  xattr -dr com.apple.quarantine &quot;/Applications/Loupe Studio.app&quot;
                </code>
                <button
                  type="button"
                  className="install-copy-btn mono"
                  onClick={() => {
                    navigator.clipboard
                      ?.writeText('xattr -dr com.apple.quarantine "/Applications/Loupe Studio.app"')
                      .then(() => {
                        setCopiedCmd(true);
                        window.setTimeout(() => setCopiedCmd(false), 1800);
                      })
                      .catch(() => {});
                  }}
                >
                  {copiedCmd ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          </div>
        </main>
      ) : (
      <main id="top">
        <section className="hero">
          <div
            className="hero-frame"
            style={
              {
                "--mx": `${cursorPos.x}%`,
                "--my": `${cursorPos.y}%`,
              } as React.CSSProperties
            }
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width > 0 && rect.height > 0) {
                const x = Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 10;
                const y = Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 10;
                setCursorPos({ x, y });
              }
            }}
          >
            <div className="hero-cursor-glow" aria-hidden="true" />
            <div className="hero-copy">
              <h1>
                One space.
                <br />
                Infinite ways to create.
              </h1>

              <p className="lead">
                Create videos on your computer, manually or with AI, free and without watermarks.
              </p>

              <div className="hero-actions">
                <a
                  href={primaryDownloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={openDownloadPage}
                  className="btn btn-primary"
                >
                  <span>{PLATFORM_LABELS[selectedPlatform]}</span>
                  <span aria-hidden="true">→</span>
                </a>
                <a
                  href="https://github.com/VANSH3104/Loupe#build-from-source"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary"
                >
                  <span>Build from source</span>
                </a>
              </div>

              <div className="platform-bar" aria-label="Supported platforms">
                <span className="platform-item">
                  <PlatformIcon platform="windows" />
                  <span>Windows</span>
                </span>
                <span className="platform-item">
                  <PlatformIcon platform="macos" />
                  <span>macOS</span>
                </span>
                <span className="platform-item">
                  <PlatformIcon platform="linux" />
                  <span>Linux</span>
                </span>
              </div>
            </div>
            <div className="hero-showcase-wrap">
              <div className="hero-showcase-card">
                <img
                  src="/assets/loupe-preview.png"
                  alt="Loupe Studio multi-track video editor"
                  className="hero-showcase-img"
                />
              </div>
            </div>
          </div>
        </section>

        <section id="bundle" className="section">
          <div className="bundle-container">
            <div className="cli-head">
              <h2>Connect any AI agent</h2>
              <p>One-click AI setup. Just edit your timeline.</p>
            </div>

            <div className="cli-grid" aria-label="Supported AI agents">
              {CLI_TOOLS.map((cli, idx) => (
                <div
                  key={cli.id}
                  className="cli-card"
                  style={{ animationDelay: `${idx * 90}ms` }}
                >
                  <div className="cli-logo-wrap">
                    <img
                      src={cli.iconSrc}
                      alt={cli.name}
                      className={`cli-official-icon ${cli.invert ? "is-inverted" : ""}`}
                    />
                  </div>
                  <div className="cli-name">{cli.name}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="workflow" className="section border-top workflow-section">
          <div className="workflow-scroll-track" ref={workflowTrackRef}>
            <div className="workflow-sticky">
              <div className="workflow-container">
                <div className="scatter-mobile-head">
                  <h2>Everything in one place</h2>
                  <span className="scatter-mobile-hint mono">Swipe →</span>
                </div>

                <div
                  className="scatter-stage"
                  ref={workflowStageRef}
                  style={{ "--wf-mx": 0, "--wf-my": 0 } as React.CSSProperties}
                >
                  <div className="scatter-ambient" aria-hidden="true" />

                  {AMBIENT_FILLERS.map((filler) => (
                    <div
                      key={filler.id}
                      className={`scatter-filler is-${filler.aspect}`}
                      style={
                        {
                          "--fx-x": filler.x,
                          "--fx-y": filler.y,
                          "--fx-r": filler.rot,
                        } as React.CSSProperties
                      }
                      aria-hidden="true"
                    >
                      <img src={filler.image} alt="" className="scatter-filler-img" />
                    </div>
                  ))}

                  <div className="scatter-center-head" ref={scatterHeadRef}>
                    <h2>Everything in one place</h2>
                  </div>

                  {ORBIT_CARDS.map((card, idx) => {
                    const isFocused = idx === activeEffectIdx;
                    return (
                      <button
                        key={card.id}
                        ref={(el) => {
                          scatterCardRefs.current[idx] = el;
                        }}
                        type="button"
                        onClick={() => jumpToWorkflowChapter(idx)}
                        className={`scatter-card is-${card.effect} is-${card.aspect} ${isFocused ? "is-focused" : ""}`}
                        style={
                          {
                            "--tx": `${card.sx}px`,
                            "--ty": `${card.sy}px`,
                            "--rot": `${card.srot}deg`,
                            "--sc": card.depthScale,
                            "--dim": 0.55,
                            "--fx": 0,
                          } as React.CSSProperties
                        }
                        aria-label={card.title}
                      >
                        <div className="scatter-card-frame">
                          <img src={card.image} alt={card.title} className="scatter-card-img" />

                          {card.effect === "motion" && (
                            <div className="fx-layer fx-layer-motion">
                              <div className="fx-camera-frame" />
                            </div>
                          )}

                          {card.effect === "blur" && (
                            <div className="fx-layer fx-layer-blur">
                              <div className="fx-depth-title">LOUPE</div>
                              <img
                                src={card.image}
                                alt=""
                                aria-hidden="true"
                                className="fx-depth-subject"
                              />
                            </div>
                          )}

                          {card.effect === "stylize" && (
                            <div className="fx-layer fx-layer-stylize">
                              <div className="fx-stylize-graded">
                                <img
                                  src={card.image}
                                  alt=""
                                  aria-hidden="true"
                                  className="fx-stylize-img"
                                />
                                <div className="fx-halftone" />
                                <div className="fx-fluted" />
                              </div>
                              <div className="fx-wipe-line" />
                            </div>
                          )}

                          {card.effect === "broll" && (
                            <div className="fx-layer fx-layer-broll">
                              <div className="fx-broll-pip">
                                <img
                                  src="/assets/showcase/studio-rig.jpg"
                                  alt="Stock B-roll cutout"
                                  className="fx-broll-pip-img"
                                />
                              </div>
                              <div className="fx-caption-pill">
                                <span>Edit faster with</span>
                                <span className="fx-caption-highlight">Loupe</span>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="scatter-card-label">
                          <span className="scatter-card-title">{card.title}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="faq" className="section border-top faq-section">
          <div className="faq-container">
            <div className="faq-grid">
              <div className="faq-head">
                <h2>
                  Frequently asked
                  <br />
                  questions
                </h2>
              </div>

              <div className="faq-list">
                {FAQ_ITEMS.map((item, idx) => {
                  const isOpen = openFaqIdx === idx;
                  return (
                    <div key={item.q} className={`faq-item ${isOpen ? "is-open" : ""}`}>
                      <button
                        type="button"
                        className="faq-trigger"
                        aria-expanded={isOpen}
                        onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                      >
                        <span className="faq-trigger-left">
                          <span className="faq-num mono">{String(idx + 1).padStart(2, "0")}</span>
                          <span className="faq-q">{item.q}</span>
                        </span>
                        <span className="faq-plus" aria-hidden="true">
                          +
                        </span>
                      </button>
                      <div className="faq-answer-wrap">
                        <div className="faq-answer-inner">
                          <p className="faq-a">{item.a}</p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <section id="cta" className="section border-top cta-section">
          <div className="cta-container">
            <h2>Ready to cut on your timeline</h2>
            <p>
              Free, open source, and built to run locally on your machine.
            </p>
            <div className="cta-actions">
              <a
                href={primaryDownloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={openDownloadPage}
                className="btn btn-primary"
              >
                <span>{PLATFORM_LABELS[selectedPlatform]}</span>
                <span aria-hidden="true">→</span>
              </a>
              <button
                type="button"
                onClick={openDownloadPage}
                className="btn btn-secondary"
              >
                <span>All platforms</span>
              </button>
            </div>
          </div>
        </section>
      </main>
      )}

      <footer className="site-footer">
        <div className="footer-frame">
          <div className="footer-top">
            <div className="footer-col">
              <div className="footer-col-title">Product</div>
              <a href="#workflow" onClick={() => openHomeSection("#workflow")}>Workflow</a>
              <a href="#bundle" onClick={() => openHomeSection("#bundle")}>Agent bridge</a>
              <button type="button" className="footer-link-btn" onClick={openDownloadPage}>
                Download
              </button>
            </div>

            <div className="footer-col">
              <div className="footer-col-title">Project</div>
              <a href="https://github.com/VANSH3104/Loupe" target="_blank" rel="noopener noreferrer">
                GitHub
              </a>
              <a href="https://github.com/VANSH3104/Loupe/releases" target="_blank" rel="noopener noreferrer">
                Releases
              </a>
              <a
                href="https://github.com/VANSH3104/Loupe/blob/main/CONTRIBUTING.md"
                target="_blank"
                rel="noopener noreferrer"
              >
                Contributing
              </a>
              <a href="https://github.com/VANSH3104/Loupe/issues/new" target="_blank" rel="noopener noreferrer">
                Issues
              </a>
            </div>

            <div className="footer-col">
              <div className="footer-col-title">Platforms</div>
              <a
                href={platformAssetUrls["macos-arm64"] || releaseFallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                macOS (Apple Silicon)
              </a>
              <a
                href={platformAssetUrls["macos-x64"] || releaseFallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                macOS (Intel)
              </a>
              <a
                href={platformAssetUrls.windows || releaseFallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Windows
              </a>
              <a
                href={platformAssetUrls.linux || releaseFallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Linux
              </a>
            </div>
          </div>

          <div className="footer-meta-bar">
            <span>
              Loupe Studio · Built by{" "}
              <a
                href="https://github.com/VANSH3104"
                target="_blank"
                rel="noopener noreferrer"
                className="footer-author-link"
              >
                VANSH3104
              </a>
            </span>
            <span className="mono">Open Source</span>
          </div>

          <div className="footer-giant-wordmark" aria-hidden="true">
            Loupe
          </div>
        </div>
      </footer>

      <DevAgentation />
    </>
  );
}
