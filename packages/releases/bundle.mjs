// CASE-NERV-1309: Built-in optional feature package — Releases (releases 1.0.0)
// Follows #1288 lazy loading & #1289 activate(registry, feature, host) lifecycle contract.
// Preserves legacy links (/releases, /releases/{id}) with detail ID, query, and workspace scope.
const PACKAGE_ID = "releases";
const PACKAGE_VERSION = "1.0.0";

const MESSAGES = {
  ko: {
    menuTitle: "릴리즈 및 배포",
    shortTitle: "릴리즈",
    subTitle: "릴리즈 파이프라인 · 검증 관문",
    heading: "릴리즈 패키지",
    summary: "활성 릴리즈, 스테이지 진행 상태 및 검증 관문을 확인합니다.",
    refresh: "새로고침",
    loading: "릴리즈 목록을 불러오는 중…",
    empty: "표시할 릴리즈가 없습니다.",
    error: "릴리즈 정보를 불러오지 못했습니다. 권한과 연결 상태를 확인해 주세요.",
    detailBanner: "선택된 릴리즈",
    queryBanner: "보존된 필터",
    version: "버전",
    stage: "스테이지",
    state: "상태",
    allReleases: "전체 릴리즈"
  },
  en: {
    menuTitle: "Releases & Deployments",
    shortTitle: "Releases",
    subTitle: "Release pipeline & verification gates",
    heading: "Releases package",
    summary: "Inspect active releases, stage progression, and verification gates.",
    refresh: "Refresh",
    loading: "Loading releases…",
    empty: "No releases found in this workspace.",
    error: "Unable to load releases. Check permissions and connectivity.",
    detailBanner: "Selected release",
    queryBanner: "Preserved query",
    version: "Version",
    stage: "Stage",
    state: "State",
    allReleases: "All releases"
  }
};

const STYLE_TEXT = `
.nerv-pkg-releases { display: grid; gap: 12px; padding: 14px; border: 1px solid var(--md-sys-color-outline-variant, #444); background: var(--md-sys-color-surface-container-low, #151515); }
.nerv-pkg-releases-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.nerv-pkg-releases-head h2 { margin: 0; font-size: 1.05rem; }
.nerv-pkg-releases-banner { display: flex; flex-wrap: wrap; gap: 8px; padding: 8px 10px; border-left: 3px solid var(--nerv-orange, #ff6d00); background: var(--md-sys-color-surface-container, #1d1d1d); font-size: 0.88rem; overflow-wrap: anywhere; }
.nerv-pkg-releases-list { display: grid; gap: 8px; }
.nerv-pkg-releases-card { padding: 10px 12px; border: 1px solid var(--md-sys-color-outline-variant, #333); overflow-wrap: anywhere; }
.nerv-pkg-releases-card.is-selected { border-color: var(--nerv-orange, #ff6d00); }
.nerv-pkg-releases-meta { display: flex; flex-wrap: wrap; gap: 10px; font-size: 0.85rem; opacity: 0.85; }
`;

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function ensureStyle() {
  if (typeof document === "undefined" || !document.head) return null;
  let styleEl = document.head.querySelector(`style[data-nerv-pkg-style="${PACKAGE_ID}"]`);
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.dataset.nervPkgStyle = PACKAGE_ID;
    styleEl.textContent = STYLE_TEXT;
    document.head.append(styleEl);
  }
  return styleEl;
}

function removeStyle() {
  if (typeof document === "undefined" || !document.head) return;
  document.head.querySelector(`style[data-nerv-pkg-style="${PACKAGE_ID}"]`)?.remove();
}

