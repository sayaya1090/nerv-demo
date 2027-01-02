// CASE-NERV-1309: Built-in optional feature package — Repository (repo 1.0.0)
// Follows #1288 lazy loading & #1289 activate(registry, feature, host) lifecycle contract.
const PACKAGE_ID = "repo";
const PACKAGE_VERSION = "1.0.0";

const MESSAGES = {
  ko: {
    menuTitle: "저장소",
    shortTitle: "저장소",
    subTitle: "Git 저장소 · 브랜치 연결",
    heading: "저장소 패키지",
    summary: "워크스페이스에 연결된 Git 저장소, 기본 브랜치 및 보호 상태를 확인합니다.",
    refresh: "새로고침",
    loading: "저장소 목록을 불러오는 중…",
    empty: "연결된 저장소가 없습니다.",
    error: "저장소 정보를 불러오지 못했습니다. 권한과 연결 상태를 확인해 주세요.",
    defaultBranch: "기본 브랜치",
    provider: "제공자",
    status: "상태",
    connected: "연결됨",
    settingsHint: "공통 설정(/settings)에서 저장소 연결 정책을 관리할 수 있습니다.",
    openSettings: "공통 설정 열기"
  },
  en: {
    menuTitle: "Repositories",
    shortTitle: "Repos",
    subTitle: "Git repositories & branch links",
    heading: "Repository package",
    summary: "Inspect Git repositories, default branches, and protection status linked to this workspace.",
    refresh: "Refresh",
    loading: "Loading repositories…",
    empty: "No repositories linked to this workspace.",
    error: "Unable to load repository data. Check permissions and connectivity.",
    defaultBranch: "Default branch",
    provider: "Provider",
    status: "Status",
    connected: "Connected",
    settingsHint: "Manage shared workspace settings under /settings.",
    openSettings: "Open settings"
  }
};

const STYLE_TEXT = `
.nerv-pkg-repo { display: grid; gap: 12px; padding: 14px; border: 1px solid var(--md-sys-color-outline-variant, #444); background: var(--md-sys-color-surface-container-low, #151515); }
.nerv-pkg-repo-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.nerv-pkg-repo-head h2 { margin: 0; font-size: 1.05rem; }
.nerv-pkg-repo-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.nerv-pkg-repo-list { display: grid; gap: 8px; }
.nerv-pkg-repo-card { padding: 10px 12px; border: 1px solid var(--md-sys-color-outline-variant, #333); overflow-wrap: anywhere; }
.nerv-pkg-repo-meta { display: flex; flex-wrap: wrap; gap: 10px; font-size: 0.85rem; opacity: 0.85; }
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

export function activate(registry, feature, host) {
  if (!feature || feature.id !== PACKAGE_ID || feature.version !== PACKAGE_VERSION ||
      !feature.package || !feature.package.api_path || !feature.package.route) {
    throw new Error("Incompatible repo package descriptor");
  }
  const extId = Array.isArray(feature.ui_extension_ids) ? feature.ui_extension_ids[0] : "";
  if (!extId) throw new Error("Missing ui_extension_ids for repo package");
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
    const root = mountedRoot = el("section", undefined, "nerv-pkg-repo");
    root.dataset.pkgView = PACKAGE_ID;
    root.dataset.pkgWorkspace = ctx.workspaceID;
    view.replaceChildren(root);

    const icons = typeof globalThis !== "undefined" ? globalThis.__nervIcons : null;
    const head = el("div", undefined, "nerv-pkg-repo-head");
    const titleWrap = el("div");
    const h2 = el("h2");
    const domIcon = icons?.forDomain?.("repo", { size: "md" });
    if (domIcon) h2.append(domIcon, document.createTextNode(" "));
    h2.append(document.createTextNode(t.heading));
    titleWrap.append(h2, el("p", t.summary));
    const actions = el("div", undefined, "nerv-pkg-repo-actions");
    const refreshBtn = el("button");
    refreshBtn.type = "button";
    const refIcon = icons?.svg?.("arrows-rotate", { size: "sm" });
    if (refIcon) refreshBtn.append(refIcon, document.createTextNode(" "));
    refreshBtn.append(document.createTextNode(t.refresh));
    const settingsBtn = el("button");
    settingsBtn.type = "button";
    const setIcon = icons?.svg?.("gears", { size: "sm" });
    if (setIcon) settingsBtn.append(setIcon, document.createTextNode(" "));
    settingsBtn.append(document.createTextNode(t.openSettings));
    settingsBtn.onclick = () => ctx.navigate && ctx.navigate("/settings");
    actions.append(refreshBtn, settingsBtn);
    head.append(titleWrap, actions);

    const status = el("p");
    status.setAttribute("role", "status");
    const list = el("div", undefined, "nerv-pkg-repo-list");
    root.append(head, status, list);

    let loading = false;
    async function load() {
      if (loading || !active || mountedRoot !== root || !root.isConnected) return;
      loading = true;
      status.textContent = t.loading;
      try {
        const data = await host.request(feature.package.api_path);
        if (!active || mountedRoot !== root || (data?.workspace_id && data.workspace_id !== ctx.workspaceID)) return;
        const rows = Array.isArray(data?.repositories) ? data.repositories
          : (Array.isArray(data?.repos) ? data.repos : (Array.isArray(data?.items) ? data.items : []));
        status.textContent = "";
        list.replaceChildren();
        if (!rows.length) {
          list.append(el("p", t.empty));
          return;
        }
        for (const repo of rows) {
          const card = el("article", undefined, "nerv-pkg-repo-card");
          card.append(el("strong", String(repo.name || repo.full_name || repo.id || "")));
          const meta = el("div", undefined, "nerv-pkg-repo-meta");
          if (repo.default_branch) meta.append(el("span", `${t.defaultBranch}: ${repo.default_branch}`));
          if (repo.provider) meta.append(el("span", `${t.provider}: ${repo.provider}`));
          meta.append(el("span", `${t.status}: ${repo.status || t.connected}`));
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
    order: 81,
    extension_points: ["route", "menu"],
    route: { path: routePath, prefixes: [routePath], render },
    menu: {
      id: extId,
      path: routePath,
      title: initMsg.menuTitle,
      shortTitle: initMsg.shortTitle,
      subTitle: initMsg.subTitle,
      railGroup: "scope",
      injectIfMissing: true,
      order: 81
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
