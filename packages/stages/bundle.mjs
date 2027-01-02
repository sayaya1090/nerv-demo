// CASE-NERV-1309: Built-in optional feature package — Stages (stages 1.0.0)
// Follows #1288 lazy loading & #1289 activate(registry, feature, host) lifecycle contract.
// Preserves legacy links (/releases/stages/**, /projects/**) with detail ID, query, and workspace scope.
const PACKAGE_ID = "stages";
const PACKAGE_VERSION = "1.0.0";

const MESSAGES = {
  ko: {
    menuTitle: "배포 스테이지",
    shortTitle: "스테이지",
    subTitle: "프로젝트 · 스테이지 · 환경 구성",
    heading: "스테이지 패키지",
    summary: "워크스페이스의 배포 스테이지, 프로젝트 매핑 및 승격 정책을 확인합니다.",
    refresh: "새로고침",
    loading: "스테이지 구성을 불러오는 중…",
    empty: "구성된 스테이지가 없습니다.",
    error: "스테이지 정보를 불러오지 못했습니다. 권한과 연결 상태를 확인해 주세요.",
    detailBanner: "선택된 대상",
    queryBanner: "보존된 필터",
    kind: "유형",
    target: "대상",
    policy: "정책"
  },
  en: {
    menuTitle: "Deployment Stages",
    shortTitle: "Stages",
    subTitle: "Projects · stages · environment policies",
    heading: "Stages package",
    summary: "Inspect deployment stages, project bindings, and promotion policies for this workspace.",
    refresh: "Refresh",
    loading: "Loading stages…",
    empty: "No deployment stages configured in this workspace.",
    error: "Unable to load stages. Check permissions and connectivity.",
    detailBanner: "Selected target",
    queryBanner: "Preserved query",
    kind: "Kind",
    target: "Target",
    policy: "Policy"
  }
};

const STYLE_TEXT = `
.nerv-pkg-stages { display: grid; gap: 12px; padding: 14px; border: 1px solid var(--md-sys-color-outline-variant, #444); background: var(--md-sys-color-surface-container-low, #151515); }
.nerv-pkg-stages-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.nerv-pkg-stages-head h2 { margin: 0; font-size: 1.05rem; }
.nerv-pkg-stages-banner { display: flex; flex-wrap: wrap; gap: 8px; padding: 8px 10px; border-left: 3px solid var(--nerv-orange, #ff6d00); background: var(--md-sys-color-surface-container, #1d1d1d); font-size: 0.88rem; overflow-wrap: anywhere; }
.nerv-pkg-stages-list { display: grid; gap: 8px; }
.nerv-pkg-stages-card { padding: 10px 12px; border: 1px solid var(--md-sys-color-outline-variant, #333); overflow-wrap: anywhere; }
.nerv-pkg-stages-card.is-selected { border-color: var(--nerv-orange, #ff6d00); }
.nerv-pkg-stages-meta { display: flex; flex-wrap: wrap; gap: 10px; font-size: 0.85rem; opacity: 0.85; }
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

function extractStageDetail(rawPath, decodeFn = decodeURIComponent) {
  const p = String(rawPath || "").split(/[?#]/)[0];
  for (const prefix of ["/plugins/stages/", "/releases/stages/", "/projects/"]) {
    if (p.startsWith(prefix)) {
      const rest = p.slice(prefix.length);
      if (rest) return decodeFn(rest);
    }
  }
  return "";
}

export function activate(registry, feature, host) {
  if (!feature || feature.id !== PACKAGE_ID || feature.version !== PACKAGE_VERSION ||
      !feature.package || !feature.package.api_path || !feature.package.route) {
    throw new Error("Incompatible stages package descriptor");
  }
  const extId = Array.isArray(feature.ui_extension_ids) ? feature.ui_extension_ids[0] : "";
  if (!extId) throw new Error("Missing ui_extension_ids for stages package");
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
    const detailId = ctx.detail || extractStageDetail(ctx.path);
    const queryStr = String(ctx.query || "").replace(/^\?/, "");
    const root = mountedRoot = el("section", undefined, "nerv-pkg-stages");
    root.dataset.pkgView = PACKAGE_ID;
    root.dataset.pkgWorkspace = ctx.workspaceID;
    if (detailId) root.dataset.pkgDetail = detailId;
    if (queryStr) root.dataset.pkgQuery = queryStr;
    view.replaceChildren(root);

    const icons = typeof globalThis !== "undefined" ? globalThis.__nervIcons : null;
    const head = el("div", undefined, "nerv-pkg-stages-head");
    const titleWrap = el("div");
    const h2 = el("h2");
    const domIcon = icons?.forDomain?.("stages", { size: "md" });
    if (domIcon) h2.append(domIcon, document.createTextNode(" "));
    h2.append(document.createTextNode(t.heading));
    titleWrap.append(h2, el("p", t.summary));
    const refreshBtn = el("button", t.refresh);
    refreshBtn.type = "button";
    head.append(titleWrap, refreshBtn);
    root.append(head);

    if (detailId || queryStr) {
      const banner = el("div", undefined, "nerv-pkg-stages-banner");
      if (detailId) banner.append(el("span", `${t.detailBanner}: ${detailId}`));
      if (queryStr) banner.append(el("span", `${t.queryBanner}: ${queryStr}`));
      root.append(banner);
    }

    const status = el("p");
    status.setAttribute("role", "status");
    const list = el("div", undefined, "nerv-pkg-stages-list");
    root.append(status, list);

    let loading = false;
    async function load() {
      if (loading || !active || mountedRoot !== root || !root.isConnected) return;
      loading = true;
      status.textContent = t.loading;
      try {
        const data = await host.request(feature.package.api_path);
        if (!active || mountedRoot !== root || (data?.workspace_id && data.workspace_id !== ctx.workspaceID)) return;
        const rows = Array.isArray(data?.stages) ? data.stages : (Array.isArray(data?.projects) ? data.projects : (Array.isArray(data?.items) ? data.items : []));
        status.textContent = "";
        list.replaceChildren();
        if (!rows.length) {
          list.append(el("p", t.empty));
          return;
        }
        for (const st of rows) {
          const sid = String(st.id || st.stage_id || st.name || "");
          const card = el("article", undefined, "nerv-pkg-stages-card" + (detailId && sid === detailId ? " is-selected" : ""));
          card.dataset.stageId = sid;
          card.append(el("strong", String(st.name || sid)));
          const meta = el("div", undefined, "nerv-pkg-stages-meta");
          if (st.kind || st.stage_kind) meta.append(el("span", `${t.kind}: ${st.kind || st.stage_kind}`));
          if (st.target || st.branch) meta.append(el("span", `${t.target}: ${st.target || st.branch}`));
          if (st.policy) meta.append(el("span", `${t.policy}: ${st.policy}`));
          card.append(meta);
          list.append(card);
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
    order: 45,
    extension_points: ["route", "menu"],
    route: {
      path: routePath,
      prefixes: [routePath],
      legacyPrefixes: ["/releases/stages", "/projects"],
      detailExtractor: extractStageDetail,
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
      order: 45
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