function extractReleaseDetail(rawPath, decodeFn = decodeURIComponent) {
  const p = String(rawPath || "").split(/[?#]/)[0];
  for (const prefix of ["/plugins/releases/", "/releases/"]) {
    if (p.startsWith(prefix)) {
      const rest = p.slice(prefix.length);
      if (rest && !rest.startsWith("stages/") && rest !== "stages") {
        return decodeFn(rest);
      }
    }
  }
  return "";
}

export function activate(registry, feature, host) {
  if (!feature || feature.id !== PACKAGE_ID || feature.version !== PACKAGE_VERSION ||
      !feature.package || !feature.package.api_path || !feature.package.route) {
    throw new Error("Incompatible releases package descriptor");
  }
  const extId = Array.isArray(feature.ui_extension_ids) ? feature.ui_extension_ids[0] : "";
  if (!extId) throw new Error("Missing ui_extension_ids for releases package");
  const routePath = feature.package.route;
  let active = true;
  let mountedRoot = null;
  const cleanups = [];

  ensureStyle();
  cleanups.push(removeStyle);

  async function render(view, ctx) {
    if (!active || !view || ctx.zone !== "secure" || ctx.workspaceID !== host.workspaceID) {
      if (view) view.replaceChildren();
      return;
    }
    const t = MESSAGES[ctx.lang] || MESSAGES.en;
    const detailId = ctx.detail || extractReleaseDetail(ctx.path);
    const queryStr = String(ctx.query || "").replace(/^\?/, "");
    const root = mountedRoot = el("section", undefined, "nerv-pkg-releases");
    root.dataset.pkgView = PACKAGE_ID;
    root.dataset.pkgWorkspace = ctx.workspaceID;
    if (detailId) root.dataset.pkgDetail = detailId;
    if (queryStr) root.dataset.pkgQuery = queryStr;
    view.replaceChildren(root);

    const icons = typeof globalThis !== "undefined" ? globalThis.__nervIcons : null;
    const head = el("div", undefined, "nerv-pkg-releases-head");
    const titleWrap = el("div");
    const h2 = el("h2");
    const domIcon = icons?.forDomain?.("releases", { size: "md" });
    if (domIcon) h2.append(domIcon, document.createTextNode(" "));
    h2.append(document.createTextNode(t.heading));
    titleWrap.append(h2, el("p", t.summary));
    const refreshBtn = el("button");
    refreshBtn.type = "button";
    const refIcon = icons?.svg?.("arrows-rotate", { size: "sm" });
    if (refIcon) refreshBtn.append(refIcon, document.createTextNode(" "));
    refreshBtn.append(document.createTextNode(t.refresh));
    head.append(titleWrap, refreshBtn);
    root.append(head);

    if (detailId || queryStr) {
      const banner = el("div", undefined, "nerv-pkg-releases-banner");
      if (detailId) banner.append(el("span", `${t.detailBanner}: ${detailId}`));
      if (queryStr) banner.append(el("span", `${t.queryBanner}: ${queryStr}`));
      root.append(banner);
    }

    const status = el("p");
    status.setAttribute("role", "status");
    const list = el("div", undefined, "nerv-pkg-releases-list");
    const depSlot = el("div", undefined, "rel-dep-slot");
    root.append(status, list, depSlot);

    if (detailId && typeof globalThis !== "undefined" && globalThis.__nervCaseDeps?.mountReleaseDependencies) {
      globalThis.__nervCaseDeps.mountReleaseDependencies(depSlot, detailId);
    }

    let loading = false;
    async function load() {
      if (loading || !active || mountedRoot !== root || !root.isConnected) return;
      loading = true;
      status.textContent = t.loading;
      try {
        const data = await host.request(feature.package.api_path);
        if (!active || mountedRoot !== root || (data?.workspace_id && data.workspace_id !== ctx.workspaceID)) return;
        const rows = Array.isArray(data?.releases) ? data.releases
          : (data?.releases && typeof data.releases === "object" ? Object.values(data.releases)
          : (Array.isArray(data?.items) ? data.items
          : (Array.isArray(data) ? data
          : (data && typeof data === "object" ? Object.values(data).filter(v => v && typeof v === "object" && (v.release_id || v.id || v.release)) : []))));
        status.textContent = "";
        list.replaceChildren();
        if (!rows.length) {
          list.append(el("p", t.empty));
          return;
        }
        let activeDepId = detailId;
        for (const item of rows) {
          const rel = item.release || item;
          const relId = String(rel.id || rel.release_id || "");
          if (!activeDepId && relId) activeDepId = relId;
          const card = el("article", undefined, "nerv-pkg-releases-card" + (activeDepId && relId === activeDepId ? " is-selected" : ""));
          card.dataset.releaseId = relId;
          card.append(el("strong", relId || String(rel.version || "")));
          const meta = el("div", undefined, "nerv-pkg-releases-meta");
          if (rel.version) meta.append(el("span", `${t.version}: ${rel.version}`));
          if (rel.stage || rel.current_stage) meta.append(el("span", `${t.stage}: ${rel.stage || rel.current_stage}`));
          if (rel.state || rel.status) meta.append(el("span", `${t.state}: ${rel.state || rel.status}`));
          if (typeof globalThis !== "undefined" && globalThis.__nervCaseDeps?.renderReleaseDepBadge) {
            globalThis.__nervCaseDeps.renderReleaseDepBadge(meta, rel);
          }
          card.append(meta);
          card.onclick = () => {
            if (!relId || typeof globalThis === "undefined" || !globalThis.__nervCaseDeps?.mountReleaseDependencies) return;
            for (const c of list.querySelectorAll(".nerv-pkg-releases-card")) c.classList.toggle("is-selected", c.dataset.releaseId === relId);
            globalThis.__nervCaseDeps.mountReleaseDependencies(depSlot, relId);
          };
          list.append(card);
        }
        if (!detailId && activeDepId && typeof globalThis !== "undefined" && globalThis.__nervCaseDeps?.mountReleaseDependencies) {
          globalThis.__nervCaseDeps.mountReleaseDependencies(depSlot, activeDepId);
        }
      } catch (_) {
        if (!active || mountedRoot !== root) return;
        status.textContent = t.error;
      } finally {
        loading = false;
      }
    }

    refreshBtn.onclick = () => load();
    await load();
  }

  const initMsg = MESSAGES[host.lang] || MESSAGES.en;
  registry.registerPlugin({
    id: extId,
    order: 40,
    extension_points: ["route", "menu"],
    route: {
      path: routePath,
      prefixes: [routePath],
      legacyPrefixes: ["/releases"],
      detailExtractor: extractReleaseDetail,
      render
    },
    menu: {
      id: extId,
      path: routePath,
      title: initMsg.menuTitle,
      shortTitle: initMsg.shortTitle,
      subTitle: initMsg.subTitle,
      railGroup: "workflow",
      injectIfMissing: true,
      order: 40
    }
  });

  return () => {
    active = false;
    if (mountedRoot && mountedRoot.isConnected) mountedRoot.remove();
    mountedRoot = null;
    for (const fn of cleanups.splice(0)) {
      try { fn(); } catch (_) { /* ignore */ }
    }
    registry.unregisterPlugin(extId);
  };
}
