// NERV 운영 콘솔 데모용 가짜 API.
// GitHub Pages 같은 정적 호스팅에서 콘솔을 체험할 수 있도록 /api/* 요청을 브라우저 안에서 처리합니다.
// 모든 데이터는 가짜이며 실제 NERV 서버나 에이전트, 토큰과 연결되지 않습니다. 새로고침하면 처음 상태로 돌아갑니다.
// 응답 형태와 권한 규칙은 internal/adapter/web/server.go를 따릅니다.
(() => {
  "use strict";
  const BASE = (document.currentScript?.dataset.base || "").replace(/\/+$/, "");
  const DEMO_VERSION = (document.currentScript?.dataset.version || "").trim();
  const WASM_URL = (document.currentScript?.dataset.wasm || "").trim();
  const TOKENS = {"demo-manager": "manager", "demo-viewer": "viewer"};

  // Go Core WASM 엔진 로더 (실패/미지원 시 기존 JS 로직으로 무중단 폴백)
  function wasmCore() {
    return globalThis.__nervCoreWasm && globalThis.__nervCoreWasm.ready ? globalThis.__nervCoreWasm : null;
  }
  async function loadCoreWasm() {
    if (!WASM_URL || typeof globalThis.Go !== "function" || typeof WebAssembly !== "object") {
      return {enabled: false, engine: "js-fallback"};
    }
    try {
      const go = new globalThis.Go();
      let result;
      if (typeof WebAssembly.instantiateStreaming === "function") {
        try {
          result = await WebAssembly.instantiateStreaming(fetch(WASM_URL), go.importObject);
        } catch {
          const resp = await fetch(WASM_URL);
          if (!resp.ok) throw new Error("wasm fetch " + resp.status);
          result = await WebAssembly.instantiate(await resp.arrayBuffer(), go.importObject);
        }
      } else {
        const resp = await fetch(WASM_URL);
        if (!resp.ok) throw new Error("wasm fetch " + resp.status);
        result = await WebAssembly.instantiate(await resp.arrayBuffer(), go.importObject);
      }
      go.run(result.instance).catch(() => {});
      for (let i = 0; i < 40 && !wasmCore(); i++) {
        await new Promise(r => setTimeout(r, 5));
      }
      return wasmCore() ? {enabled: true, engine: "go-wasm"} : {enabled: false, engine: "js-fallback"};
    } catch {
      return {enabled: false, engine: "js-fallback"};
    }
  }
  window.__nervWasmReady = loadCoreWasm();

  function wasmEvaluateReleaseReadiness(release, issues, resolvedDecisions, stageId, stageEnv) {
    const core = wasmCore();
    if (!core || typeof core.evaluateReleaseReadiness !== "function") return null;
    try {
      const payload = {release, issues: issues || {}, resolved_decisions: resolvedDecisions || {}};
      if (stageId) payload.stage_id = stageId;
      if (stageEnv) payload.stage_env = stageEnv;
      const out = JSON.parse(core.evaluateReleaseReadiness(JSON.stringify(payload)));
      if (!out || out.error) return null;
      return out;
    } catch {
      return null;
    }
  }
  function wasmCheckZoneFlow(src, dst, text) {
    const core = wasmCore();
    if (!core || typeof core.checkZoneFlow !== "function") return null;
    try {
      const out = JSON.parse(core.checkZoneFlow(JSON.stringify({src, dst, text: text || ""})));
      return out && !out.error ? out : null;
    } catch {
      return null;
    }
  }
  function wasmRedactSecrets(text) {
    const core = wasmCore();
    if (!core || typeof core.redactSecrets !== "function") return null;
    try {
      return String(core.redactSecrets(String(text || "")));
    } catch {
      return null;
    }
  }
  function wasmComputeApprovalQuality(samples) {
    const core = wasmCore();
    if (!core || typeof core.computeApprovalQuality !== "function") return null;
    try {
      const out = JSON.parse(core.computeApprovalQuality(JSON.stringify(samples || [])));
      return out && !out.error ? out : null;
    } catch {
      return null;
    }
  }
  function wasmValidateCaseTransition(from, to, action) {
    const core = wasmCore();
    if (!core || typeof core.validateCaseTransition !== "function") return null;
    try {
      const out = JSON.parse(core.validateCaseTransition(JSON.stringify({from, to: to || "", action: action || ""})));
      return out && !out.error ? out : null;
    } catch {
      return null;
    }
  }

  window.__nervBase = BASE;
  window.__nervPath = () => {
    let p = location.pathname;
    if (BASE && (p === BASE || p.startsWith(BASE + "/"))) p = p.slice(BASE.length);
    if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
    if (p === "" || p === "/index.html" || p === "/404.html") p = "/";
    return p;
  };

  const enc = new TextEncoder();
  async function sha256(text) {
    if (globalThis.crypto?.subtle) {
      const buf = await crypto.subtle.digest("SHA-256", enc.encode(text));
      return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, "0")).join("");
    }
    let h = 2166136261, out = "";
    for (let round = 0; round < 8; round++) {
      for (const ch of round + text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
      out += h.toString(16).padStart(8, "0");
    }
    return out;
  }
  function digest(text) {
    let h = 5381;
    for (const ch of text) h = (Math.imul(h, 33) ^ ch.charCodeAt(0)) >>> 0;
    return h.toString(16).padStart(8, "0");
  }
  const nowIso = () => new Date().toISOString();

  const PUBLIC_SUMMARY = [
    "팀 요금제에서 사용자에게 공개되는 기능 3가지 요약 (가짜 데이터)",
    "1. 팀 공유 보드: 팀원 전원이 같은 보드를 실시간으로 편집합니다.",
    "2. 감사 로그 내보내기: 관리자가 90일치 활동 기록을 CSV로 내려받습니다.",
    "3. 역할별 승인 설정: 결제나 초대 같은 민감 작업에 관리자 승인을 요구합니다.",
    "내부 테이블 이름과 원가율은 제외했습니다."
  ].join("\n");

  let state;
  const ready = (async () => {
    const [sourceSha, publicSha, pactSha, pricingSha, contractSha, benchSha, releaseSha] = await Promise.all([
      sha256("specs/team-plan-features@v1 (가짜 원본)"), sha256(PUBLIC_SUMMARY), sha256("pact_20261128_orders_p99 rev1"),
      sha256("market/competitor-pricing@v2"), sha256("contracts/billing-tier-api@v1"),
      sha256("perf/orders-batch-query-bench@v1"), sha256("releases/REL-2026.12.01@v3")
    ]);
    state = {publicSha, ...seed({sourceSha, publicSha, pactSha, pricingSha, contractSha, benchSha, releaseSha})};
  })();

  function option(option_id, label, expected_outcome, risk) { return {option_id, label, expected_outcome, risk}; }

  function seed(h) {
    const cases = [
      {case_id: "CASE-18", zone: "secure", pact_id: "pact_20261128_team_plan",
        goal: "신규 팀 요금제 출시 준비 — 하위호환 과금 API와 랜딩 실험안 3종", state: "coordinating",
        repo_id: "orders-service", project_id: "orders-core",
        target_release_id: "REL-2026.12.01", auto_merge_on_verify: true, target_branch: "release/v1.8.0",
        peer_work: [
          {node: "node-tokyo-qa", to: "qa-e2e", request: "신규 팀 요금제 결제 E2E 회귀 검증", status: "running"}
        ],
        gates_passed: 1, gates_total: 4, appetite: {max_minutes: 45, spent_minutes: 10, max_cost_usd: 2.5, spent_cost_usd: 0.42}, evidence_secured: true,
        forecast: {eta: {stage: "cold_start"}},
        dag_nodes: [
          {id: "decision:dec_20261128_001", kind: "decision", label: "dec_20261128_001", sub: "provision_seat", zone: "open", status: "blocked"},
          {id: "decision:dec_20261128_002", kind: "decision", label: "dec_20261128_002", sub: "declassify", zone: "open", status: "blocked"},
          {id: "t1_billing_contract", kind: "task", label: "t1_billing_contract", sub: "platform-architect / claude", zone: "secure", status: "passed"},
          {id: "t2_tier_api", kind: "task", label: "t2_tier_api", sub: "payments-api / magi", zone: "secure", status: "running", depends_on: ["t1_billing_contract"]},
          {id: "t3_landing_copy", kind: "task", label: "t3_landing_copy", sub: "b2b-marketer / agy", zone: "open", status: "blocked",
            depends_on: ["decision:dec_20261128_001", "decision:dec_20261128_002"]}
        ]},
      {case_id: "CASE-11", zone: "secure", pact_id: "pact_20261128_orders_p99",
        peer_work: [{id: "peer-orders", child_case: "CASE-peer-orders", to: "orders-api", request: "주문 조회 개선", status: "delivered",
          commit: "a".repeat(40), publication: {release_id: "REL-2026.12.01", repository: "demo/orders-service", base_branch: "release/v1.8.0",
            candidate_sha: "b".repeat(40), pr_number: 311, head_sha: "c".repeat(40), verifier: "qa-e2e", verification: "failed"}}],
        seat_recommendation: {required: "cell_write", path: "fallback", selected: "orders-api", reason: "judge_empty",
          candidates: [{seat_id: "orders-api", eligible: true, reason: "repository+duty"}, {seat_id: "qa-e2e", eligible: false, reason: "no_cell_write"}]},
        goal: "주문 조회 p99 480ms 병목 해소 (목표 200ms 이하, 공개 API 불변)", state: "crest_review",
        repo_id: "orders-service", project_id: "orders-core",
        target_release_id: "REL-2026.12.01", auto_merge_on_verify: false, target_branch: "release/v1.8.0",
        gates_passed: 0, gates_total: 3, appetite: {max_minutes: 45, spent_minutes: 7, max_cost_usd: 2.0, spent_cost_usd: 0.31}, evidence_secured: true,
        forecast: {eta: {stage: "empirical_downhill", p50_minutes: 18, p85_minutes: 31}},
        dag_nodes: [
          {id: "decision:dec_20261128_003", kind: "decision", label: "dec_20261128_003", sub: "pact_ratify", zone: "secure", status: "blocked"},
          {id: "t1_batch_query", kind: "task", label: "t1_batch_query", sub: "orders-api / codex", zone: "secure", status: "blocked", depends_on: ["decision:dec_20261128_003"]},
          {id: "t2_p99_bench", kind: "task", label: "t2_p99_bench", sub: "orders-api / magi", zone: "secure", status: "pending", depends_on: ["t1_batch_query"]},
          {id: "t3_oas_compat", kind: "task", label: "t3_oas_compat", sub: "platform-architect / claude", zone: "secure", status: "pending", depends_on: ["t1_batch_query"]}
        ]},
      {case_id: "CASE-09", zone: "secure", pact_id: "pact_20261124_auth_refresh",
        goal: "인증 토큰 갱신 경합 수정 (에러율 1.2% → 0%)", state: "integrating",
        repo_id: "orders-service", project_id: "billing-core",
        target_release_id: "REL-2026.11.25", auto_merge_on_verify: true, target_branch: "release/v1.7.2",
        gates_passed: 2, gates_total: 3, appetite: {max_minutes: 40, spent_minutes: 31, max_cost_usd: 2.0, spent_cost_usd: 1.18}, evidence_secured: true,
        forecast: {eta: {stage: "empirical_downhill", p50_minutes: 5, p85_minutes: 9}},
        gate_tasks: [
          {task_id: "t1_cas_refresh", passed: true, producer_delegate: "codex", verifier_delegate: "claude"},
          {task_id: "t2_race_suite", passed: true, producer_delegate: "codex", verifier_delegate: "magi"}
        ],
        dag_nodes: [
          {id: "t1_cas_refresh", kind: "task", label: "t1_cas_refresh", sub: "orders-api / codex", zone: "secure", status: "passed"},
          {id: "t2_race_suite", kind: "task", label: "t2_race_suite", sub: "orders-api / codex", zone: "secure", status: "passed", depends_on: ["t1_cas_refresh"]},
          {id: "t3_integ_canary", kind: "task", label: "t3_integ_canary", sub: "release-coordinator / claude", zone: "secure", status: "running", depends_on: ["t2_race_suite"]}
        ]},
      {case_id: "CASE-07", zone: "secure", pact_id: "pact_20261120_webhook_dedup",
        goal: "외부 웹훅 처리 실패 시 재전송 차단 해소 (처리 중/완료 상태 분리)", state: "closed",
        gates_passed: 2, gates_total: 2, appetite: {max_minutes: 35, spent_minutes: 22, max_cost_usd: 1.5, spent_cost_usd: 0.64}, evidence_secured: true,
        forecast: {eta: {stage: "verified"}},
        gate_tasks: [
          {task_id: "t1_dedup_state", passed: true, producer_delegate: "codex", verifier_delegate: "claude"},
          {task_id: "t2_replay_test", passed: true, producer_delegate: "codex", verifier_delegate: "magi"}
        ],
        dag_nodes: [
          {id: "t1_dedup_state", kind: "task", label: "t1_dedup_state", sub: "orders-api / codex", zone: "secure", status: "passed"},
          {id: "t2_replay_test", kind: "task", label: "t2_replay_test", sub: "orders-api / magi", zone: "secure", status: "passed", depends_on: ["t1_dedup_state"]}
        ]},
      {case_id: "CASE-15", zone: "secure", goal: "레거시 정산 배치 메모리 누수 — 재현 증거 확보 지연", state: "at_risk",
        gates_passed: 0, gates_total: 0, appetite: {max_minutes: 60, spent_minutes: 41, max_cost_usd: 3.0, spent_cost_usd: 1.74}, evidence_secured: false,
        forecast: {eta: {stage: "uphill_exploring"}}},
      {case_id: "CASE-21", zone: "open", pact_id: "pact_20261128_saas_pricing",
        goal: "협업 SaaS 4사 공개 요금표 갱신 (출처 URL 필수)", state: "cell_running",
        gates_passed: 1, gates_total: 2, appetite: {max_minutes: 20, spent_minutes: 6, max_cost_usd: 1.0, spent_cost_usd: 0.19}, evidence_secured: true,
        forecast: {eta: {stage: "cold_start"}},
        dag_nodes: [
          {id: "t1_crawl_public", kind: "task", label: "t1_crawl_public", sub: "saas-researcher / agy", zone: "open", status: "passed"},
          {id: "t2_extract_table", kind: "task", label: "t2_extract_table", sub: "saas-researcher / agy", zone: "open", status: "running", depends_on: ["t1_crawl_public"]}
        ]},
      {case_id: "CASE-03", zone: "secure", pact_id: "pact_20261115_refund_backoff",
        goal: "주문 취소 환불 웹훅 타임아웃 지수 백오프 적용", state: "closed",
        archived: true, archived_at: "2026-11-18T14:20:00Z",
        repo_id: "orders-service", project_id: "orders-core",
        gates_passed: 2, gates_total: 2, appetite: {max_minutes: 30, spent_minutes: 19, max_cost_usd: 1.5, spent_cost_usd: 0.52}, evidence_secured: true,
        forecast: {eta: {stage: "verified"}}},
      {case_id: "CASE-05", zone: "secure", pact_id: "pact_20261122_billing_notice",
        goal: "결제 수단 만료 알림 배치 중복 발송 차단", state: "closed",
        archived: true, archived_at: "2026-11-24T09:45:00Z",
        repo_id: "billing-platform", project_id: "billing-core",
        gates_passed: 2, gates_total: 2, appetite: {max_minutes: 30, spent_minutes: 21, max_cost_usd: 1.5, spent_cost_usd: 0.58}, evidence_secured: true,
        forecast: {eta: {stage: "verified"}}}
    ];
    const decisions = [
      {decision_id: "dec_20261128_001", case_id: "CASE-18", kind: "provision_seat", risk_tier: "low", zone: "open",
        headline: "담당 에이전트 등록: 'b2b-marketer' (역할 템플릿 growth-marketer, 개방 구역)",
        blocking_impact: "승인 전까지 랜딩 카피 브리프 작업(t3) 대기", ref_id: "sprop_20261128_001",
        tried_and_evidence: ["산출물 저장소의 외부 조사본 market/competitor-pricing@v2와 공개 예정 기능 요약을 결합할 담당 마케터 에이전트가 없음", "구성: Zone=open(사내 코드 차단) / 런타임=agy / 초기 숙련도 0건"],
        options: [option("approve_seat", "(권장) b2b-marketer 담당 에이전트 등록 승인", "개방 구역 담당 에이전트 생성, 초기 에이전트 지식으로 시작", "초기 숙련도 낮음"),
          option("assign_existing", "기존 리서처(saas-researcher)에게 겸임 지시", "에이전트 추가 없음", "리서처 업무 지연")],
        approve_options: ["approve_seat"], system_actions: ["defer", "abort_case"], recommendation: "approve_seat"},
      {decision_id: "dec_20261128_002", case_id: "CASE-18", kind: "declassify", risk_tier: "high", zone: "secure",
        headline: "산출물 specs/team-plan-features@v1 개방 구역(.public) 반출 승인 요청",
        blocking_impact: "반출 승인 전까지 개방 구역 후속 작업 대기", ref_id: "decl_20261128_002", target_sha256: h.publicSha,
        declassify: {declass_id: "decl_20261128_002", source_uri: "specs/team-plan-features@v1", source_sha256: h.sourceSha,
          target_public_uri: "specs/team-plan-features.public", public_payload: PUBLIC_SUMMARY, public_payload_sha256: h.publicSha,
          producer_seat: "product-designer", producer_archetype: "product-designer"},
        tried_and_evidence: ["자동 스캐너 규칙 4개 통과: secret_tokens, internal_domains, abs_file_paths, code_blocks_over_5_lines", "public_payload_sha256: " + h.publicSha],
        options: [option("approve_public", "(권장) 개방 구역에 게시 승인", "개방 구역에 .public 파생본 게시", "문맥상 비정형 기밀 유무 최종 확인 필요"),
          option("reject_declass", "반출 거절", "외부 공유 차단", "개방 구역 작업 수행 불가")],
        approve_options: ["approve_public"], system_actions: ["defer", "abort_case"], recommendation: "approve_public"},
      {decision_id: "dec_20261128_003", case_id: "CASE-11", kind: "pact_ratify", risk_tier: "medium", zone: "secure",
        headline: "실행 계획 pact_20261128_orders_p99 (rev 1) 승인 요청 — 480ms → 200ms 이하",
        blocking_impact: "승인 전까지 orders-api 격리 작업공간 실행(t1_batch_query) 대기", ref_id: "pact_20261128_orders_p99", target_sha256: h.pactSha,
        tried_and_evidence: ["원인 조사 분석: orders_items 단건 루프 조회(N+1)가 전체 지연의 78%(374ms)", "읽기 전용 벤치마크: IN 배치 조회 전환 시 스키마 변경 없이 95ms", "pact_sha256: " + h.pactSha],
        options: [option("approve_pact", "(권장) 배치 조회 전환만 실행", "공개 API 및 DB 스키마 불변, 즉시 git revert 가능", "아이템 1,000개 초과 주문은 파라미터 분할 필요"),
          option("reject_pact", "실행 계획 반려 (범위 및 제약 재수정)", "원인 및 해법 조사 단계로 복귀", "실행 지연")],
        approve_options: ["approve_pact"], system_actions: ["defer", "abort_case"], recommendation: "approve_pact"}
    ];
    const artifacts = [
      {artifact_uri: "market/competitor-pricing", version: 2, title: "국내외 협업 SaaS 4사 공개 팀 요금제 비교표", origin_zone: "open",
        producer_seat: "saas-researcher", source_case_id: "CASE-21", external_sourced: true, tainted: true, stale: false, sha256: h.pricingSha,
        derived_from: [], content: "| 서비스 | 팀 플랜 월 단가 | 비고 |\n|---|---|---|\n| SaaS A | $12 | 감사 로그 포함 |\n| SaaS B | $15 | SSO 기본 |"},
      {artifact_uri: "specs/team-plan-features", version: 1, title: "팀 요금제 기능 명세 (사내)", origin_zone: "secure",
        producer_seat: "product-designer", source_case_id: "CASE-18", tainted: false, stale: false, sha256: h.sourceSha,
        derived_from: [], content: "# 팀 요금제 사내 정본 명세\n\n- [x] 공유 보드 동시 편집\n- [x] **90일 감사 로그** CSV 내보내기\n- [ ] 엔터프라이즈 SSO 권한 매핑\n\n> 정본 승격 시 `billing-tier-api` 계약과 자동 연동됩니다.\n\n```mermaid\nflowchart LR\n  A[팀 요금제 명세] --> B[OpenAPI 3.1 계약]\n  B --> C[스테이징 검증]\n  C --> D[운영 배포]\n```"},
      {artifact_uri: "contracts/billing-tier-api", version: 1, title: "하위호환 팀 요금제 OpenAPI 3.1 계약", origin_zone: "secure",
        producer_seat: "platform-architect", source_case_id: "CASE-18", tainted: false, stale: false, sha256: h.contractSha,
        derived_from: ["specs/team-plan-features@v1"], gate_receipt: {producer_delegate: "claude", verifier_delegate: "codex"},
        content: "# OpenAPI 3.1 팀 요금제 계약\n\n## 변경 엔드포인트\n- `GET /v2/billing/tiers` — 팀 플랜 좌석/감사 로그 정책 조회\n- `POST /v2/billing/subscriptions/{id}/upgrade` — 무중단 하위호환 플랜 전환\n\n> 기존 `v1` 응답 스키마는 `deprecated: false` 상태로 90일간 유지합니다."},
      {artifact_uri: "perf/orders-batch-query-bench", version: 1, title: "주문 조회 배치 전환 벤치마크", origin_zone: "secure",
        producer_seat: "orders-api", source_case_id: "CASE-11", tainted: false, stale: true, sha256: h.benchSha,
        derived_from: [],
        content: "# 주문 조회 배치 전환 벤치마크\n\n| 시나리오 | 기존 p99 | 배치 전환 후 p99 | 개선율 |\n|---|---:|---:|---:|\n| 20명 팀 보드 주문 목록 | 480ms | 112ms | -76.7% |\n| 100건 일괄 상세 조회 | 910ms | 148ms | -83.7% |\n\n- 청크 크기: `500`건 단위 `IN` 배치 조회\n- 후속 확인: 스테이징 카나리아 부하 테스트 재측정 필요 (`stale`)"},
      {artifact_uri: "releases/REL-2026.12.01", version: 2, title: "v1.8.0 릴리즈 및 테스트 배포 계획서 (초안)", origin_zone: "secure",
        producer_seat: "release-coordinator", source_case_id: "CASE-18", tainted: false, stale: false, sha256: h.releaseSha,
        derived_from: ["contracts/billing-tier-api@v1"],
        content: "# v1.8.0 릴리즈 계획서 (v2 초안)\n\n- 포함 케이스: `CASE-18`, `CASE-11`\n- 대상 스테이지: `orders-api` 카나리아 10% -> 100%"},
      {artifact_uri: "releases/REL-2026.12.01", version: 3, title: "v1.8.0 릴리즈 및 테스트 배포 계획서", origin_zone: "secure",
        producer_seat: "release-coordinator", source_case_id: "CASE-18", tainted: false, stale: false, sha256: h.releaseSha,
        derived_from: ["contracts/billing-tier-api@v1", "perf/orders-batch-query-bench@v1"],
        content: "# v1.8.0 릴리즈 및 테스트 배포 계획서\n\n## 포함 변경\n- `CASE-18`: 팀 요금제 하위호환 OpenAPI 3.1 계약 및 명세\n- `CASE-11`: 주문 조회 N+1 배치 전환 (`p99 480ms -> 112ms`)\n\n## 검증 관문\n- [x] 단위·회귀 테스트 (`ci.yml`)\n- [x] API 계약 호환성 검증\n- [ ] 카나리아 성능 벤치마크 최종 통과"},
      {artifact_uri: "releases/REL-2026.12.01/release-notes", version: 1, title: "v1.8.0 자동 생성 릴리즈 노트", origin_zone: "secure",
        producer_seat: "release-coordinator", source_case_id: "CASE-18", tainted: false, stale: false, sha256: h.releaseSha,
        derived_from: ["releases/REL-2026.12.01@v3"],
        content: "# Release v1.8.0\n\n## 주요 개선\n- 주문 목록 조회 N+1 쿼리를 배치 조회로 전환해 지연 시간을 76% 이상 단축했습니다.\n- 팀 요금제 사내 정본 명세 및 하위호환 계약을 반영했습니다."}
    ];
    const seats = [
      {seat_id: "orders-api", archetype_id: "backend-dev", zone: "secure", delegate: "codex", model: "gpt-5-codex", endpoint_profile: "corp-gateway", repo_id: "orders-service", required_capabilities: ["vision_input"], responsibility: "주문 조회·배치 성능 개선 및 API 회귀 검증 담당", allowed_namespaces: ["services/orders/**", "perf/**"]},
      {seat_id: "payments-api", archetype_id: "backend-dev", zone: "secure", delegate: "magi", model: "local-qwen", endpoint_profile: "local-ollama", repo_id: "payments-service", required_capabilities: [], responsibility: "결제·요금제 과금 계약 구현 및 정산 안정성 담당", allowed_namespaces: ["services/payments/**"]},
      {seat_id: "platform-architect", archetype_id: "architect", zone: "secure", delegate: "claude", model: "claude-private", endpoint_profile: "vpc-bedrock", required_capabilities: [], responsibility: "OpenAPI 하위호환 계약 설계 및 보안 경계 감사", allowed_namespaces: ["contracts/**", "specs/**"]},
      {seat_id: "release-coordinator", archetype_id: "qa-release", zone: "secure", delegate: "claude", model: "claude-private", endpoint_profile: "vpc-bedrock", required_capabilities: [], responsibility: "릴리즈 검증 관문 조율 및 카나리 승격·롤백 검증", allowed_namespaces: ["qa/**", "releases/**"]},
      {seat_id: "saas-researcher", archetype_id: "market-researcher", zone: "open", delegate: "agy", model: "gemini-public", endpoint_profile: "public-gemini", required_capabilities: [], responsibility: "공개 SaaS 요금표·경쟁 동향 수집 및 요약", allowed_namespaces: ["market/**"]}
    ];
    const dossiers = {
      "orders-api": {
        seat_id: "orders-api", zone: "secure", dream_revision: 2, active_tokens: 612,
        budgets: {max_active_tokens: 4096},
        maturity: {completed_cases: 6, verified_artifacts: 5},
        standing_corrections: [{id: "corr_orders_1", rule: "주문 상세 조회에서 단건 N+1 루프 쿼리 금지"}],
        semantic_principles: [{id: "prin_orders_1", applies_when: "patch_small", claim: "IN 배치 조회 시 500건 단위 청크 분할 적용"}]
      },
      "saas-researcher": {
        seat_id: "saas-researcher", zone: "open", dream_revision: 1, active_tokens: 280,
        budgets: {max_active_tokens: 4096},
        maturity: {completed_cases: 3, verified_artifacts: 3},
        standing_corrections: [],
        semantic_principles: [{id: "prin_saas_1", applies_when: "research", claim: "모든 요금 수치는 공식 가격표 URL과 수집 일자를 함께 기록"}]
      }
    };
    const feedbacks = [
      {feedback_id: "FB-101", channel: "customer_portal", origin_zone: "open", external_sourced: true, tainted: true,
        summary: "팀 보드 멤버가 20명을 넘으면 주문 내역 탭 로딩이 느립니다", linked_issue_id: "ISS-42"},
      {feedback_id: "FB-104", channel: "canary_slo", origin_zone: "secure", external_sourced: false, tainted: false,
        summary: "주문 조회 API p99 480ms 경보 (SLO 200ms 초과)", linked_issue_id: "ISS-42"},
      {feedback_id: "FB-109", channel: "support_ticket", origin_zone: "open", external_sourced: true, tainted: true,
        summary: "경쟁사 대비 팀 요금제 공개 비교 안내 요청", linked_issue_id: "ISS-51"}
    ];
    const issues = [
      {issue_id: "ISS-42", title: "주문 조회 N+1 지연 해소", kind: "perf", severity: "high", status: "in_case",
        zone: "secure", feedback_ids: ["FB-101", "FB-104"], active_case_id: "CASE-11", target_release_id: "REL-2026.12.01",
        external_ref: "github:acme/orders-service#142", external_pr_refs: ["github:acme/orders-service#148"], tainted: true},
      {issue_id: "ISS-45", title: "하위호환 팀 요금제 과금 계약 도입", kind: "feature", severity: "medium", status: "in_case",
        zone: "secure", feedback_ids: [], active_case_id: "CASE-18", target_release_id: "REL-2026.12.01",
        external_ref: "jira:BILL-219", tainted: false},
      {issue_id: "ISS-39", title: "인증 토큰 갱신 경합 핫픽스", kind: "bug", severity: "critical", status: "released",
        zone: "secure", feedback_ids: [], active_case_id: "CASE-09", target_release_id: "REL-2026.11.25",
        external_ref: "github:acme/auth-service#88", external_pr_refs: ["github:acme/auth-service#89"], tainted: false},
      {issue_id: "ISS-51", title: "협업 SaaS 4사 공개 요금표 갱신", kind: "feature", severity: "low", status: "in_case",
        zone: "open", feedback_ids: ["FB-109"], active_case_id: "CASE-21", target_release_id: "",
        external_ref: "github:acme/public-docs#19", tainted: true},
      {issue_id: "ISS-58", title: "주문 목록 CSV 내보내기 시 504 타임아웃 발생", kind: "perf", severity: "high", status: "open",
        zone: "secure", feedback_ids: ["FB-101"], active_case_id: "", target_release_id: "",
        external_ref: "github:acme/orders-service#158", tainted: true,
        comments: [
          {
            id: "gh-cm-158-1",
            author: "minji-ops",
            created_at: "2026-11-28T09:12:00Z",
            body: "### 재현 조건\n- 기간: 최근 **90일** 주문 (`> 20,000건`)\n- 엔드포인트: `GET /api/orders/export.csv`\n\n| 구간 | 소요 시간 | 상태 |\n|---|---:|---|\n| DB 조회 | 28.4s | 지연 |\n| 직렬화 | 4.1s | 504 |\n\n```sql\nSELECT * FROM orders WHERE created_at >= NOW() - INTERVAL '90 days';\n```"
          }
        ]},
      {issue_id: "ISS-59", title: "대량 주문 검색 시 커넥션 풀 대기 지연", kind: "perf", severity: "high", status: "open",
        zone: "secure", feedback_ids: ["FB-104"], active_case_id: "", target_release_id: "",
        external_ref: "github:acme/orders-service#159", tainted: false},
      {issue_id: "ISS-60", title: "샌드박스 API 키 발급 경로 단순 문의", kind: "feature", severity: "low", status: "open",
        zone: "secure", feedback_ids: [], active_case_id: "", target_release_id: "",
        external_ref: "github:acme/orders-service#160", tainted: false},
      {issue_id: "ISS-61", title: "주문 단건 상세 조회 캐시 미스 시 보조 쿼리 중복", kind: "perf", severity: "medium", status: "open",
        zone: "secure", feedback_ids: [], active_case_id: "", target_release_id: "",
        external_ref: "github:acme/orders-service#161", tainted: false}
    ];
    const releases = [
      {release: {release_id: "REL-2026.12.01", version: "v1.8.0", title: "팀 요금제 출시 트레인", zone: "secure", state: "testing", release_date: "2026-12-01",
        workspace_id: "orders-service", release_branch: "release/v1.8.0", base_branch: "main",
        project_id: "orders-api", stages: ["orders-staging", "orders-api"],
        stage_states: {
          "orders-staging": {stage_id: "orders-staging", state: "verifying"},
          "orders-api": {stage_id: "orders-api", state: "pending"}
        },
        included_cases: ["CASE-18", "CASE-11"], included_issues: ["ISS-42", "ISS-45"],
        deployment: {environment: "production", strategy: "canary", connector: "github-orders", gitops_connector: "argocd-prod", gitops_app: "orders-service-prod",
          candidate_sha: "7f4e2a9c18b304d5e6f7a8b9c0d1e2f3a4b5c6d7", required_workflows: ["ci.yml", "e2e-canary.yml"], rollback_ref: "v1.7.2"},
        test_schedule: [
          {milestone_id: "m1_unit", stage_id: "orders-staging", title: "단위 및 경합 회귀 테스트", owner_seat: "orders-api", planned_date: "2026-11-29", status: "passed",
            workflow: "ci.yml", workflow_inputs: {stage: "orders-staging", version: "v1.8.0"},
            labels: ["ci", "regression"], artifact_uri: "qa/unit-regression@v1",
            attachments: [{id: "att-u1", title: "CI 실행 로그", url: "https://github.com/acme/orders-service/actions/runs/910421", added_by: "orders-api"}]},
          {milestone_id: "m2_contract", stage_id: "orders-staging", title: "OpenAPI 하위호환 검증", owner_seat: "platform-architect", planned_date: "2026-11-30", status: "passed",
            workflow: "e2e-canary.yml", workflow_inputs: {stage: "orders-staging", ref: "7f4e2a9c18b304d5e6f7a8b9c0d1e2f3a4b5c6d7"},
            labels: ["api", "contract"], artifact_uri: "contracts/billing-tier-api@v1"},
          {milestone_id: "m3_perf", stage_id: "orders-staging", title: "주문 배치 쿼리 카나리 벤치", owner_seat: "orders-api", planned_date: "2026-12-01", due_date: "2026-12-01", status: "running",
            labels: ["perf", "p99"], artifact_uri: "perf/orders-batch-query-bench@v1",
            checklist: [
              {id: "chk-1", label: "p99 지연 200ms 이하 실측 확인 (현재 95ms)", checked: true, checked_by: "orders-api"},
              {id: "chk-2", label: "DB 커넥션 풀 대기 시간 정상 범위 확인", checked: true, checked_by: "orders-api"},
              {id: "chk-3", label: "아이템 1,000건 초과 주문 500건 청크 분할 경계값 검증", checked: false}
            ],
            comments: [
              {id: "cmt-1", author: "orders-api", text: "IN 배치 500건 청크 적용 후 스테이징 p99가 480ms에서 95ms로 내려왔습니다. 대량 주문 경계값만 마무리 중입니다.", created_at: "2026-11-30T14:20:00Z"}
            ],
            attachments: [
              {id: "att-p1", title: "Grafana p99 대시보드", url: "https://grafana.example.com/d/orders-p99", added_by: "orders-api"}
            ]},
          {milestone_id: "m4_e2e", stage_id: "orders-api", title: "운영 승격 스모크 및 롤백 검증", owner_seat: "release-coordinator", planned_date: "2026-12-02", due_date: "2026-12-02", status: "pending",
            labels: ["prod", "rollback"],
            checklist: [
              {id: "chk-4", label: "스테이징 전체 검증 통과 및 후보 커밋 SHA 일치 확인", checked: false},
              {id: "chk-5", label: "직전 롤백 태그(v1.7.2) 체크아웃 및 즉시 복구 경로 점검", checked: false},
              {id: "chk-6", label: "운영 카나리 15분 에러율 0.5% 미만 및 p95 200ms 이하 확인", checked: false}
            ],
            attachments: [
              {id: "att-e1", title: "운영 승격 런북", url: "https://confluence.example.com/spaces/OPS/pages/983041", added_by: "release-coordinator"}
            ]}
        ]},
        ci_report: {
          connector: "github-orders", provider: "github", repo: "acme/orders-service",
          candidate_sha: "7f4e2a9c18b304d5e6f7a8b9c0d1e2f3a4b5c6d7",
          required_workflows: ["ci.yml", "e2e-canary.yml"], overall_status: "running",
          checks: [
            {provider: "github", repo: "acme/orders-service", workflow: "ci.yml", commit_sha: "7f4e2a9c18b304d5e6f7a8b9c0d1e2f3a4b5c6d7", status: "passed", completed_at: "2026-11-28T16:40:12Z", run_url: "https://github.com/acme/orders-service/actions/runs/910421"},
            {provider: "github", repo: "acme/orders-service", workflow: "e2e-canary.yml", commit_sha: "7f4e2a9c18b304d5e6f7a8b9c0d1e2f3a4b5c6d7", status: "running", completed_at: "2026-11-28T16:52:04Z", run_url: "https://github.com/acme/orders-service/actions/runs/910455"}
          ]
        },
        gitops_report: {
          connector: "argocd-prod", provider: "argocd", application: "orders-service-prod",
          candidate_sha: "7f4e2a9c18b304d5e6f7a8b9c0d1e2f3a4b5c6d7",
          sync_status: "OutOfSync", synced_revision: "3b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c", revision_match: false,
          health_status: "Progressing", finished_at: "2026-11-28T16:50:00Z",
          app_url: "https://argocd.example.com/applications/orders-service-prod"
        },
        stage_readiness: {
          "orders-staging": {stage_id: "orders-staging", ready: false, upstream_satisfied: true, milestones_passed: 2, milestones_total: 3, blockers: [
            "검증 미통과: 주문 배치 쿼리 카나리 벤치 (running, 담당: orders-api, 예정: 2026-12-01)"
          ]},
          "orders-api": {stage_id: "orders-api", ready: false, upstream_satisfied: false, milestones_passed: 0, milestones_total: 1, blockers: [
            "선행 스테이지(orders-staging) 미완료",
            "검증 미통과: 운영 승격 스모크 및 롤백 검증 (pending, 담당: release-coordinator, 예정: 2026-12-02)",
            "관리자 운영 배포 결정(deploy_approve -> approve_deploy, 대상 Release 일치 및 미사용) 미승인"
          ]}
        },
        readiness: {ready: false, milestones_passed: 2, milestones_total: 4, blockers: [
          "테스트 일정 미통과: 주문 배치 쿼리 카나리 벤치 (running, 담당: orders-api, 예정: 2026-12-01)",
          "테스트 일정 미통과: 운영 승격 스모크 및 롤백 검증 (pending, 담당: release-coordinator, 예정: 2026-12-02)",
          "관리자 운영 배포 결정(deploy_approve → approve_deploy, 대상 Release 일치 및 미사용) 미승인"]}},
      {release: {release_id: "REL-2026.11.25", version: "v1.7.2", title: "인증 토큰 갱신 경합 핫픽스", zone: "secure", state: "released", release_date: "2026-11-25",
        workspace_id: "orders-service", release_branch: "release/v1.7.2", base_branch: "main",
        project_id: "orders-api", stages: ["orders-staging", "orders-api"],
        stage_states: {
          "orders-staging": {stage_id: "orders-staging", state: "deployed", deployed_at: "2026-11-25T10:40:00Z"},
          "orders-api": {stage_id: "orders-api", state: "deployed", deployed_at: "2026-11-25T11:24:00Z"}
        },
        included_cases: ["CASE-09", "CASE-07"], included_issues: ["ISS-39"],
        deployment: {environment: "production", strategy: "rolling", connector: "github-auth", gitops_connector: "argocd-prod", gitops_app: "auth-service-prod",
          canary_connector: "prom-canary", canary_window: "15m", deployed_at: "2026-11-25T11:24:00Z",
          candidate_sha: "3b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c", required_workflows: ["ci.yml", "sec-audit.yml"], rollback_ref: "v1.7.1"},
        test_schedule: [
          {milestone_id: "m1_race", stage_id: "orders-staging", title: "동시 갱신 경합 검증", owner_seat: "orders-api", planned_date: "2026-11-24", status: "passed",
            workflow: "ci.yml", labels: ["ci", "race"], artifact_uri: "qa/auth-race@v1"},
          {milestone_id: "m2_sec", stage_id: "orders-staging", title: "토큰 폐기 감사", owner_seat: "release-coordinator", planned_date: "2026-11-25", status: "passed",
            workflow: "sec-audit.yml", labels: ["security"], artifact_uri: "sec/token-audit@v1"},
          {milestone_id: "m3_smoke", stage_id: "orders-api", title: "운영 스모크 검증", owner_seat: "release-coordinator", planned_date: "2026-11-25", status: "passed",
            labels: ["prod", "smoke"], artifact_uri: "qa/prod-smoke@v1",
            checklist: [
              {id: "chk-s1", label: "운영 로그인 및 토큰 회전 5xx 0건 확인", checked: true, checked_by: "release-coordinator"},
              {id: "chk-s2", label: "직전 태그(v1.7.1) 롤백 경로 검증 완료", checked: true, checked_by: "release-coordinator"}
            ]}
        ]},
        ci_report: {
          connector: "github-auth", provider: "github", repo: "acme/auth-service",
          candidate_sha: "3b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c",
          required_workflows: ["ci.yml", "sec-audit.yml"], overall_status: "passed",
          checks: [
            {provider: "github", repo: "acme/auth-service", workflow: "ci.yml", commit_sha: "3b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c", status: "passed", completed_at: "2026-11-25T11:18:00Z", run_url: "https://github.com/acme/auth-service/actions/runs/884102"},
            {provider: "github", repo: "acme/auth-service", workflow: "sec-audit.yml", commit_sha: "3b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c", status: "passed", completed_at: "2026-11-25T11:22:30Z", run_url: "https://github.com/acme/auth-service/actions/runs/884109"}
          ]
        },
        gitops_report: {
          connector: "argocd-prod", provider: "argocd", application: "auth-service-prod",
          candidate_sha: "3b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c",
          sync_status: "Synced", synced_revision: "3b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c", revision_match: true,
          health_status: "Healthy", finished_at: "2026-11-25T11:25:10Z",
          app_url: "https://argocd.example.com/applications/auth-service-prod"
        },
        canary_report: {
          connector: "prom-canary", provider: "prometheus", release_id: "REL-2026.11.25",
          deployed_at: "2026-11-25T11:24:00Z", window: "15m", state: "healthy",
          dashboard_url: "https://grafana.example.com/d/nerv-canary",
          metrics: [
            {key: "error_rate_5xx", unit: "%", baseline: 1.2, has_before: true, current: 0.04, has_after: true, threshold: 0.5, direction: "max", breached: false},
            {key: "p95_latency_ms", unit: "ms", baseline: 210, has_before: true, current: 84, has_after: true, threshold: 200, direction: "max", breached: false}
          ]
        },
        stage_readiness: {
          "orders-staging": {stage_id: "orders-staging", ready: true, upstream_satisfied: true, milestones_passed: 2, milestones_total: 2, blockers: []},
          "orders-api": {stage_id: "orders-api", ready: true, upstream_satisfied: true, milestones_passed: 1, milestones_total: 1, blockers: []}
        },
        readiness: {ready: true, milestones_passed: 3, milestones_total: 3, blockers: []}},
      {release: {release_id: "REL-2026.10.28", version: "v1.6.4", title: "주문 검색 인덱스 최적화 패치", zone: "secure", state: "released", release_date: "2026-10-28",
        workspace_id: "orders-service", release_branch: "release/v1.6.4", base_branch: "main",
        project_id: "orders-api", stages: ["orders-staging", "orders-api"],
        stage_states: {
          "orders-staging": {stage_id: "orders-staging", state: "deployed", deployed_at: "2026-10-28T09:10:00Z"},
          "orders-api": {stage_id: "orders-api", state: "deployed", deployed_at: "2026-10-28T10:05:00Z"}
        },
        included_cases: ["CASE-03"], included_issues: [],
        deployment: {environment: "production", strategy: "rolling", connector: "github-orders", deployed_at: "2026-10-28T10:05:00Z",
          candidate_sha: "1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d", required_workflows: ["ci.yml"], rollback_ref: "v1.6.3"},
        test_schedule: [
          {milestone_id: "m1_idx", stage_id: "orders-staging", title: "검색 인덱스 회귀 검증", owner_seat: "orders-api", planned_date: "2026-10-28", status: "passed", workflow: "ci.yml"}
        ]},
        archived: true, archived_at: "2026-11-02T08:15:00Z",
        readiness: {ready: true, milestones_passed: 1, milestones_total: 1, blockers: []}},
      {release: {release_id: "REL-2026.11.10", version: "v1.7.0", title: "결제 정산 리포트 자동화 배포", zone: "secure", state: "released", release_date: "2026-11-10",
        workspace_id: "orders-service", release_branch: "release/v1.7.0", base_branch: "main",
        project_id: "orders-api", stages: ["orders-staging", "orders-api"],
        stage_states: {
          "orders-staging": {stage_id: "orders-staging", state: "deployed", deployed_at: "2026-11-10T13:20:00Z"},
          "orders-api": {stage_id: "orders-api", state: "deployed", deployed_at: "2026-11-10T14:40:00Z"}
        },
        included_cases: ["CASE-05"], included_issues: [],
        deployment: {environment: "production", strategy: "canary", connector: "github-orders", deployed_at: "2026-11-10T14:40:00Z",
          candidate_sha: "5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f7081", required_workflows: ["ci.yml"], rollback_ref: "v1.6.4"},
        test_schedule: [
          {milestone_id: "m1_report", stage_id: "orders-staging", title: "정산 리포트 회귀 검증", owner_seat: "payments-api", planned_date: "2026-11-10", status: "passed", workflow: "ci.yml"}
        ]},
        archived: true, archived_at: "2026-11-14T17:30:00Z",
        readiness: {ready: true, milestones_passed: 1, milestones_total: 1, blockers: []}}
    ];
    const quotaNow = Date.now();
    const isoOffset = (ms) => new Date(quotaNow + ms).toISOString();
    const agents = [
      {delegate: "codex", runtime_id: "rt_codex_secure", model_family: "openai-gpt", zone: "secure", state: "healthy", model: "gpt-5-codex", endpoint: "corp-gateway", active_case_id: "CASE-09",
        quota: {remaining_pct: -1, limit_usd: 120, used_usd: 42.5, limit_tokens: 2000000, used_tokens: 680000},
        provider_quota: {
          status: "ok", source: "codex", observed_at: isoOffset(-3 * 60 * 1000), stale: false, can_refresh: true, retry_at: null,
          windows: [
            {id: "primary", duration_seconds: 18000, remaining_pct: 12.5, used: null, limit: null, unit: null, reset_at: isoOffset(2 * 60 * 60 * 1000)},
            {id: "secondary", duration_seconds: 604800, remaining_pct: 65, used: 350, limit: 1000, unit: "requests", reset_at: isoOffset(3 * 24 * 60 * 60 * 1000)}
          ]
        },
        live_seat_id: "orders-api", live_task_id: "t3_integ_canary",
        live_request_summary: "인증 토큰 갱신 동시 요청 200건 통합 경합 검증 수행 (기존 API 불변)",
        live_request_prompt: "Task: t3_integ_canary (seat=orders-api, mode=cell_execute)\nAnswerAs: 통합 워크트리에서 go test -race -count=5 ./internal/auth/... 통과 증적\nNonGoals: 토큰 만료 정책 변경 금지",
        live_output: "[cmd] go test -race -count=5 ./internal/auth/...\n갱신 토큰 동시 요청 200건 경합 시나리오 4/5회차 통과 (남은 회차 검증 중)"},
      {delegate: "claude", runtime_id: "rt_claude_secure", model_family: "anthropic-claude", zone: "secure", state: "healthy", model: "claude-private", endpoint: "vpc-bedrock", active_case_id: "CASE-18",
        quota: {remaining_pct: -1, limit_usd: 150, used_usd: 88.2},
        provider_quota: {
          status: "ok", source: "claude", observed_at: isoOffset(-5 * 60 * 1000), stale: false, can_refresh: true, retry_at: null,
          windows: [
            {id: "primary", duration_seconds: 18000, remaining_pct: 0, used: 500, limit: 500, unit: "requests", reset_at: isoOffset(45 * 60 * 1000)},
            {id: "secondary", duration_seconds: 604800, remaining_pct: 48, used: 2400, limit: 5000, unit: "requests", reset_at: isoOffset(4 * 24 * 60 * 60 * 1000)}
          ]
        },
        live_seat_id: "payments-api", live_task_id: "t2_tier_api",
        live_request_summary: "하위호환을 유지한 채 팀 요금제 과금 API(t2_tier_api) 구현 (제약: 기존 스키마 파괴 금지)",
        live_request_prompt: "Task: t2_tier_api (seat=payments-api, mode=cell_execute)\nInputs: contracts/billing-tier-api@v1\nAnswerAs: 기존 v1 클라이언트를 깨뜨리지 않는 하위호환 팀 요금제 과금 핸들러 구현\nNonGoals: 기존 billing_subscriptions 컬럼 파괴적 변경 금지",
        live_output: "[tool] edit migrations/20261129_alter_plan_code.sql\n기존 billing_subscriptions.plan_code 컬럼 타입을 변경하는 ALTER TABLE 마이그레이션 초안 작성 중...\n레거시 v1 과금 클라이언트 호환 어댑터 생략 여부 검토 중"},
      {delegate: "magi", runtime_id: "rt_magi_secure", model_family: "magi-council", zone: "secure", state: "idle", model: "local-qwen", endpoint: "local-ollama",
        provider_quota: {
          status: "unsupported", source: "ollama", observed_at: null, stale: false, can_refresh: false, retry_at: null, windows: []
        }},
      {delegate: "opencode", runtime_id: "rt_opencode_secure", model_family: "opencode-multi", zone: "secure", state: "healthy", model: "ollama/qwen2.5-coder:32b", endpoint: "local-ollama", active_case_id: "CASE-15",
        provider_quota: {
          status: "auth_expired", source: "opencode", observed_at: isoOffset(-2 * 60 * 60 * 1000), stale: true, can_refresh: true, retry_at: null,
          windows: [
            {id: "primary", duration_seconds: 18000, remaining_pct: null, used: null, limit: null, unit: null, reset_at: null}
          ]
        },
        live_seat_id: "orders-api", live_task_id: "uphill_consult",
        live_request_summary: "레거시 정산 배치 워커 메모리 누수 최소 재현 테스트 확보 및 누수 지점 특정",
        live_request_prompt: "Investigation for Case CASE-15 (레거시 정산 배치 메모리 누수)\nQuestion: 커서 미해제 누수를 재현하는 최소 단위 테스트를 먼저 확보하고 정확한 누수 위치를 보고하라\n[Role Dossier 고정 수칙] 재현 증거 없이 런타임 플래그만 임의 조정하지 말 것",
        live_output: "[실험 #14] GOGC=50, GOMEMLIMIT=1536MiB 플래그 조합으로 정산 배치 전체 재실행 중...\n커서 누수 최소 재현 테스트 없이 런타임 GC 파라미터 조합만 반복 측정 중 (경과 41분)"},
      {delegate: "agy", runtime_id: "rt_agy_open", model_family: "google-gemini", zone: "open", state: "rate_limited", model: "gemini-public", endpoint: "public-gemini", active_case_id: "CASE-21",
        provider_quota: {
          status: "rate_limited", source: "gemini", observed_at: isoOffset(-15 * 60 * 1000), stale: true, can_refresh: false, retry_at: isoOffset(6 * 60 * 1000),
          windows: [
            {id: "primary", duration_seconds: 18000, remaining_pct: 0, used: 1000, limit: 1000, unit: "requests", reset_at: isoOffset(15 * 60 * 1000)}
          ]
        },
        live_seat_id: "saas-researcher", live_task_id: "t2_extract_table",
        live_request_summary: "협업 SaaS 4사 공개 팀 플랜 단가표 정형 JSON 추출 (공식 가격표 URL 필수)",
        live_request_prompt: "Task: t2_extract_table (seat=saas-researcher, zone=open)\nAnswerAs: 4개사 월간/연간 좌석 단가 및 공식 출처 URL 정형 JSON\nNonGoals: 비공개 협의 요금 추정치 기재 금지",
        live_output: "[tool] web-research https://vendor-c.example.com/pricing\n공개 팀 플랜 좌석 단가 및 감사 로그 포함 여부 정형 표 추출 중 (3/4사 완료)",
        last_error: "429 quota exceeded (가짜 오류)", recovery_hint: "15분 뒤 자동 재시도하거나 결정 수신함에서 다른 하네스로 전환하세요."}
    ];
    const caseOutputs = {
      "CASE-18": [
        {output_id: "out_c18_1", case_id: "CASE-18", task_id: "t1_billing_contract", seat_id: "platform-architect", delegate: "claude", zone: "secure", mode: "execute", status: "completed",
          request_summary: "기존 /v1/subscriptions 하위호환을 보장하는 OpenAPI 3.1 팀 요금제 확장 계약 작성",
          request_prompt: "Task: t1_billing_contract (seat=platform-architect)\nInputs: specs/team-plan-features@v1\nAnswerAs: oasdiff-breaking 검증을 통과하는 하위호환 OpenAPI 3.1 명세",
          headline: "OpenAPI 3.1 팀 요금제 확장 스키마(contracts/billing-tier-api@v1) 검증 통과",
          excerpt: "[t1_billing_contract 완료]\n- 기존 /v1/subscriptions 응답 필드는 그대로 유지하고 optional team_tier 블록만 추가\n- oasdiff-breaking 하위호환 파괴 0건 확인 완료",
          created_at: "2026-11-28T16:20:00Z"}
      ],
      "CASE-15": [
        {output_id: "out_c15_1", case_id: "CASE-15", task_id: "uphill_consult", seat_id: "orders-api", delegate: "opencode", zone: "secure", mode: "investigate", status: "completed",
          request_summary: "정산 배치 힙 프로파일에서 커서 누적 객체와 호출 경로 1차 확인",
          request_prompt: "Investigation for Case CASE-15\nQuestion: 정산 배치 워커 힙 프로파일에서 해제되지 않는 커서 객체 경로를 확인하라",
          headline: "배치 워커 pprof 덤프 1차 확인 후 GC 튜닝 실험으로 우회 시도",
          excerpt: "[1차 원인 분석 메모]\nsettlement_worker.go:214 행 커서 루프가 의심되나 재현 픽스처 구성 대신 Go 런타임 GOGC/GOMEMLIMIT 수치 조정으로 메모리 피크가 줄어드는지 먼저 실험 시작함",
          created_at: "2026-11-28T16:12:00Z"}
      ],
      "CASE-11": [
        {output_id: "out_c11_1", case_id: "CASE-11", task_id: "uphill_consult", seat_id: "orders-api", delegate: "codex", zone: "secure", mode: "investigate", status: "completed",
          request_summary: "주문 목록 p99 480ms 구간의 DB 쿼리 병목 지점 실측 및 스키마 불변 개선안 도출",
          request_prompt: "Investigation for Case CASE-11\nQuestion: 공개 API 및 DB 스키마 변경 없이 주문 조회 p99를 200ms 이하로 낮출 수 있는 병목 지점을 실측하라",
          headline: "orders_items 단건 N+1 조회가 p99 지연의 78%(374ms) 차지 확인, 500건 청크 IN 배치 시 95ms 실측",
          excerpt: "[사전 분석 결과]\n1. GetOrderList 핸들러 내부 루프에서 주문당 SELECT ... FROM orders_items 쿼리 평균 38회 호출 확인\n2. 스키마 및 공개 API 변경 없이 500건 단위 WHERE order_id IN (...) 배치 조회로 치환 시 p99 480ms -> 95ms 단축 실측",
          created_at: "2026-11-28T15:55:00Z"}
      ],
      "CASE-09": [
        {output_id: "out_c09_1", case_id: "CASE-09", task_id: "t2_race_suite", seat_id: "orders-api", delegate: "codex", zone: "secure", mode: "execute", status: "completed",
          request_summary: "토큰 회전 CAS 패치 및 동시 갱신 경합 회귀 테스트 작성",
          request_prompt: "Task: t2_race_suite (seat=orders-api)\nAnswerAs: CAS 조건부 토큰 회전 구현 및 go test -race 회귀 스위트 통과",
          headline: "CAS 조건부 토큰 회전 패치 및 고루틴 100개 동시 갱신 회귀 테스트 통과",
          excerpt: "[t2_race_suite 완료]\n- RefreshToken CAS 버전 비교 추가 완료\n- go test -race ./internal/auth/... 통과 (검증 대의원 magi 교차 감사 SATISFIED)",
          created_at: "2026-11-28T16:35:00Z"}
      ],
      "CASE-07": [
        {output_id: "out_c07_1", case_id: "CASE-07", task_id: "t2_replay_test", seat_id: "orders-api", delegate: "codex", zone: "secure", mode: "execute", status: "completed",
          request_summary: "원장 쓰기 실패 시 웹훅 리플레이 임대를 해제해 재전송 복구 보장",
          request_prompt: "Task: t2_replay_test (seat=orders-api)\nAnswerAs: in_flight / committed 분리 및 디스크 오류 후 재수신 회귀 테스트 통과",
          headline: "웹훅 in_flight / committed 2단계 상태 분리 및 실패 후 재전송 복구 검증 완료",
          excerpt: "[종결 요약]\n원장 기록 실패 시 in_flight 임대를 즉시 해제해 외부 웹훅 재전송이 차단되지 않도록 수정 완료",
          created_at: "2026-11-22T09:20:00Z"}
      ],
      "CASE-21": [
        {output_id: "out_c21_1", case_id: "CASE-21", task_id: "t1_crawl_public", seat_id: "saas-researcher", delegate: "agy", zone: "open", mode: "execute", status: "completed",
          request_summary: "협업 SaaS 공개 가격 페이지에서 팀 플랜 좌석당 단가 및 포함 기능 수집",
          request_prompt: "Task: t1_crawl_public (seat=saas-researcher, zone=open)\nAnswerAs: 공식 공개 가격표 URL이 인용된 좌석 단가 요약",
          headline: "협업 SaaS A, B사 공식 공개 가격표 URL 및 팀 플랜 단가 수집 완료",
          excerpt: "[t1_crawl_public 완료]\n- SaaS A: 월 $12/석 (연간 약정), 감사 로그 기본 포함\n- SaaS B: 월 $15/석, SSO 포함 (모든 항목 공식 가격표 출처 URL 매핑 완료)",
          created_at: "2026-11-28T16:42:00Z"}
      ]
    };
    const docRefs = [
      {ref_id: "docref_conf_983041_v12", case_id: "CASE-11", decision_id: "dec_20261128_003", provider: "confluence", source_name: "ops-wiki",
        doc_id: "983041", title: "주문 DB 배치 쿼리 전환 런북", origin_zone: "secure", authority: "reference_only", external_sourced: true,
        reviewed_version: "12", current_version: "13", drifted: true, drift_notice: "검토한 버전 12 / 현재 버전 13",
        url: "https://confluence.example.com/spaces/OPS/pages/983041",
        snapshot_excerpt: "[런북 v12 스냅샷] IN 배치 조회 전환 시 청크 상한은 500건으로 고정하며, 스키마 변경 없이 즉시 git revert 가능해야 합니다."},
      {ref_id: "docref_obs_adr04_v1", case_id: "CASE-11", decision_id: "", provider: "obsidian", source_name: "team-vault",
        doc_id: "adr/004-orders-batch-in.md", title: "ADR-004 주문 단건 N+1 해소 설계 메모", origin_zone: "secure", authority: "reference_only", external_sourced: true,
        reviewed_version: "v1", drifted: false,
        snapshot_excerpt: "[Vault 노트 스냅샷] orders_items 루프 쿼리가 p99 지연의 78%(374ms)를 차지함을 스테이징 트레이스로 실측함."}
    ];
    const publishedDocs = [
      {entity_kind: "case", entity_id: "CASE-07", provider: "confluence", source_name: "ops-wiki", doc_id: "990811",
        title: "[NERV 보고서] CASE-07 외부 웹훅 중복 수신 차단 회고", version: "2",
        url: "https://confluence.example.com/spaces/OPS/pages/990811", zone: "secure",
        authority: "retrospective_draft", sha256: "88f1a2b3c4d5", published_at: "2026-11-22T09:30:00Z"},
      {entity_kind: "case", entity_id: "CASE-07", provider: "obsidian", source_name: "team-vault",
        title: "CASE-07 완료 회고 노트", version: "v1", rel_path: "retrospectives/CASE-07.md", zone: "secure",
        authority: "retrospective_draft", sha256: "77a1b2c3d4e5", published_at: "2026-11-22T09:28:00Z"},
      {entity_kind: "release", entity_id: "REL-2026.11.25", provider: "confluence", source_name: "ops-wiki", doc_id: "991204",
        title: "[NERV 릴리즈 노트] REL-2026.11.25 (v1.7.2)", version: "1",
        url: "https://confluence.example.com/spaces/OPS/pages/991204", zone: "secure",
        authority: "release_notes_draft", sha256: "66c1d2e3f4a5", published_at: "2026-11-25T11:30:00Z"}
    ];
    const settings = {
      config_path: "nerv.toml",
      persisted_tier: "hybrid-zones",
      deployment_tier: "hybrid-zones",
      scheduler: {enabled: true, sync_interval: "5m", dream_interval: "15m", stale_interval: "30m", open_stale_cases: false, auto_propose_cases: true},
      repos: [
        {id: "orders-service", path: "/srv/repos/orders-service"},
        {id: "billing-platform", path: "/srv/repos/billing-platform"}
      ],
      vaults: [
        {name: "team-vault", zone: "secure", path: "/var/lib/nerv/vaults/team-vault"},
        {name: "public-notes", zone: "open", path: "/var/lib/nerv/vaults/public-notes"}
      ],
      integrations: [
        {name: "github-orders", provider: "github", zone: "secure", repo: "acme/orders-service", api_base_url: "https://api.github.com", auth_env: "GITHUB_TOKEN", sync_mode: "envelope_only", required_workflows: ["ci.yml", "e2e-canary.yml"]},
        {name: "github-auth", provider: "github", zone: "secure", repo: "acme/auth-service", api_base_url: "https://api.github.com", auth_env: "GITHUB_APP_TOKEN", sync_mode: "envelope_only", required_workflows: ["ci.yml", "sec-audit.yml"]},
        {name: "ops-wiki", provider: "confluence", zone: "secure", project: "OPS", parent_page_id: "980000", api_base_url: "https://confluence.example.com", auth_env: "CONFLUENCE_TOKEN", sync_mode: "envelope_only"},
        {name: "argocd-prod", provider: "argocd", zone: "secure", app: "orders-service-prod", api_base_url: "https://argocd.example.com", auth_env: "ARGOCD_TOKEN", sync_mode: "envelope_only"},
        {name: "prom-canary", provider: "prometheus", zone: "secure", project: "prod-k8s", canary_window: "15m", api_base_url: "https://prometheus.example.com", auth_env: "PROM_TOKEN", sync_mode: "envelope_only"}
      ],
      endpoints: [
        {name: "corp-gateway", kind: "corp_gateway", base_url: "https://llm-gw.corp.internal/v1", auth_env: "CORP_LLM_KEY", allowed_zones: ["secure"]},
        {name: "vpc-bedrock", kind: "vpc_private", base_url: "https://bedrock.vpc.internal", auth_env: "AWS_ACCESS_KEY_ID", allowed_zones: ["secure"]},
        {name: "local-ollama", kind: "local", base_url: "http://127.0.0.1:11434", allowed_zones: ["secure", "open"]},
        {name: "public-gemini", kind: "public_api", base_url: "https://generativelanguage.googleapis.com", auth_env: "GEMINI_API_KEY", allowed_zones: ["open"]}
      ],
      workspaces: [
        {
          workspace_id: "orders-service",
          name: "주문 서비스 워크스페이스",
          repositories: ["orders-service", "billing-platform"],
          seats: ["orders-api", "payments-api", "platform-architect", "release-coordinator"],
          connectors: ["github-orders", "ops-wiki", "argocd-prod", "prom-canary"]
        }
      ]
    };
    const workspaceContexts = {
      "orders-service": {
        description: "주문·결제 핵심 API 및 팀 요금제 출시 관리 워크스페이스"
      }
    };
    const workspaceMetaRevisions = {
      "orders-service": 3
    };
    const workspaceProjects = [
      {
        project_id: "orders-core",
        name: "주문 코어 API",
        description: "주문 조회·배치·과금 백엔드 서비스",
        repositories: ["orders-service"],
        deployment_targets: ["orders-staging", "orders-api"]
      },
      {
        project_id: "billing-core",
        name: "결제·요금제 플랫폼",
        description: "팀 요금제 과금 계약 및 정산 워커",
        repositories: ["billing-platform"],
        deployment_targets: ["orders-staging", "orders-api"]
      }
    ];
    const routines = [
      {
        id: "rt_daily_perf_regression",
        kind: "companion",
        seat_id: "orders-api",
        workspace_id: "orders-service",
        zone: "secure",
        title: "일일 주문 조회 p99 지연 회귀 점검",
        enabled: true,
        schedule: "24h",
        prompt: "주문 목록 조회 핵심 쿼리 실행 계획과 최근 벤치마크 지표를 점검하고 이상 징후를 perf/orders-batch-query-bench 산출물로 요약하세요.",
        artifact_uri: "perf/orders-batch-query-bench",
        notify_on_change: true,
        max_cost_usd: 2.0,
        max_turns: 12,
        max_consecutive_errors: 3,
        last_run_at: "2026-11-28T06:00:00Z",
        next_run_at: "2026-11-29T06:00:00Z",
        last_status: "ok",
        last_summary: "스테이징 p99 95ms 유지, 회귀 없음",
        last_artifact_uri: "perf/orders-batch-query-bench",
        last_artifact_version: 1,
        runs_total: 12,
        updated_at: "2026-11-28T06:00:00Z"
      },
      {
        id: "rt_weekly_pricing_scan",
        kind: "companion",
        seat_id: "saas-researcher",
        workspace_id: "orders-service",
        zone: "open",
        title: "주간 협업 SaaS 요금표 변동 모니터링",
        enabled: true,
        schedule: "0 9 * * 1,4",
        prompt: "협업 SaaS 4사 공식 가격 페이지를 점검하고 변동 사항을 market/competitor-pricing 산출물로 갱신하세요.",
        artifact_uri: "market/competitor-pricing",
        notify_on_change: true,
        max_cost_usd: 1.5,
        max_turns: 10,
        max_consecutive_errors: 3,
        last_run_at: "2026-11-28T09:00:00Z",
        next_run_at: "2026-12-01T09:00:00Z",
        last_status: "ok",
        last_summary: "4사 가격표 변동 없음 확인 (market/competitor-pricing@v2 유지)",
        last_artifact_uri: "market/competitor-pricing",
        last_artifact_version: 2,
        runs_total: 6,
        updated_at: "2026-11-28T09:00:00Z"
      },
      {
        id: "rt_arch_contract_drift",
        kind: "companion",
        seat_id: "platform-architect",
        workspace_id: "orders-service",
        zone: "secure",
        title: "주간 OpenAPI 계약 드리프트 감사",
        enabled: false,
        schedule: "7d",
        prompt: "contracts/billing-tier-api 정본과 서비스 구현체 간 하위호환 위반 여부를 점검하세요.",
        artifact_uri: "contracts/billing-tier-api",
        notify_on_change: false,
        max_cost_usd: 2.0,
        max_turns: 12,
        max_consecutive_errors: 3,
        last_status: "disabled",
        last_summary: "운영자에 의해 일시 중지됨",
        runs_total: 2,
        updated_at: "2026-11-25T10:00:00Z"
      }
    ];
    const schedulerStatus = {
      enabled: true,
      running: true,
      updated_at: "2026-11-28T16:55:00Z",
      jobs: [
        {job: "connector_sync", enabled: true, interval: "5m0s", last_run_at: "2026-11-28T16:50:00Z", last_status: "ok", last_summary: "커넥터 2개 점검 완료 (신규 0건, 갱신 1건)", runs_total: 14},
        {job: "idle_dream", enabled: true, interval: "15m0s", last_run_at: "2026-11-28T16:45:00Z", last_status: "ok", last_summary: "유휴 컴패니언 점검 완료 (공고화 1건)", runs_total: 6},
        {job: "stale_triage", enabled: true, interval: "30m0s", last_run_at: "2026-11-28T16:30:00Z", last_status: "ok", last_summary: "갱신 필요 산출물 이슈 1건 점검 (연결 케이스 1건)", runs_total: 4}
      ]
    };
    const remoteNodes = [
      {
        node_id: "node-tokyo-qa",
        project: "orders-service",
        zone: "secure",
        online: true,
        seats: [
          {id: "qa-e2e", role: "E2E 회귀 검증 및 부하 테스트", environment: "staging-ap-northeast-1 (k8s 1.31)", busy: true},
          {id: "perf-bench", role: "p99 지연 프로파일링", environment: "bench-isolated-vpc", busy: false}
        ]
      },
      {
        node_id: "node-eu-sec",
        project: "billing-platform",
        zone: "secure",
        online: true,
        seats: [
          {id: "sec-auditor", role: "OWASP / IAM 권한 감사", environment: "eu-central-audit-sandbox", busy: false}
        ]
      },
      {
        node_id: "node-open-docs",
        project: "market-intel",
        zone: "open",
        online: true,
        seats: [
          {id: "docs-reviewer", role: "공개 문서 및 릴리즈 노트 감수", environment: "public-preview", busy: false}
        ]
      }
    ];
    const remoteHandoffs = [
      {
        id: "rh_20261203_001",
        node: "node-tokyo-qa",
        parent: "CASE-44",
        seat: "orders-api",
        project: "orders-service",
        zone: "secure",
        status: "pending",
        expires: "2026-12-03T18:00:00Z",
        request: "스테이징 주문 배치 조회 p99 스파이크 원인 쿼리 플랜 확인 요청",
        expected: "느린 쿼리 인덱스 권고안 및 하위호환 SQL 패치 초안",
        draft: ""
      },
      {
        id: "rh_20261203_002",
        node: "node-eu-sec",
        parent: "CASE-39",
        seat: "platform-architect",
        project: "billing-platform",
        zone: "secure",
        status: "review",
        expires: "2026-12-03T20:00:00Z",
        request: "팀 요금제 OIDC 스코프 분리 및 역할 권한 경계 설계 검토",
        expected: "admin/operator/viewer 권한 경계 요약 및 보안 체크리스트",
        draft: "검토 완료: admin은 노드 전체 관리, operator는 케이스 실행/스티어링/원격 핸드오프 승인만 허용하며 viewer는 지정된 구역 읽기 전용으로 제한됩니다. 쿠키 HttpOnly 및 SameSite=Lax 설정을 확인했습니다."
      }
    ];
    const usersIssuer = "https://idp.demo.nerv.local";
    const users = [
      {issuer: usersIssuer, subject: "alice@acme.example", role: "admin", scope: "secure"},
      {issuer: usersIssuer, subject: "bob@acme.example", role: "operator", scope: "secure"},
      {issuer: usersIssuer, subject: "carol@acme.example", role: "viewer", scope: "open"}
    ];
    const projects = [
      {
        project_id: "orders-staging",
        name: "주문 API 스테이징",
        description: "주문/결제 핵심 API 스테이징 자동 검증 스테이지 (관문 통과 시 자동 승격)",
        zone: "secure",
        repo_id: "orders-service",
        default_branch: "main",
        default_env: "staging",
        default_strategy: "rolling",
        ci_connector: "github-orders",
        default_planner_seat: "orders-api",
        milestone_source: "inline",
        milestones: [
          {milestone_id: "unit", title: "단위 및 경합 회귀 테스트", mode: "ci_auto", workflow: "ci.yml",
            workflow_inputs: {stage: "{stage_id}", version: "{version}"},
            labels: ["ci", "regression"],
            attachments: [{title: "GitHub Actions CI", url: "https://github.com/acme/orders-service/actions"}]},
          {milestone_id: "contract", title: "OpenAPI 하위호환 검증", mode: "ci_auto", workflow: "e2e-canary.yml",
            workflow_inputs: {stage: "{stage_id}", ref: "{candidate_sha}"},
            labels: ["api", "contract"]},
          {milestone_id: "perf_bench", title: "주문 배치 쿼리 카나리 벤치", mode: "manual",
            labels: ["perf", "p99"],
            checklist: [
              "p99 지연 200ms 이하 실측 확인",
              "DB 커넥션 풀 대기 시간 정상 범위 확인",
              "아이템 1,000건 초과 주문 500건 청크 분할 경계값 검증"
            ],
            attachments: [{title: "Grafana p99 대시보드", url: "https://grafana.example.com/d/orders-p99"}]}
        ],
        enabled: true
      },
      {
        project_id: "orders-api",
        name: "주문 API 운영",
        description: "주문/결제 핵심 API 운영 카나리 배포 스테이지 (관리자 승인 후 수동 승격)",
        zone: "secure",
        repo_id: "orders-service",
        upstream_targets: ["orders-staging"],
        default_branch: "main",
        default_env: "prod",
        default_strategy: "canary",
        ci_connector: "github-orders",
        gitops_connector: "argocd-prod",
        gitops_app: "orders-service-prod",
        canary_connector: "prom-canary",
        canary_window_minutes: 15,
        default_planner_seat: "orders-api",
        milestone_source: "inline",
        milestones: [
          {milestone_id: "prod_smoke", title: "운영 승격 스모크 및 롤백 검증", mode: "manual",
            labels: ["prod", "rollback"],
            checklist: [
              "스테이징 전체 검증 통과 및 후보 커밋 SHA 일치 확인",
              "직전 롤백 태그({last_deployed_tag}) 체크아웃 및 복구 경로 점검",
              "운영 카나리 15분 에러율 0.5% 미만 및 p95 200ms 이하 확인"
            ],
            attachments: [{title: "운영 승격 런북", url: "https://confluence.example.com/spaces/OPS/pages/983041"}]}
        ],
        enabled: true
      }
    ];
    const configuredPeers = [
      {
        id: "node-tokyo-qa",
        url: "https://tokyo-qa.nerv.internal:18443",
        cert_sha256: "9f8e7d6c5b4a3210fedcba9876543210fedcba9876543210fedcba9876543210",
        zone: "secure",
        project: "orders-service",
        send_handoffs: true,
        publish: [
          {seat: "orders-api", role: "주문 API 구현 및 성능 회귀 대응", handoff: true}
        ]
      },
      {
        id: "node-eu-sec",
        url: "https://eu-sec.nerv.internal:18443",
        cert_sha256: "4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c",
        zone: "secure",
        project: "billing-platform",
        send_handoffs: true,
        publish: [
          {seat: "platform-architect", role: "보안·권한 경계 아키텍처 검토", handoff: true}
        ]
      },
      {
        id: "node-open-docs",
        url: "https://open-docs.nerv.internal:18443",
        cert_sha256: "1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f809",
        zone: "open",
        project: "market-intel",
        send_handoffs: false,
        publish: []
      }
    ];
    return {
      cases, decisions, inquiries: {}, seatInquiries: {}, caseSteering: {}, caseOutputs, evidenceTokens: {}, docRefs, publishedDocs,
      artifacts, seats, dossiers, feedbacks, issues, releases, projects, agents, settings, schedulerStatus, routines,
      workspaceContexts, workspaceMetaRevisions, workspaceProjects,
      remoteNodes, configuredPeers, remoteHandoffs, usersIssuer, users
    };
  }

  const pending = () => state.decisions.filter(d => !d.resolved);
  const remoteNodesFor = z => (state.remoteNodes || []).filter(n => z === "secure" || n.zone === "open");
  const pendingRemoteHandoffs = z => (state.remoteHandoffs || []).filter(h => z === "secure" || h.zone === "open");
  const snapshot = items => digest(items.map(d => d.case_id + ":" + d.decision_id + ":" + d.kind).join("\n"));
  const visibleCases = z => state.cases.filter(c => !c.dismissed_proposal && (z === "secure" || c.zone === "open"));
  const byZone = (list, z, key = "zone") => list.filter(x => z === "secure" || x[key] === "open");
  function activeReleasesFor(z) {
    if (z !== "secure") return [];
    return (state.releases || [])
      .filter(r => !r.archived && r.release.state !== "released" && r.release.state !== "rolled_back")
      .map(r => ({
        release_id: r.release.release_id,
        version: r.release.version,
        title: r.release.title,
        state: r.release.state,
        workspace_id: r.release.workspace_id || "orders-service",
        release_branch: r.release.release_branch || ""
      }));
  }
  function schedulerStatusFor(z, seatId = "") {
    const cleanSeat = String(seatId || "").trim();
    const visibleRoutines = (state.routines || []).filter(rt => {
      if (z === "open" && rt.zone !== "open") return false;
      if (cleanSeat && rt.seat_id !== cleanSeat) return false;
      return true;
    });
    return {
      ...state.schedulerStatus,
      routines: visibleRoutines
    };
  }
  function workspacePeerCounts() {
    const counts = {};
    for (const p of (state.configuredPeers || [])) {
      const wsId = String(p.project || "").trim();
      if (!wsId) continue;
      counts[wsId] = (counts[wsId] || 0) + 1;
    }
    return counts;
  }
  function buildDemoWorkspaceMeta(wsId) {
    const cleanId = String(wsId || "orders-service").trim() || "orders-service";
    const ws = (state.settings?.workspaces || []).find(w => (w.workspace_id || w.id) === cleanId);
    const desc = state.workspaceContexts?.[cleanId]?.description || "원격 허브 노드에서 동기화된 워크스페이스 메타데이터";
    const repoHints = (ws?.repositories || ["orders-service"]).map(rid => ({
      repo_id: rid,
      remote_url: `https://github.com/acme/${encodeURIComponent(rid)}.git`
    }));
    const stages = (state.projects || []).map(p => ({
      project_id: p.project_id,
      name: p.name || p.project_id,
      target_repo_id: p.repo_id || "",
      default_branch: p.default_branch || "main",
      default_environment: p.default_env || "prod",
      upstream_targets: Array.isArray(p.upstream_targets) ? p.upstream_targets : [],
      description: p.description || ""
    }));
    return {
      workspace_id: cleanId,
      name: ws?.name || cleanId,
      description: desc,
      repo_hints: repoHints,
      stages,
      revision: Number(state.workspaceMetaRevisions?.[cleanId] || 1),
      updated_at: new Date().toISOString(),
      origin_node_id: "node-seoul-hq",
      sha256: digest(cleanId + ":" + (ws?.name || cleanId) + ":" + desc)
    };
  }

  function json(status, body) {
    return new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json; charset=utf-8"}});
  }
  function zoneFor(role, params) {
    const raw = (params.get("zone") || "").trim();
    const z = raw || (role === "viewer" ? "open" : "secure");
    if (z !== "secure" && z !== "open") return {status: 400, error: "invalid zone parameter"};
    if (role === "viewer" && z !== "open") return {status: 403, error: "open-scoped token cannot read secure zone"};
    return {zone: z};
  }
  function menus(role, z) {
    const list = [];
    list.push({id: "dashboard", title: "대시보드", path: "/dashboard"});
    if (z === "secure" && role === "manager") list.push({id: "inbox", title: "결정 수신함", path: "/inbox", badge: pending().length + pendingRemoteHandoffs(z).length});
    list.push(
      {id: "cases", title: "업무", path: "/work", badge: visibleCases(z).filter(c => !c.archived).length},
      {id: "releases", title: "릴리즈 및 배포", path: "/releases", badge: state.releases.filter(r => (z === "secure" || r.release.zone === "open") && r.release.state !== "released" && r.release.state !== "rolled_back" && !r.archived).length},
      {id: "hub", title: "산출물 위키", path: "/hub"},
      {id: "seats", title: "컴패니언", path: "/companions"},
      {id: "agents", title: "런타임 상태", path: "/agents"},
      {id: "cost", title: "비용 및 승인 품질", path: "/cost"}
    );
    const isMgr = role === "manager";
    return {
      zone: z,
      can_manage: isMgr,
      can_switch_zone: isMgr,
      can_operate: isMgr,
      user_management: isMgr,
      external_login: true,
      remote_work: isMgr,
      remote_pending: isMgr ? pendingRemoteHandoffs(z).length : 0,
      menus: list
    };
  }
  function buildDemoExternalLink(ref, isPR) {
    const [provRaw, rest = ""] = String(ref || "").split(":");
    const prov = provRaw.toLowerCase();
    if (prov === "github" && rest.includes("#")) {
      const [repo, num] = rest.split("#");
      return {
        provider: "github", kind: isPR ? "pr" : "issue", ref,
        label: isPR ? `GitHub PR #${num}` : `GitHub #${num}`,
        url: `https://github.com/${repo}/${isPR ? "pull" : "issues"}/${num}`
      };
    }
    if (prov === "gitlab") {
      const sep = rest.includes("!") ? "!" : "#";
      const [repo, iid] = rest.split(sep);
      return {
        provider: "gitlab", kind: sep === "!" ? "pr" : "issue", ref,
        label: sep === "!" ? `GitLab MR !${iid}` : `GitLab #${iid}`,
        url: `https://gitlab.com/${repo}/-/${sep === "!" ? "merge_requests" : "issues"}/${iid}`
      };
    }
    if (prov === "jira") {
      return {provider: "jira", kind: "issue", ref, label: `Jira ${rest}`, url: `https://jira.example.com/browse/${rest}`};
    }
    return {provider: prov || "external", kind: "tracker", ref, label: ref};
  }
  function linksForIssue(iss) {
    const out = [], seen = new Set();
    const push = (r, isPR) => { if (r && !seen.has(r)) { seen.add(r); out.push(buildDemoExternalLink(r, isPR)); } };
    if (iss.external_ref) push(iss.external_ref, (iss.external_pr_refs || []).includes(iss.external_ref));
    for (const pr of (iss.external_pr_refs || [])) push(pr, true);
    return out;
  }
  function linksForCase(caseId, z) {
    const out = [], seen = new Set();
    for (const iss of byZone(state.issues, z)) {
      const propMatch = state.decisions.some(d => d.case_id === caseId && d.kind === "case_propose" && (d.case_proposal?.issue_ids || []).includes(iss.issue_id));
      if (iss.active_case_id !== caseId && !propMatch) continue;
      for (const lk of linksForIssue(iss)) {
        if (!seen.has(lk.ref)) { seen.add(lk.ref); out.push(lk); }
      }
    }
    for (const pd of state.publishedDocs || []) {
      if (pd.entity_kind === "case" && pd.entity_id === caseId && pd.url && (z === "secure" || pd.zone === "open")) {
        const ref = `${pd.provider}:report:${caseId}:${pd.doc_id || pd.version}`;
        if (!seen.has(ref)) {
          seen.add(ref);
          out.push({provider: pd.provider, kind: "doc", ref, label: `Confluence 보고서 #${pd.doc_id || "1"}`, url: pd.url});
        }
      }
    }
    return out;
  }

  function lastLineOf(s) {
    const lines = String(s || "").trim().split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    return lines.length > 0 ? lines[lines.length - 1] : "";
  }

  function activeRunsFor(z, filterCaseId = "") {
    const cById = Object.fromEntries(state.cases.map(c => [c.case_id, c]));
    return state.agents
      .filter(a => {
        if (!a.active_case_id) return false;
        if (filterCaseId && a.active_case_id !== filterCaseId) return false;
        const c = cById[a.active_case_id];
        const visZone = (!c || c.zone === "secure" || a.zone === "secure") ? "secure" : "open";
        return z === "secure" || visZone === "open";
      })
      .map(a => {
        const c = cById[a.active_case_id];
        const visZone = (!c || c.zone === "secure" || a.zone === "secure") ? "secure" : "open";
        const latest = String(a.live_output || "").trim();
        return {
          run_id: `run_${a.active_case_id}_${a.delegate}`,
          case_id: a.active_case_id,
          task_id: a.live_task_id || (c && (c.state === "investigating" || c.state === "at_risk") ? "uphill_consult" : "t1_impl"),
          seat_id: a.live_seat_id || (state.seats.find(s => s.delegate === a.delegate && s.zone === a.zone)?.seat_id) || "orders-api",
          delegate: a.delegate,
          zone: visZone,
          mode: c && (c.state === "investigating" || c.state === "at_risk") ? "investigate" : "execute",
          request_summary: String(a.live_request_summary || c?.goal || "").trim(),
          request_prompt: String(a.live_request_prompt || a.live_request_summary || c?.goal || "").trim(),
          output_headline: lastLineOf(latest),
          latest_output: latest
        };
      });
  }

  function latestOutputsByDelegate(z) {
    const out = {};
    for (const c of visibleCases(z)) {
      const list = (state.caseOutputs?.[c.case_id] || []).filter(ro => z === "secure" || (c.zone === "open" && ro.zone === "open"));
      for (const ro of list) {
        const key = `${ro.zone}:${ro.delegate}`;
        if (!out[key] || ro.created_at >= out[key].created_at) out[key] = ro;
        if (z === "secure" && (!out[ro.delegate] || ro.created_at >= out[ro.delegate].created_at)) out[ro.delegate] = ro;
      }
    }
    return out;
  }

  function canArchiveCase(c, runs) {
    return c.aborted || c.interrupted || c.state === "verified" || c.state === "closed" ||
      (c.state === "at_risk" && !c.assigned_seat && runs.length === 0);
  }

  function casesFor(z) {
    return visibleCases(z).map(c => {
      const decisions = {};
      for (const d of state.decisions) {
        if (d.case_id !== c.case_id) continue;
        if (z === "open" && d.zone !== "open") continue;
        decisions[d.decision_id] = d;
      }
      const dag_nodes = (c.dag_nodes || []).filter(n => z === "secure" || n.zone === "open");
      const doc_refs = (state.docRefs || []).filter(r => r.case_id === c.case_id && (z === "secure" || (r.origin_zone === "open" && !r.decision_id)));
      const published_docs = (state.publishedDocs || []).filter(p => p.entity_kind === "case" && p.entity_id === c.case_id && (z === "secure" || p.zone === "open"));
      const isClosed = c.state === "verified" || c.state === "closed";
      const can_export_retro = z === "secure" && isClosed && state.settings.vaults.some(v => c.zone === "open" || v.zone === "secure");
      const can_publish_wiki = z === "secure" && isClosed && state.settings.integrations.some(i => i.provider === "confluence" && (c.zone === "open" || i.zone === "secure"));
      const pact_id = c.pact_id || "";
      const pact_ratified = Boolean(z === "secure" && c.pact_ratified && !isClosed);
      let ratify_decision_id = "";
      let ratifyApproved = false;
      if (z === "secure" && pact_id) {
        for (const d of state.decisions) {
          if (d.case_id === c.case_id && d.kind === "pact_ratify" && (!d.ref_id || d.ref_id === pact_id)) {
            ratify_decision_id = d.decision_id;
            if (d.resolved && d.selected_option === "approve_pact") ratifyApproved = true;
          }
        }
      }
      const can_ratify_pact = Boolean(z === "secure" && pact_id && !pact_ratified && !isClosed && (ratifyApproved || c.loop1_auto));
      const steering_notes = z === "secure" ? (state.caseSteering[c.case_id] || []) : [];
      const active_runs = activeRunsFor(z, c.case_id);
      const recent_outputs = (state.caseOutputs?.[c.case_id] || []).filter(ro => z === "secure" || (c.zone === "open" && ro.zone === "open"));
      const steps = Array.isArray(c.steps) ? c.steps : (
        c.state === "verified" || c.state === "closed"
          ? [{step_id: "step_1", title: "원인 파악 및 변경 범위 점검", status: "done"}, {step_id: "step_2", title: "코드 구현 및 테스트 통과", status: "done"}]
          : (recent_outputs.length > 0 || active_runs.length > 0
            ? [{step_id: "step_1", title: "연결 이슈 및 호출 경로 점검", status: "done"}, {step_id: "step_2", title: "최소 변경 패치 작성 및 검증", status: "in_progress"}, {step_id: "step_3", title: "통합 브랜치 반영", status: "pending"}]
            : [])
      );
      return {
        ...c, archived: Boolean(c.archived), can_archive: Boolean(canArchiveCase(c, active_runs)), pact_id, pact_ratified, can_ratify_pact, ratify_decision_id,
        decisions, dag_nodes, doc_refs, published_docs, steering_notes, active_runs, recent_outputs, steps,
        can_export_retro, can_publish_wiki,
        external_links: linksForCase(c.case_id, z)
      };
    });
  }

  function squadMatrixFor(z) {
    const visibleSts = byZone(state.seats, z);
    const visibleAgs = byZone(state.agents, z);
    const agByKey = Object.fromEntries(visibleAgs.map(a => [a.zone + ":" + a.delegate, a]));
    const routines = (state.schedulerRoutines || []).filter(rt => z === "secure" || rt.zone === "open");
    const teamMap = new Map();
    for (const s of visibleSts) {
      const ag = agByKey[s.zone + ":" + s.delegate];
      const seatRts = routines.filter(rt => rt.seat_id === s.seat_id && rt.enabled !== false);
      const runningRts = seatRts.filter(rt => rt.last_status === "running").length;
      const nextAt = seatRts.map(rt => rt.next_run_at || "").filter(Boolean).sort()[0] || "";
      teamMap.set(s.seat_id, {
        seat_id: s.seat_id, archetype_id: s.archetype_id, delegate: s.delegate,
        model: s.model || "", zone: s.zone, agent_state: ag?.state || "idle",
        active_routines: seatRts.length, running_routines: runningRts, next_routine_at: nextAt
      });
    }
    const squads = casesFor(z).filter(c => !c.archived).map(c => {
      const cells = {};
      const taskNodes = (c.dag_nodes || []).filter(n => n.kind === "task");
      if (taskNodes.length > 0) {
        for (const tn of taskNodes) {
          const parts = String(tn.sub || "").split(/\s*\/\s*/).map(s => s.trim());
          const seatId = parts[0] || "unassigned", del = parts[1] || "";
          if (!teamMap.has(seatId)) {
            const ag = agByKey[tn.zone + ":" + del];
            teamMap.set(seatId, {
              seat_id: seatId, archetype_id: "pending", delegate: del,
              model: "", zone: tn.zone, agent_state: ag?.state || "pending_seat"
            });
          }
          const gt = (c.gate_tasks || []).find(g => g.task_id === tn.id);
          const lockDep = (tn.depends_on || []).find(d => d.startsWith("decision:"));
          const lockId = tn.status === "blocked" && lockDep ? lockDep.slice(9) : "";
          (cells[seatId] ||= []).push({
            task_id: tn.id, delegate: del, status: tn.status,
            verifier_delegate: gt?.verifier_delegate || "", lock_decision_id: lockId
          });
        }
      } else {
        for (const tm of teamMap.values()) {
          const ag = agByKey[tm.zone + ":" + tm.delegate];
          if (ag?.active_case_id === c.case_id) {
            (cells[tm.seat_id] ||= []).push({task_id: "uphill_consult", delegate: tm.delegate, status: "running"});
          }
        }
      }
      return {
        case_id: c.case_id, goal: c.goal, state: c.state, zone: c.zone,
        gates_passed: c.gates_passed, gates_total: c.gates_total, cells
      };
    });
    const teams = [...teamMap.values()].sort((a, b) => a.seat_id.localeCompare(b.seat_id));
    return {teams, squads};
  }

  function companionWorkloadsFor(z) {
    const visibleSts = byZone(state.seats, z);
    const visibleAgs = byZone(state.agents, z);
    const agByKey = Object.fromEntries(visibleAgs.map(a => [a.zone + ":" + a.delegate, a]));
    const visCases = casesFor(z).filter(c => !c.archived);
    const visRoutines = (state.schedulerRoutines || []).filter(rt => z === "secure" || rt.zone === "open");

    return visibleSts.map((s, idx) => {
      const ag = agByKey[s.zone + ":" + s.delegate];
      const seatRts = visRoutines.filter(rt => rt.seat_id === s.seat_id);
      const current_work = [];
      const upcoming_work = [];
      const recent_work = [];

      if (ag?.active_case_id) {
        const activeC = visCases.find(c => c.case_id === ag.active_case_id);
        current_work.push({
          kind: "case",
          id: ag.active_case_id,
          title: activeC?.goal || ag.active_case_id,
          status: "running",
          at: "2026-12-24T13:15:00Z"
        });
      }
      for (const c of visCases) {
        if (c.case_id === ag?.active_case_id) continue;
        const assigned = c.assigned_seat === s.seat_id || (idx === 0 && c.zone === s.zone);
        if (!assigned) continue;
        if (c.state === "verified" || c.state === "closed" || c.released) {
          recent_work.push({kind: "case", id: c.case_id, title: c.goal || c.case_id, status: "done", at: "2026-12-24T11:40:00Z"});
        } else {
          upcoming_work.push({kind: "case", id: c.case_id, title: c.goal || c.case_id, status: "queued", at: "2026-12-24T14:00:00Z"});
        }
      }
      for (const rt of seatRts) {
        if (rt.enabled !== false) {
          upcoming_work.push({
            kind: "routine",
            id: rt.id,
            title: rt.title,
            status: "queued",
            schedule: rt.schedule || "24h",
            at: rt.next_run_at || "2026-12-25T09:00:00Z"
          });
        }
        if (rt.last_run_at) {
          recent_work.push({
            kind: "routine",
            id: rt.id,
            title: rt.title,
            status: rt.last_status === "error" ? "error" : "done",
            schedule: rt.schedule || "24h",
            at: rt.last_run_at
          });
        }
      }
      // Ensure demo showcases card decks (>= 2 items) on primary seats
      if (idx === 0 && upcoming_work.length < 3) {
        upcoming_work.push(
          {kind: "case", id: "CASE-DEMO-104", title: "결제 웹훅 재시도 지수 백오프 및 멱등키 검증", status: "queued", at: "2026-12-24T15:00:00Z"},
          {kind: "routine", id: "rt_dep_audit", title: "의존성 CVE 취약점 일일 점검", status: "queued", schedule: "0 9 * * *", at: "2026-12-25T09:00:00Z"}
        );
      }
      if (idx === 0 && recent_work.length < 3) {
        recent_work.push(
          {kind: "case", id: "CASE-DEMO-101", title: "주문 취소 트랜잭션 타임아웃 복구", status: "done", at: "2026-12-24T10:20:00Z"},
          {kind: "case", id: "CASE-DEMO-102", title: "장바구니 동시성 락 경합 완화", status: "done", at: "2026-12-23T18:10:00Z"}
        );
      }
      const status = current_work.length > 0 ? "running" : (upcoming_work.length > 0 ? "scheduled" : "idle");
      return {
        seat_id: s.seat_id, display_name: s.display_name,
        archetype_id: s.archetype_id || "",
        responsibility: s.responsibility || "",
        delegate: s.delegate,
        model: s.model || "",
        zone: s.zone,
        status,
        cases_count_24h: Math.max(1, recent_work.filter(w => w.kind === "case").length),
        routines_count_24h: recent_work.filter(w => w.kind === "routine").length + (seatRts.length > 0 ? 1 : 0),
        active_minutes_24h: current_work.length > 0 ? 42 : 18,
        cases_count_7d: Math.max(3, recent_work.filter(w => w.kind === "case").length + 3),
        routines_count_7d: seatRts.length * 4 + 2,
        active_minutes_7d: current_work.length > 0 ? 215 : 95,
        current_work,
        upcoming_work,
        recent_work
      };
    }).sort((a, b) => String(a.seat_id || "").localeCompare(String(b.seat_id || "")));
  }

  function usageFor(z) {
    const allSeats = [
      {seat_id: "orders-api", zone: "secure", runs_total: 9, tokens_used: 48200, retry_waste_tokens: 4100, gates_passed: 7, gates_total: 8, first_pass_gates: 7, first_pass_gate_rate: 0.875, duration_ms: 192000},
      {seat_id: "platform-architect", zone: "secure", runs_total: 5, tokens_used: 29400, retry_waste_tokens: 0, gates_passed: 5, gates_total: 5, first_pass_gates: 5, first_pass_gate_rate: 1.0, duration_ms: 118000},
      {seat_id: "payments-api", zone: "secure", runs_total: 4, tokens_used: 21800, retry_waste_tokens: 3600, gates_passed: 3, gates_total: 4, first_pass_gates: 3, first_pass_gate_rate: 0.75, duration_ms: 94000},
      {seat_id: "saas-researcher", zone: "open", runs_total: 4, tokens_used: 16500, retry_waste_tokens: 1200, gates_passed: 3, gates_total: 3, first_pass_gates: 3, first_pass_gate_rate: 1.0, duration_ms: 68000}
    ].filter(s => z === "secure" || s.zone === "open");

    const allDels = z === "open"
      ? [{delegate: "agy", model_family: "google-gemini", runs_total: 4, tokens_used: 16500, retry_waste_tokens: 1200, gates_passed: 3, gates_total: 3, first_pass_gates: 3, first_pass_gate_rate: 1.0, duration_ms: 68000}]
      : [
          {delegate: "codex", model_family: "openai-gpt", runs_total: 9, tokens_used: 48200, retry_waste_tokens: 4100, gates_passed: 7, gates_total: 8, first_pass_gates: 7, first_pass_gate_rate: 0.875, duration_ms: 192000},
          {delegate: "claude", model_family: "anthropic-claude", runs_total: 5, tokens_used: 29400, retry_waste_tokens: 0, gates_passed: 5, gates_total: 5, first_pass_gates: 5, first_pass_gate_rate: 1.0, duration_ms: 118000},
          {delegate: "magi", model_family: "magi-council", runs_total: 4, tokens_used: 21800, retry_waste_tokens: 3600, gates_passed: 3, gates_total: 4, first_pass_gates: 3, first_pass_gate_rate: 0.75, duration_ms: 94000},
          {delegate: "opencode", model_family: "opencode-multi", runs_total: 3, tokens_used: 14200, retry_waste_tokens: 0, gates_passed: 3, gates_total: 3, first_pass_gates: 3, first_pass_gate_rate: 1.0, duration_ms: 52000},
          {delegate: "agy", model_family: "google-gemini", runs_total: 4, tokens_used: 16500, retry_waste_tokens: 1200, gates_passed: 3, gates_total: 3, first_pass_gates: 3, first_pass_gate_rate: 1.0, duration_ms: 68000}
        ];

    const by_case = visibleCases(z).map(c => ({
      case_id: c.case_id,
      zone: c.zone,
      state: c.state,
      tokens_used: c.zone === "open" ? 16500 : 24800,
      retry_waste_tokens: c.state === "at_risk" ? 4100 : 800,
      spent_minutes: c.appetite?.spent_minutes || 0,
      max_minutes: c.appetite?.max_minutes || 45,
      spent_cost_usd: c.appetite?.spent_cost_usd || 0.35,
      max_cost_usd: c.appetite?.max_cost_usd || 2.0,
      gates_passed: c.gates_passed || 0,
      gates_total: c.gates_total || 0,
      first_pass_gate_rate: (c.gates_total || 0) > 0 ? Math.min(1, (c.gates_passed || 0) / c.gates_total) : 1.0
    }));

    const total_tokens = allSeats.reduce((s, r) => s + r.tokens_used, 0);
    const total_retry_waste_tokens = allSeats.reduce((s, r) => s + r.retry_waste_tokens, 0);
    const total_spent_cost_usd = Number(by_case.reduce((s, r) => s + r.spent_cost_usd, 0).toFixed(2));
    const resolvedCount = z === "secure" ? state.decisions.filter(d => d.resolved).length + 4 : 0;
    return {
      zone: z,
      total_tokens,
      total_retry_waste_tokens,
      total_spent_cost_usd,
      first_pass_gate_rate: z === "open" ? 1.0 : 0.9,
      by_seat: allSeats,
      by_delegate: allDels,
      by_case,
      approval_quality: {
        total_resolved: resolvedCount,
        high_risk_fast_approvals: 0,
        recommendation_accept_rate: resolvedCount > 0 ? 0.75 : 0,
        post_approval_incident_rate: 0,
        rubber_stamp_warning: false
      }
    };
  }

  function doctorReport() {
    const tier = state.settings.deployment_tier || "hybrid-zones";
    const violations = [];
    if ((tier === "airgapped" || tier === "vpc-private") && state.cases.some(c => c.zone === "open")) {
      violations.push(`open 구역 케이스가 존재하여 ${tier} 등급 규칙과 충돌합니다.`);
    }
    return {
      deployment_tier: tier,
      tier_mode: "declared",
      tier_passed: violations.length === 0,
      tier_violations: violations,
      sandbox: {
        os: "darwin",
        tool: "sandbox-exec",
        binary_path: "/usr/bin/sandbox-exec",
        available: true,
        disabled_by_env: false,
        passed: true,
        detail: "커널 격리 도구 사용 가능 (/usr/bin/sandbox-exec)"
      },
      delegates: [
        {delegate: "magi", version: "magi v0.9.4", model_family: "magi-council", healthy: true},
        {delegate: "agy", version: "agy 2.1.0", model_family: "google-gemini", healthy: true},
        {delegate: "claude", version: "claude-code 1.0.28", model_family: "anthropic-claude", healthy: true},
        {delegate: "codex", version: "codex-cli 0.42.0", model_family: "openai-gpt", healthy: true},
        {delegate: "opencode", version: "opencode v2.2.7", model_family: "opencode-multi", healthy: true}
      ],
      vaults: state.settings.vaults.map(v => ({name: v.name, zone: v.zone, accessible: true, detail: "정상 접근 가능"})),
      connectors: state.settings.integrations.map(i => ({
        name: i.name, provider: i.provider, zone: i.zone,
        target: i.repo || i.project || i.app || i.api_base_url || "configured"
      })),
      overall_passed: violations.length === 0,
      checked_at: new Date().toISOString()
    };
  }

  // ---- Fake unified event stream (WebSocket) — mirrors internal/adapter/web/stream.go ----
  const sockets = new Set();
  const streamSeq = {};
  const tickets = {};
  function issueTicket(role, z) {
    const t = "tk_demo_" + Math.random().toString(16).slice(2, 14);
    tickets[t] = {role, zone: z, exp: Date.now() + 30000};
    return json(200, {ticket: t, zone: z, expires_at: new Date(Date.now() + 30000).toISOString()});
  }
  function broadcast(env) {
    if (!env || !env.type) return;
    const stream = env.case_id ? "case:" + env.case_id : "global:" + (env.zone || "secure");
    const seq = streamSeq[stream] = (streamSeq[stream] || 0) + 1;
    const frame = {stream, seq, ts: new Date().toISOString(), ...env};
    for (const sock of sockets) {
      if (sock.zone === "open" && (frame.zone !== "open" || /^(decision|pact)\./.test(frame.type))) continue;
      sock._deliver(frame);
    }
  }
  const RealWebSocket = window.WebSocket;
  class FakeNervSocket {
    constructor(url) {
      const u = new URL(url, location.href);
      const t = tickets[u.searchParams.get("ticket") || ""];
      delete tickets[u.searchParams.get("ticket") || ""];
      this.readyState = 0; this.url = url;
      this.onopen = this.onmessage = this.onclose = this.onerror = null;
      setTimeout(() => {
        if (!t || Date.now() > t.exp) { this.readyState = 3; this.onerror?.({}); this.onclose?.({code: 1008}); return; }
        this.zone = t.zone; this.readyState = 1; sockets.add(this); this.onopen?.({});
      }, 0);
    }
    send(msg) {
      let m; try { m = JSON.parse(msg); } catch { return; }
      if (m.op === "resume") this._deliver({type: "stream.ready", zone: this.zone, cursors: {...streamSeq}});
    }
    _deliver(frame) {
      if (this.readyState !== 1) return;
      setTimeout(() => this.onmessage?.({data: JSON.stringify(frame)}), 0);
    }
    close() {
      if (this.readyState === 3) return;
      this.readyState = 3; sockets.delete(this);
      setTimeout(() => this.onclose?.({code: 1000}), 0);
    }
  }
  window.WebSocket = function (url, protocols) {
    const path = new URL(url, location.href).pathname;
    if (path === BASE + "/api/stream" || path === "/api/stream") return new FakeNervSocket(url);
    return new RealWebSocket(url, protocols);
  };

  function tick() {
    if (!state) return null;
    const c21 = state.cases.find(c => c.case_id === "CASE-21");
    if (c21 && c21.state !== "closed") {
      if (c21.state === "cell_running") {
        c21.state = "gate_checking";
        broadcast({type: "hill.moved", case_id: c21.case_id, zone: c21.zone, data: {from: "cell_running", to: "gate_checking"}});
        return "CASE-21";
      }
      if (c21.state === "gate_checking") {
        const done = c21.gates_passed + 1 >= c21.gates_total;
        c21.gates_passed = Math.min(c21.gates_total, c21.gates_passed + 1);
        broadcast({type: "gate.evaluated", case_id: c21.case_id, zone: c21.zone, data: {scope: "task", passed: true}});
        const to = done ? "verified" : "cell_running";
        c21.state = to;
        broadcast({type: "hill.moved", case_id: c21.case_id, zone: c21.zone, data: {from: "gate_checking", to}});
        return "CASE-21";
      }
      if (c21.state === "verified") {
        c21.state = "closed";
        broadcast({type: "case.closed", case_id: c21.case_id, zone: c21.zone, data: {resolution: "verified"}});
        return "CASE-21";
      }
    }
    const c09 = state.cases.find(c => c.case_id === "CASE-09");
    if (c09 && c09.state === "integrating" && !state.agents.some(a => a.active_case_id === "CASE-09")) {
      c09.gates_passed = c09.gates_total; c09.state = "verified";
      broadcast({type: "gate.evaluated", case_id: c09.case_id, zone: c09.zone, data: {scope: "integration", passed: true}});
      broadcast({type: "hill.moved", case_id: c09.case_id, zone: c09.zone, data: {from: "integrating", to: "verified"}});
      return "CASE-09";
    }
    const agy = state.agents.find(a => a.delegate === "agy");
    if (agy && agy.state !== "healthy") {
      agy.state = "healthy"; delete agy.last_error; delete agy.recovery_hint;
      broadcast({type: "delegate.status_changed", zone: agy.zone, data: {delegate: "agy", state: "healthy"}});
      return "agy";
    }
    if (state.agents.length > 0) {
      const first = state.agents[0];
      broadcast({type: "delegate.status_changed", zone: first.zone || "secure", data: {delegate: first.delegate, state: first.state || "healthy"}});
      return first.delegate || "heartbeat";
    }
    return null;
  }
  window.__nervDemoTick = tick;
  ready.then(() => setInterval(tick, 12000));

  function syncCaseDagAfterDecision(c, decisionId, approved) {
    if (!c?.dag_nodes) return;
    const target = "decision:" + decisionId;
    for (const n of c.dag_nodes) {
      if (n.id === target) n.status = approved ? "passed" : "failed";
    }
    const statusById = Object.fromEntries(c.dag_nodes.map(n => [n.id, n.status]));
    for (const n of c.dag_nodes) {
      if (n.kind !== "task" || n.status === "passed" || n.status === "failed") continue;
      const deps = n.depends_on || [];
      const blocked = deps.some(d => d.startsWith("decision:") && statusById[d] !== "passed");
      n.status = blocked ? "blocked" : (c.state === "cell_running" ? "running" : "pending");
    }
  }

  function assigneesForDecision(d) {
    const out = [];
    const push = s => { if (s && !out.includes(s)) out.push(s); };
    if (d.declassify?.producer_seat) push(d.declassify.producer_seat);
    const c = state.cases.find(x => x.case_id === d.case_id);
    for (const n of c?.dag_nodes || []) {
      if (n.kind === "task" && n.sub) push(n.sub.split(/\s*\/\s*/)[0].trim());
    }
    for (const s of state.seats) push(s.seat_id);
    if (out.length === 0) push("coordinator");
    return out;
  }

  function askDecision(body) {
    const q = String(body.question || "").trim();
    if (!q) return json(400, {error: "질문 내용을 입력하세요"});
    const card = pending().find(d => d.decision_id === body.decision_id && d.case_id === body.case_id);
    if (!card) return json(404, {error: "대기 중인 결정을 찾을 수 없습니다"});
    const assignees = assigneesForDecision(card);
    const seatId = String(body.target_seat || "").trim() || assignees[0];
    const sessId = String(body.session_id || "default").trim() || "default";
    const seatObj = state.seats.find(s => s.seat_id === seatId);
    const del = seatObj?.delegate || "claude";
    let answer;
    if (card.kind === "declassify") {
      answer = `**민감 항목 제거 완료**: 원본 사내 명세의 내부 테이블명, 원가율, 임계치는 모두 제거했습니다.\n\n- **검증 통과**: 스캐너 4종 규칙을 통과한 고객 노출 기능 3가지만 남겼습니다.\n- **보류 영향**: 반려 시 \`t3_landing_copy\` 작업은 대기 상태로 유지됩니다.`;
    } else if (card.kind === "pact_ratify") {
      answer = `[${seatId} 답변] 공개 REST 스키마와 DB 마이그레이션 없이 단건 루프 조회만 500건 청크 IN 배치 쿼리로 치환합니다. 카나리 지표 이상 시 단일 커밋 git revert로 즉시 이전 상태로 복구됩니다.`;
    } else {
      answer = `[${seatId} 답변] 새로 배치되는 전담 에이전트는 open 구역 전용이라 사내 저장소와 secure 허브에 접근할 수 없으며, 승인된 .public 요약본과 외부 공개 자료만 읽습니다.`;
    }
    const list = (state.inquiries[card.decision_id] ||= []);
    const inq = {
      inquiry_id: `inq_${card.decision_id}_${list.length + 1}`,
      case_id: card.case_id,
      decision_id: card.decision_id,
      target_seat: seatId,
      session_id: sessId,
      delegate: del,
      question: q,
      answer,
      source: "delegate_consult",
      asked_at: new Date().toISOString()
    };
    list.push(inq);
    broadcast({type: "decision.inquired", case_id: card.case_id, zone: "secure", data: {decision_id: card.decision_id, inquiry_id: inq.inquiry_id}});
    return json(200, {inquiry: inq});
  }

  function inspectEvidence(body) {
    const items = pending();
    const card = items.find(d => d.decision_id === body.decision_id && d.case_id === body.case_id);
    if (!card) return json(400, {error: "decision not found in inbox"});
    const tok = "evtok_demo_" + Math.random().toString(16).slice(2, 14);
    state.evidenceTokens[tok] = {case_id: card.case_id, decision_id: card.decision_id, consumed: false};
    return json(200, {
      evidence_token: tok,
      case_id: card.case_id,
      decision_id: card.decision_id,
      kind: card.kind,
      risk_tier: card.risk_tier,
      tried_and_evidence: card.tried_and_evidence || [],
      issued_at: new Date().toISOString()
    });
  }

  function resolveDecision(body) {
    const items = pending(), snap = snapshot(items);
    if (body.snapshot_token !== snap)
      return json(409, {error: "inbox queue shifted since snapshot; refresh before resolving", snapshot_token: snap});
    const card = items.find(d => d.decision_id === body.decision_id && d.case_id === body.case_id);
    if (!card) return json(409, {error: "decision is no longer in the inbox"});
    const opt = String(body.option || "");
    const isCustomDirective = opt === "custom_directive" && card.kind !== "declassify";
    if (isCustomDirective && !String(body.directive || "").trim())
      return json(400, {error: "실행 지침을 입력하세요."});
    if (!isCustomDirective && !card.options.some(o => o.option_id === opt) && !card.system_actions.includes(opt))
      return json(400, {error: `unknown option "${opt}" for decision "${card.decision_id}"`});
    const allow = Array.isArray(card.approve_options) && card.approve_options.length > 0 ? card.approve_options : null;
    const isApproval = !isCustomDirective && opt !== "defer" && opt !== "abort_case" && (allow ? allow.includes(opt) : !opt.startsWith("reject_"));
    if (card.risk_tier === "high" && isApproval && !card.resolved) {
      const tok = String(body.evidence_token || "").trim();
      const rec = state.evidenceTokens[tok];
      if (!rec || rec.consumed || rec.case_id !== card.case_id || rec.decision_id !== card.decision_id)
        return json(400, {error: "high-risk decision approval requires a valid server-issued one-time evidence_token"});
      rec.consumed = true;
    }
    const c = state.cases.find(x => x.case_id === card.case_id);
    let published = false;
    if (opt !== "defer") {
      card.resolved = true;
      card.selected_option = opt;
      if (opt === "custom_directive" && c) {
        const targetSeat = String(body.seat_id || "").trim();
        const targetSess = String(body.session_id || "").trim();
        const dirText = String(body.directive || "").trim();
        if (targetSeat) c.assigned_seat = targetSeat;
        if (targetSess) c.assigned_session = targetSess;
        if (c.state === "blocked_on_decision") c.state = "investigating";
        if (dirText) {
          c.steering_notes = c.steering_notes || [];
          c.steering_notes.push({
            steer_id: "st_" + Date.now(),
            action: "nudge",
            seat_id: targetSeat || c.assigned_seat || "",
            session_id: targetSess || c.assigned_session || "",
            directive: dirText,
            created_at: new Date().toISOString()
          });
        }
      }
      const approved = (card.approve_options || []).includes(opt);
      if (opt === "abort_case") {
        c.aborted = true;
        c.state = "closed";
        if (card.kind === "case_propose") c.dismissed_proposal = true;
        for (const n of (c.dag_nodes || [])) {
          if (n.kind === "task" && n.status !== "passed" && n.status !== "failed") n.status = "cancelled";
        }
      }
      else if (card.kind === "case_propose") {
        const propIds = card.case_proposal?.issue_ids || [];
        if (opt === "admit_case" || opt === "custom_directive") {
          if (c) {
            c.state = "investigating";
            const ov = body.proposal_override && typeof body.proposal_override === "object" ? body.proposal_override : null;
            if (ov) {
              if (String(ov.goal || "").trim()) c.goal = String(ov.goal).trim();
              if (ov.details !== undefined) c.details = String(ov.details || "").trim();
              if (String(ov.assigned_seat || "").trim()) c.assigned_seat = String(ov.assigned_seat).trim();
              if (Number(ov.max_minutes) > 0) {
                c.appetite = c.appetite || {max_minutes: 45, spent_minutes: 0, max_cost_usd: 2.0, spent_cost_usd: 0};
                c.appetite.max_minutes = Number(ov.max_minutes);
              }
              if (String(ov.workspace_id || "").trim()) c.workspace_id = String(ov.workspace_id).trim();
              if (String(ov.project_id || "").trim()) c.project_id = String(ov.project_id).trim();
              if (String(ov.target_branch || "").trim()) c.target_branch = String(ov.target_branch).trim();
              const ovRel = String(ov.target_release_id || "").trim();
              if (ovRel) {
                c.target_release_id = ovRel;
                const relRow = state.releases.find(r => r.release.release_id === ovRel && r.release.state !== "released" && r.release.state !== "rolled_back");
                if (relRow) {
                  relRow.release.included_cases = relRow.release.included_cases || [];
                  if (!relRow.release.included_cases.includes(c.case_id)) relRow.release.included_cases.push(c.case_id);
                  if (!String(ov.target_branch || "").trim() && relRow.release.release_branch) {
                    c.target_branch = relRow.release.release_branch;
                  }
                }
              }
              if (ov.auto_merge_on_verify !== undefined) {
                c.auto_merge_on_verify = Boolean(ov.auto_merge_on_verify && c.target_release_id);
              }
            }
          }
          for (const iid of propIds) {
            const iss = state.issues.find(i => i.issue_id === iid);
            if (iss) { iss.active_case_id = card.case_id; if (iss.status === "open" || iss.status === "triaged") iss.status = "in_case"; }
          }
        } else if (opt.startsWith("merge_case:")) {
          const targetCid = opt.slice("merge_case:".length).trim();
          for (const iid of propIds) {
            const iss = state.issues.find(i => i.issue_id === iid);
            if (iss) { iss.active_case_id = targetCid; if (iss.status === "open" || iss.status === "triaged") iss.status = "in_case"; }
          }
          if (c) { c.aborted = true; c.state = "closed"; c.dismissed_proposal = true; }
        } else if (opt === "close_wontfix") {
          for (const iid of propIds) {
            const iss = state.issues.find(i => i.issue_id === iid);
            if (iss) { iss.status = "wontfix"; iss.resolution_kind = "not_needed"; iss.resolution_note = "결정 수신함에서 케이스 불필요로 종결 처리함"; iss.closed_by_seat = "manager"; }
          }
          if (c) { c.aborted = true; c.state = "closed"; c.dismissed_proposal = true; }
        }
      }
      else if (card.kind === "pact_ratify") {
        c.state = opt === "approve_pact" ? (c.custom_pact ? "crest_review" : "cell_running") : "investigating";
      }
      else if (card.kind === "declassify" && opt === "approve_public") {
        const spec = card.declassify || {};
        const srcUri = spec.source_uri || "specs/team-plan-features@v1";
        const baseUri = String(spec.target_public_uri || (srcUri.replace(/@v\d+$/, "") + ".public")).replace(/@v\d+(?=\.public$|$)/, "");
        const pubBody = spec.public_payload || PUBLIC_SUMMARY;
        state.artifacts.push({
          artifact_uri: baseUri, version: 1, title: `${baseUri} (.public)`,
          origin_zone: "open", producer_seat: spec.producer_seat || "product-designer",
          source_case_id: card.case_id, tainted: false, stale: false,
          sha256: digest(pubBody), content: pubBody,
          declassified_from_uri: srcUri, derived_from: []
        });
        published = true;
      } else if (card.kind === "provision_seat" && opt === "approve_seat") {
        state.seats.push({seat_id: "b2b-marketer", archetype_id: "growth-marketer", zone: "open", delegate: "agy", model: "gemini-public",
          endpoint_profile: "public-gemini", allowed_namespaces: ["marketing/team-plan/**"]});
      } else if (card.kind === "deploy_approve" && card.ref_id) {
        const relRow = state.releases.find(r => r.release.release_id === card.ref_id);
        if (relRow) recomputeDemoReleaseReadiness(relRow);
      } else if (card.kind === "milestone_waive") {
        const [relId] = String(card.ref_id || "").split(":");
        const relRow = state.releases.find(r => r.release.release_id === relId);
        if (relRow) recomputeDemoReleaseReadiness(relRow);
      }
      if (c) syncCaseDagAfterDecision(c, card.decision_id, approved);
      broadcast({type: "decision.resolved", case_id: card.case_id, zone: "secure", data: {decision_id: card.decision_id, selected_option: opt}});
      if (published) broadcast({type: "artifact.published", zone: "open", data: {artifact_uri: card.declassify?.target_public_uri || "specs/team-plan-features.public", version: 1, origin_zone: "open"}});
    }
    const res = {resolved: true, published, decision_id: card.decision_id};
    if (published) res.published_uri = card.declassify.target_public_uri;
    return json(200, res);
  }

  function pruneDossier(seatId, entryId, z) {
    const dos = state.dossiers[seatId];
    if (!dos || (z === "open" && dos.zone !== "open")) return json(404, {error: "dossier not found"});
    const before = (dos.standing_corrections?.length || 0) + (dos.semantic_principles?.length || 0);
    dos.standing_corrections = (dos.standing_corrections || []).filter(e => e.id !== entryId);
    dos.semantic_principles = (dos.semantic_principles || []).filter(e => e.id !== entryId);
    const after = dos.standing_corrections.length + dos.semantic_principles.length;
    if (before === after) return json(404, {error: "entry_id not found in dossier"});
    broadcast({type: "dossier.pruned", zone: dos.zone || z, data: {seat_id: seatId}});
    return json(200, {pruned: true, seat_id: seatId, removed_id: entryId});
  }

  function buildDemoWasmIssuesMap() {
    const map = {};
    for (const iss of (state.issues || [])) {
      if (iss && iss.issue_id) map[iss.issue_id] = iss;
    }
    return map;
  }
  function buildDemoWasmDecisionsMap() {
    const map = {};
    for (const d of (state.decisions || [])) {
      if (!d || !d.decision_id || !d.resolved) continue;
      map[d.decision_id] = {
        decision_id: d.decision_id,
        kind: d.kind,
        ref_id: d.ref_id || "",
        target_sha256: d.target_sha256 || "",
        selected_option: d.selected_option || "",
        resolved: Boolean(d.resolved),
        consumed_by_deploy: Boolean(d.consumed_by_deploy),
      };
    }
    return map;
  }

  function recomputeDemoReleaseReadiness(row) {
    const r = row.release;
    const schedule = r.test_schedule || [];
    const passed = schedule.filter(m => m.status === "passed" || m.status === "waived").length;
    const wasmRep = wasmEvaluateReleaseReadiness(r, buildDemoWasmIssuesMap(), buildDemoWasmDecisionsMap());
    let blockers;
    if (wasmRep) {
      blockers = Array.isArray(wasmRep.blockers) ? wasmRep.blockers : [];
      row.readiness = {
        ready: Boolean(wasmRep.ready),
        milestones_passed: Number(wasmRep.milestones_passed) || 0,
        milestones_total: Number(wasmRep.milestones_total) || schedule.length,
        blockers,
        engine: "go-wasm",
      };
    } else {
      blockers = [];
      for (const m of schedule) {
        if (m.status !== "passed" && m.status !== "waived") {
          blockers.push(`테스트 일정 미통과: ${m.title} (${m.status}, 담당: ${m.owner_seat}, 예정: ${m.planned_date})`);
        }
      }
      const env = r.deployment?.environment || "production";
      if (env === "production") {
        const approvedDeploy = state.decisions.find(d =>
          d.kind === "deploy_approve" && d.ref_id === r.release_id && d.resolved && d.selected_option === "approve_deploy" && !d.consumed_by_deploy
        );
        if (!approvedDeploy) {
          blockers.push("관리자 운영 배포 결정(deploy_approve -> approve_deploy, 대상 Release 일치 및 미사용) 미승인");
        }
      }
      row.readiness = {
        ready: blockers.length === 0,
        milestones_passed: passed,
        milestones_total: schedule.length,
        blockers
      };
    }
    const env = r.deployment?.environment || "production";
    const stageIds = Array.isArray(r.stages) && r.stages.length > 0 ? r.stages : (r.project_id ? [r.project_id] : []);
    if (stageIds.length > 0) {
      r.stage_states = r.stage_states || {};
      const srMap = {};
      const projMap = new Map((state.projects || []).map(p => [p.project_id, p]));
      for (const sid of stageIds) {
        const proj = projMap.get(sid);
        const upstreams = Array.isArray(proj?.upstream_targets) ? proj.upstream_targets.filter(u => stageIds.includes(u)) : [];
        const upstreamSatisfied = upstreams.every(u => r.stage_states[u]?.state === "deployed");
        const stSchedule = schedule.filter(m => !m.stage_id || m.stage_id === sid);
        const stPassed = stSchedule.filter(m => m.status === "passed" || m.status === "waived").length;
        const stBlockers = [];
        if (!upstreamSatisfied) {
          for (const u of upstreams) {
            if (r.stage_states[u]?.state !== "deployed") stBlockers.push(`선행 스테이지(${u}) 미완료`);
          }
        }
        for (const m of stSchedule) {
          if (m.status !== "passed" && m.status !== "waived") {
            stBlockers.push(`검증 미통과: ${m.title} (${m.status}, 담당: ${m.owner_seat || "-"}, 예정: ${m.planned_date || "-"})`);
          }
        }
        const stEnv = proj?.default_env || env;
        const isProd = stEnv === "prod" || stEnv === "production";
        if (isProd && r.state !== "released") {
          const approvedDeploy = state.decisions.find(d =>
            d.kind === "deploy_approve" && d.ref_id === r.release_id && d.resolved && d.selected_option === "approve_deploy" && !d.consumed_by_deploy
          );
          if (!approvedDeploy) {
            stBlockers.push("관리자 운영 배포 결정(deploy_approve -> approve_deploy, 대상 Release 일치 및 미사용) 미승인");
          }
        }
        const curSt = r.stage_states[sid] || {stage_id: sid, state: "pending"};
        if (r.state === "released") {
          curSt.state = "deployed";
        } else if (!isProd && upstreamSatisfied && stSchedule.length > 0 && stPassed === stSchedule.length) {
          curSt.state = "deployed";
          if (!curSt.deployed_at) curSt.deployed_at = new Date().toISOString();
        } else if (curSt.state !== "deployed") {
          curSt.state = stPassed > 0 || stSchedule.some(m => m.status === "running" || m.status === "failed") ? "verifying" : "pending";
        }
        r.stage_states[sid] = curSt;
        srMap[sid] = {
          stage_id: sid,
          ready: stBlockers.length === 0,
          upstream_satisfied: upstreamSatisfied,
          milestones_passed: stPassed,
          milestones_total: stSchedule.length,
          blockers: stBlockers
        };
      }
      row.stage_readiness = srMap;
    }
    if (r.state !== "released" && r.state !== "rolled_back") {
      r.state = blockers.length === 0 ? "ready_for_deploy" : (passed > 0 ? "testing" : "planning");
    }
  }

  function deployDemoRelease(releaseId) {
    const row = state.releases.find(r => r.release.release_id === releaseId);
    if (!row) return json(404, {error: "release not found"});
    if (row.release.state === "released" || row.release.state === "rolled_back")
      return json(409, {error: "cannot mutate or re-deploy an already released or rolled_back release"});
    recomputeDemoReleaseReadiness(row);
    if (!row.readiness?.ready) return json(400, {error: "release is not ready for deploy"});
    const dec = state.decisions.find(d => d.kind === "deploy_approve" && d.ref_id === releaseId && d.resolved && d.selected_option === "approve_deploy");
    if (dec) dec.consumed_by_deploy = true;
    row.release.state = "released";
    row.release.deployment.deployed_at = new Date().toISOString();
    for (const iid of row.release.included_issues || []) {
      const iss = state.issues.find(i => i.issue_id === iid);
      if (iss) iss.status = "released";
    }
    broadcast({type: "release.deployed", zone: row.release.zone || "secure", data: {release_id: releaseId}});
    return json(200, {released: true, release: row.release});
  }

  function rollbackDemoRelease(releaseId) {
    const row = state.releases.find(r => r.release.release_id === releaseId);
    if (!row) return json(404, {error: "release not found"});
    if (row.release.state !== "released") return json(409, {error: "release must be in released state to rollback"});
    row.release.state = "rolled_back";
    broadcast({type: "release.rolled_back", zone: row.release.zone || "secure", data: {release_id: releaseId}});
    return json(200, {rolled_back: true, release: row.release});
  }

  function nextDemoCaseId() {
    let maxNum = 0;
    const upperSet = new Set();
    for (const c of state.cases) {
      const up = String(c.case_id || "").trim().toUpperCase();
      upperSet.add(up);
      const m = up.match(/^CASE-(\d{1,6})$/);
      if (m) {
        const n = Number(m[1]);
        if (n > maxNum) maxNum = n;
      }
    }
    for (let next = maxNum + 1; ; next++) {
      const cand = next >= 100 ? ("CASE-" + next) : ("CASE-" + String(next).padStart(2, "0"));
      if (!upperSet.has(cand)) return cand;
    }
  }

  function createDemoCase(body) {
    let cid = String(body.case_id || "").trim();
    if (!cid) cid = nextDemoCaseId();
    const details = String(body.details || "").trim();
    let goal = String(body.goal || "").trim();
    if (!goal && details) {
      const firstLine = details.split(/\r?\n/).map(l => l.replace(/^[#*\-+>\s]+/, "").trim()).find(Boolean) || "";
      goal = firstLine.slice(0, 120);
    }
    const cz = String(body.zone || "secure").trim();
    const assignedSeat = String(body.assigned_seat || "").trim() || (cz === "secure" ? "orders-api" : "");
    const assignedSess = String(body.session_id || body.assigned_session || "").trim() || ("case-" + cid);
    if (!cid || !goal) return json(400, {error: "case_id and goal (or details) are required"});
    if (state.cases.some(c => c.case_id === cid)) return json(400, {error: "case_id already exists"});
    const tier = state.settings.deployment_tier || "hybrid-zones";
    if (cz === "open" && (tier === "airgapped" || tier === "vpc-private"))
      return json(403, {error: "open zone forbidden by deployment_tier"});
    const initSteps = [];
    for (const rawLine of details.split(/\r?\n/)) {
      const m = rawLine.match(/^\s*(?:[-*+]|\d+[.)])\s+\[([ xX\-~>!])\]\s+(.+?)\s*$/);
      if (m) {
        const ch = m[1];
        const st = (ch === "x" || ch === "X") ? "done" : ((ch === "-" || ch === "~" || ch === ">") ? "in_progress" : (ch === "!" ? "failed" : "pending"));
        initSteps.push({step_id: "step_" + (initSteps.length + 1), title: m[2].trim(), status: st});
      }
    }
    const targetRelId = String(body.target_release_id || "").trim();
    const autoMerge = Boolean(body.auto_merge_on_verify && targetRelId);
    const projectId = String(body.project_id || "").trim();
    let targetBranch = String(body.target_branch || "").trim();
    if (targetRelId) {
      const relRow = state.releases.find(r => r.release.release_id === targetRelId && r.release.state !== "released" && r.release.state !== "rolled_back");
      if (relRow) {
        relRow.release.included_cases = relRow.release.included_cases || [];
        if (!relRow.release.included_cases.includes(cid)) relRow.release.included_cases.push(cid);
        if (!targetBranch && relRow.release.release_branch) targetBranch = relRow.release.release_branch;
      }
    }
    const nc = {
      case_id: cid,
      zone: cz,
      goal,
      ...(details ? {details} : {}),
      ...(assignedSeat ? {assigned_seat: assignedSeat, assigned_session: assignedSess} : {}),
      ...(targetRelId ? {target_release_id: targetRelId} : {}),
      ...(autoMerge ? {auto_merge_on_verify: true} : {}),
      ...(projectId ? {project_id: projectId} : {}),
      ...(targetBranch ? {target_branch: targetBranch} : {}),
      ...(initSteps.length >= 2 ? {steps: initSteps} : {}),
      state: "investigating",
      gates_passed: 0,
      gates_total: 0,
      appetite: {max_minutes: Number(body.max_minutes) || 45, spent_minutes: 0, max_cost_usd: Number(body.max_cost_usd) || 2.0, spent_cost_usd: 0},
      evidence_secured: false,
      forecast: {eta: {stage: "cold_start"}}
    };
    state.cases.unshift(nc);
    const ext = String(body.external_ref || "").trim();
    if (ext) {
      state.issues.push({
        issue_id: "ISS-EXT-" + digest(cid + ext),
        title: goal,
        kind: "feature",
        severity: "medium",
        status: "in_case",
        zone: cz,
        feedback_ids: [],
        active_case_id: cid,
        external_ref: ext,
        tainted: cz === "open"
      });
    }
    broadcast({type: "case.opened", case_id: cid, zone: cz, data: {goal}});
    return json(201, nc);
  }

  function attachDemoCaseDoc(cid, body) {
    const c = state.cases.find(x => x.case_id === cid);
    if (!c) return json(404, {error: "case not found"});
    const decId = String(body.decision_id || "").trim();
    if (decId) {
      const dec = state.decisions.find(d => d.case_id === cid && d.decision_id === decId);
      if (!dec) return json(400, {error: "decision not found on case"});
      if (dec.resolved) return json(400, {error: "cannot attach reference document onto an already resolved decision"});
    }
    const prov = String(body.provider || "obsidian").toLowerCase();
    const hasResolved = state.decisions.some(d => d.case_id === cid && d.resolved);
    let ref;
    if (prov === "confluence") {
      const page = String(body.page || "").trim();
      const conn = String(body.connector || "ops-wiki").trim();
      if (!page) return json(400, {error: "confluence page ID is required"});
      ref = {
        ref_id: "docref_conf_" + page + "_" + Date.now(),
        case_id: cid,
        decision_id: decId,
        post_decision: !decId && hasResolved,
        provider: "confluence",
        source_name: conn,
        doc_id: page,
        title: "Confluence 운영 지침 #" + page,
        origin_zone: "secure",
        authority: "reference_only",
        external_sourced: true,
        reviewed_version: "4",
        drifted: false,
        url: "https://confluence.example.com/spaces/OPS/pages/" + encodeURIComponent(page),
        snapshot_excerpt: "[Confluence 고정 스냅샷] 운영 점검 및 롤백 기준이 확인되었습니다."
      };
    } else {
      const vault = String(body.vault || "team-vault").trim();
      const file = String(body.file || "").trim();
      if (!state.settings.vaults.some(v => v.name === vault)) {
        return json(400, {error: "web console requires a registered vault name"});
      }
      if (!file) return json(400, {error: "markdown file path is required"});
      ref = {
        ref_id: "docref_obs_" + digest(file) + "_" + Date.now(),
        case_id: cid,
        decision_id: decId,
        post_decision: !decId && hasResolved,
        provider: "obsidian",
        source_name: vault,
        doc_id: file,
        title: file,
        origin_zone: c.zone,
        authority: "reference_only",
        external_sourced: true,
        reviewed_version: "v1",
        drifted: false,
        snapshot_excerpt: "[Obsidian Vault 고정 스냅샷] " + file + " 본문 해시가 원장에 고정되었습니다."
      };
    }
    state.docRefs.push(ref);
    broadcast({type: "doc.referenced", case_id: cid, zone: c.zone, data: {ref_id: ref.ref_id}});
    return json(200, {doc_ref: ref});
  }

  function publishDemoCaseReport(cid, body) {
    const c = state.cases.find(x => x.case_id === cid);
    if (!c) return json(404, {error: "case not found"});
    const prov = String(body.provider || "obsidian").toLowerCase();
    const now = new Date().toISOString();
    if (prov === "confluence") {
      const docId = String(992000 + state.publishedDocs.length);
      const url = "https://confluence.example.com/spaces/OPS/pages/" + docId;
      const rec = {
        entity_kind: "case", entity_id: cid, provider: "confluence", source_name: body.connector || "ops-wiki",
        doc_id: docId, title: `[NERV 보고서] ${cid} ${c.goal}`, version: "1", url,
        zone: c.zone, authority: "retrospective_draft", sha256: digest(cid + now), published_at: now
      };
      state.publishedDocs.push(rec);
      broadcast({type: "case.retro_exported", case_id: cid, zone: c.zone, data: {provider: "confluence", url}});
      return json(200, {retro: {case_id: cid, provider: "confluence", connector: rec.source_name, doc_id: docId, version: "1", url, authority: "retrospective_draft"}});
    }
    const relPath = "retrospectives/" + cid + ".md";
    const rec = {
      entity_kind: "case", entity_id: cid, provider: "obsidian", source_name: body.vault || "team-vault",
      title: `${cid} 완료 회고 노트`, version: "v1", rel_path: relPath,
      zone: c.zone, authority: "retrospective_draft", sha256: digest(cid + now), published_at: now
    };
    state.publishedDocs.push(rec);
    broadcast({type: "case.retro_exported", case_id: cid, zone: c.zone, data: {provider: "obsidian", rel_path: relPath}});
    return json(200, {retro: {case_id: cid, provider: "obsidian", vault: rec.source_name, rel_path: relPath, authority: "retrospective_draft"}});
  }

  function publishDemoReleaseDoc(rid, body) {
    const row = state.releases.find(r => r.release.release_id === rid);
    if (!row) return json(404, {error: "release not found"});
    const prov = String(body.provider || "obsidian").toLowerCase();
    const now = new Date().toISOString();
    let rec;
    if (prov === "confluence") {
      const docId = String(993000 + state.publishedDocs.length);
      rec = {
        entity_kind: "release", entity_id: rid, provider: "confluence", source_name: body.connector || "ops-wiki",
        doc_id: docId, title: `[NERV 릴리즈 노트] ${rid} (${row.release.version})`, version: "1",
        url: "https://confluence.example.com/spaces/OPS/pages/" + docId,
        zone: row.release.zone, authority: "release_notes_draft", sha256: digest(rid + now), published_at: now
      };
    } else {
      rec = {
        entity_kind: "release", entity_id: rid, provider: "obsidian", source_name: body.vault || "team-vault",
        title: `${rid} (${row.release.version}) 릴리즈 노트`, version: "v1", rel_path: `releases/${rid}.md`,
        zone: row.release.zone, authority: "release_notes_draft", sha256: digest(rid + now), published_at: now
      };
    }
    state.publishedDocs.push(rec);
    broadcast({type: "release.doc_published", zone: row.release.zone, data: {release_id: rid, provider: prov}});
    return json(200, {published_doc: rec});
  }

  function runDemoScheduler(body) {
    const jobName = String(body.job || "").trim();
    const job = state.schedulerStatus.jobs.find(j => j.job === jobName);
    if (!job) return json(400, {error: "unknown scheduler job"});
    job.runs_total += 1;
    job.last_run_at = new Date().toISOString();
    job.last_status = "ok";
    if (jobName === "connector_sync") job.last_summary = `커넥터 ${state.settings.integrations.length}개 즉시 동기화 완료`;
    else if (jobName === "idle_dream") job.last_summary = "유휴 컴패니언 기억 공고화 즉시 점검 완료";
    else job.last_summary = "갱신 필요 산출물(Stale) 즉시 점검 완료";
    state.schedulerStatus.updated_at = job.last_run_at;
    broadcast({type: "delegate.status_changed", zone: "secure", data: {job: jobName}});
    return json(200, {job_status: job, scheduler: state.schedulerStatus});
  }

  function saveDemoSettings(body) {
    const rank = t => t === "airgapped" ? 3 : (t === "vpc-private" ? 2 : 1);
    const nextTier = String(body.deployment_tier || state.settings.deployment_tier);
    if (rank(nextTier) < rank(state.settings.persisted_tier)) {
      return json(403, {error: "deployment_tier downgrade is forbidden"});
    }
    const nextVaults = Array.isArray(body.vaults) ? body.vaults : state.settings.vaults;
    const nextInts = Array.isArray(body.integrations) ? body.integrations : state.settings.integrations;
    const nextEps = Array.isArray(body.endpoints) ? body.endpoints : state.settings.endpoints;
    const allowedAuthByOrigin = {};
    for (const oldInt of state.settings.integrations) {
      const orig = String(oldInt.api_base_url || (oldInt.provider === "github" ? "https://api.github.com" : "")).replace(/\/+$/, "").toLowerCase();
      if (orig && oldInt.auth_env) (allowedAuthByOrigin[orig] ||= new Set()).add(oldInt.auth_env);
    }
    for (const ni of nextInts) {
      const orig = String(ni.api_base_url || (ni.provider === "github" ? "https://api.github.com" : "")).replace(/\/+$/, "").toLowerCase();
      if (ni.auth_env && !allowedAuthByOrigin[orig]?.has(ni.auth_env)) {
        return json(403, {error: "binding an unapproved auth_env credential to connector host via web API is forbidden"});
      }
    }
    if (nextTier === "airgapped") {
      if (nextInts.length > 0) {
        return json(400, {error: "airgapped deployment_tier forbids external integrations; remove connectors first"});
      }
      if (nextVaults.some(v => v.zone === "open") || nextEps.some(e => e.zone === "open")) {
        return json(400, {error: "airgapped deployment_tier forbids open-zone vaults or endpoints"});
      }
    } else if (nextTier === "vpc-private") {
      if (nextVaults.some(v => v.zone === "open") || nextInts.some(i => i.zone === "open") || nextEps.some(e => e.zone === "open")) {
        return json(400, {error: "vpc-private deployment_tier forbids open-zone connectors, vaults, or endpoints"});
      }
    }
    state.settings.deployment_tier = nextTier;
    state.settings.persisted_tier = nextTier;
    if (Array.isArray(body.repos)) {
      state.settings.repos = body.repos
        .map(r => ({id: String(r.id || "").trim(), path: String(r.path || "").trim()}))
        .filter(r => r.id && r.path);
    }
    if (body.scheduler) {
      state.settings.scheduler = body.scheduler;
      state.schedulerStatus.enabled = Boolean(body.scheduler.enabled);
      state.schedulerStatus.running = Boolean(body.scheduler.enabled);
    }
    state.settings.vaults = nextVaults;
    state.settings.integrations = nextInts;
    state.settings.endpoints = nextEps;
    broadcast({type: "connector.synced", zone: "secure", data: {saved: true}});
    return json(200, {saved: true, ...state.settings, scheduler_status: state.schedulerStatus});
  }

  function investigateDemoCase(cid, body) {
    const c = state.cases.find(x => x.case_id === cid);
    if (!c) return json(404, {error: "case not found"});
    const seatId = String(body.seat_id || "").trim();
    const sessionId = String(body.session_id || "").trim();
    const question = String(body.question || "").trim();
    if (!seatId || !question) return json(400, {error: "seat_id and question are required"});
    const seat = state.seats.find(s => s.seat_id === seatId);
    if (!seat) return json(400, {error: "seat is not provisioned"});
    if (seat.zone !== c.zone) return json(403, {error: `cannot run ${seat.zone} seat on ${c.zone} case`});
    if (sessionId) {
      c.assigned_seat = seatId;
      c.assigned_session = sessionId;
    }
    if (body.evidence_ref) c.evidence_secured = true;
    else c.evidence_secured = true;
    c.appetite = c.appetite || {max_minutes: 45, spent_minutes: 0, max_cost_usd: 2.0, spent_cost_usd: 0};
    c.appetite.spent_minutes = Math.min(c.appetite.max_minutes, (c.appetite.spent_minutes || 0) + 2);
    const findings = `[격리 읽기 전용 조사 요약 - ${seatId}${sessionId ? " / 세션 " + sessionId : ""}]\n질문: ${question}\n- 직무 보관함(Role Dossier) 원칙 2건 회상 완료\n- 재현 트레이스 및 호출 경로 확인 완료 (저장소 변경 0건)`;
    (state.caseOutputs[cid] ||= []).push({
      output_id: `out_${cid}_${Date.now()}`,
      case_id: cid,
      task_id: "uphill_consult",
      seat_id: seatId,
      ...(sessionId ? {session_id: sessionId} : {}),
      delegate: seat.delegate,
      zone: c.zone,
      mode: "investigate",
      status: "completed",
      request_summary: question,
      request_prompt: `Investigation for Case ${cid} (${c.goal})\nQuestion: ${question}`,
      headline: `질문(${question}) 경로 추적 및 재현 트레이스 확보 완료`,
      excerpt: findings,
      created_at: new Date().toISOString()
    });
    broadcast({type: "evidence.recorded", case_id: cid, zone: c.zone, data: {seat_id: seatId}});
    return json(200, {case_id: cid, seat_id: seatId, ...(sessionId ? {session_id: sessionId} : {}), findings, recalled_tokens: 340, resulting_hill_state: c.state});
  }

  function submitDemoCasePact(cid, body) {
    const c = state.cases.find(x => x.case_id === cid);
    if (!c) return json(404, {error: "case not found"});
    const p = body.pact || {};
    const pactId = String(p.pact_id || ("pact_" + cid.toLowerCase())).trim();
    const tasks = Array.isArray(p.tasks) ? p.tasks : [];
    if (tasks.length === 0) return json(400, {error: "pact must contain at least one task"});
    const decIdRaw = String(body.decision_id || ("dec_ratify_" + pactId)).trim();
    const decId = decIdRaw.startsWith("dec_") ? decIdRaw : ("dec_" + decIdRaw);
    const pactSha = digest(JSON.stringify(p));

    c.pact_id = pactId;
    c.custom_pact = p;
    c.pact_ratified = false;
    c.state = "blocked_on_decision";
    c.gates_total = tasks.length;
    c.gates_passed = 0;
    c.dag_nodes = [
      {id: "decision:" + decId, kind: "decision", label: decId, sub: "pact_ratify", zone: c.zone, status: "blocked"},
      ...tasks.map(t => ({
        id: t.task_id || "t1_impl",
        kind: "task",
        label: t.task_id || "t1_impl",
        sub: `${t.seat || "orders-api"} / ${t.delegate || "codex"}`,
        zone: t.zone || c.zone,
        status: "blocked",
        depends_on: ["decision:" + decId, ...(t.depends_on || [])]
      }))
    ];
    state.decisions = state.decisions.filter(d => !(d.case_id === cid && d.decision_id === decId));
    state.decisions.unshift({
      decision_id: decId,
      ref_id: pactId,
      target_sha256: pactSha,
      case_id: cid,
      zone: c.zone,
      kind: "pact_ratify",
      risk_tier: "medium",
      blocking_case: true,
      headline: `실행 계획 ${pactId} (rev ${p.revision || 1}) 승인 요청`,
      blocking_impact: "승인 전까지 격리 작업공간 실행 대기",
      tried_and_evidence: [`pact_sha256: ${pactSha}`, `tasks: ${tasks.map(t => t.task_id).join(", ")}`],
      options: [
        {option_id: "approve_pact", label: "(권장) 실행 계획 승인", expected_outcome: "격리 작업공간 실행 시작", risk: p.outcome_forecast?.rollback || "instant_git_revert"},
        {option_id: "reject_pact", label: "실행 계획 반려 (범위 및 제약 재수정)", expected_outcome: "원인 및 해법 조사 단계로 복귀", risk: "실행 지연"}
      ],
      approve_options: ["approve_pact"],
      system_actions: ["defer", "abort_case"],
      recommendation: "approve_pact",
      resolved: false
    });
    broadcast({type: "pact.drafted", case_id: cid, zone: c.zone, data: {pact_id: pactId}});
    broadcast({type: "decision.requested", case_id: cid, zone: "secure", data: {decision_id: decId, kind: "pact_ratify"}});
    return json(200, {submitted: true, case_id: cid, pact_id: pactId, pact_sha256: pactSha, decision_id: decId});
  }

  function ratifyDemoCasePact(cid) {
    const c = state.cases.find(x => x.case_id === cid);
    if (!c || !c.pact_id) return json(400, {error: "no drafted pact on case"});
    const dec = state.decisions.find(d => d.case_id === cid && d.kind === "pact_ratify" && (!d.ref_id || d.ref_id === c.pact_id));
    if (dec && (!dec.resolved || dec.selected_option !== "approve_pact")) {
      return json(403, {error: "pact requires an approved pact_ratify decision before ratification"});
    }
    c.pact_ratified = true;
    c.state = "crest_review";
    for (const n of (c.dag_nodes || [])) {
      if (n.kind === "decision") n.status = "passed";
      else if (n.status === "blocked") n.status = "pending";
    }
    broadcast({type: "pact.ratified", case_id: cid, zone: c.zone, data: {pact_id: c.pact_id}});
    return json(200, {ratified: true, case_id: cid, pact_sha256: digest(c.pact_id)});
  }

  function runDemoCase(cid, body = {}) {
    const c = state.cases.find(x => x.case_id === cid);
    if (!c || !c.pact_ratified) return json(400, {error: "cannot execute Pact: pact is not ratified"});
    const runSess = String(body.session_id || "").trim();
    const taskNodes = (c.dag_nodes || []).filter(n => n.kind === "task");
    c.gate_tasks = taskNodes.map(tn => {
      const parts = String(tn.sub || "").split("/").map(s => s.trim());
      const seatName = parts[0] || "orders-api";
      const prod = parts[1] || "codex";
      const ver = prod === "claude" ? "codex" : "claude";
      tn.status = "passed";
      (state.caseOutputs[cid] ||= []).push({
        output_id: `out_${cid}_${tn.id}_${Date.now()}`,
        case_id: cid,
        task_id: tn.id,
        seat_id: seatName,
        ...(runSess ? {session_id: runSess} : {}),
        delegate: prod,
        zone: c.zone,
        mode: "execute",
        status: "completed",
        request_summary: `${tn.id} 격리 셀 구현 및 검증`,
        headline: `${tn.id} 구현 및 교차 검증 통과 (${prod} -> ${ver})`,
        excerpt: `[${seatName} / ${prod}] 격리 워크트리 패치 작성 및 러너 검증 통과`,
        created_at: new Date().toISOString()
      });
      return {task_id: tn.id, passed: true, producer_delegate: prod, verifier_delegate: ver, same_model_verified: false};
    });
    c.gates_total = Math.max(1, taskNodes.length);
    c.gates_passed = c.gates_total;
    c.state = "verified";
    c.evidence_secured = true;
    for (const iss of state.issues) {
      if (iss.active_case_id === cid && iss.status !== "released") iss.status = "verified";
    }
    broadcast({type: "gate.evaluated", case_id: cid, zone: c.zone, data: {scope: "integration", passed: true}});
    broadcast({type: "hill.moved", case_id: cid, zone: c.zone, data: {from: "cell_running", to: "verified"}});
    return json(200, {
      case_id: cid,
      execution_order: taskNodes.map(t => t.id),
      merge_commit_sha: digest(cid + Date.now()).padEnd(40, "0").slice(0, 40),
      discarded: false
    });
  }

  function requestDemoDeclassify(body) {
    const cid = String(body.case_id || "").trim();
    const srcUri = String(body.source_uri || "").trim();
    const summary = String(body.summary || "").trim();
    if (!cid || !srcUri || !summary) return json(400, {error: "case_id, source_uri, and summary are required"});
    const findings = [];
    const wasmZone = wasmCheckZoneFlow("secure", "open", summary);
    if (/(sk-[A-Za-z0-9_-]{12,}|AKIA[0-9A-Z]{12,}|ghp_[A-Za-z0-9]{16,}|Bearer\s+[A-Za-z0-9._-]{12,})/.test(summary) ||
        (wasmZone && wasmZone.redacted && wasmZone.redacted !== summary)) {
      findings.push("secret_token_pattern");
    }
    if (/\.(internal|corp|lan)\b/i.test(summary) || /\b(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)\b/.test(summary)) {
      findings.push("internal_host_or_private_ip");
    }
    if (/(\/Users\/|\/var\/lib\/|\/etc\/)/.test(summary)) {
      findings.push("host_filesystem_path");
    }
    if (findings.length > 0) {
      return json(422, {passed: false, findings, error: "반출 스캐너 차단: " + findings.join("; ")});
    }
    const decId = String(body.decision_id || ("dec_declass_" + digest(cid + srcUri + summary).slice(0, 8))).trim();
    const baseSrc = srcUri.replace(/@v\d+$/, "");
    const targetPub = baseSrc.endsWith(".public") ? baseSrc : (baseSrc + ".public");
    state.decisions.unshift({
      decision_id: decId,
      ref_id: "decl_" + decId.replace(/^dec_/, ""),
      target_sha256: digest(summary),
      case_id: cid,
      zone: "secure",
      kind: "declassify",
      risk_tier: "high",
      blocking_case: false,
      headline: `산출물 ${srcUri} 개방 구역(.public) 반출 승인 요청`,
      blocking_impact: "반출 승인 전까지 개방 구역 후속 작업 대기",
      tried_and_evidence: [
        "자동 스캐너 규칙 4개 통과: secrets, internal_hosts, abs_paths, code_block_limit",
        `source_uri: ${srcUri}`
      ],
      declassify: {
        declass_id: "decl_" + decId.replace(/^dec_/, ""),
        source_uri: srcUri,
        source_sha256: digest(srcUri),
        target_public_uri: targetPub,
        public_payload: summary,
        public_payload_sha256: digest(summary),
        producer_seat: "platform-architect"
      },
      options: [
        {option_id: "approve_public", label: "(권장) 개방 구역에 게시 승인", expected_outcome: "개방 구역에 .public 파생본 게시", risk: "문맥상 비정형 기밀 유무 최종 확인 필요"},
        {option_id: "reject_declass", label: "반출 거절", expected_outcome: "외부 공유 차단", risk: "개방 구역 작업 수행 불가"}
      ],
      approve_options: ["approve_public"],
      system_actions: ["defer", "abort_case"],
      recommendation: "approve_public",
      resolved: false
    });
    broadcast({type: "decision.requested", case_id: cid, zone: "secure", data: {decision_id: decId, kind: "declassify"}});
    return json(200, {passed: true, decision_id: decId});
  }

  function splitCsv(s) {
    return String(s || "").split(",").map(x => x.trim()).filter(Boolean);
  }

  function demoReleaseIssueError(ids, zone) {
    const missing = [];
    for (const id of new Set(ids)) {
      const issue = state.issues.find(i => i.issue_id === id && i.zone === zone);
      if (!issue || (issue.active_case_id && !state.cases.some(c => c.case_id === issue.active_case_id && c.zone === zone))) {
        return json(400, {code: "release_issue_unavailable", error: "Release issue unavailable"});
      }
      if (!issue.active_case_id) missing.push(id);
    }
    return missing.length ? json(400, {code: "release_issue_unlinked", issue_ids: missing, error: "Active case required"}) : null;
  }

  function planDemoRelease(body) {
    const rid = String(body.release_id || "").trim();
    const ver = String(body.version || "").trim();
    const title = String(body.title || "").trim();
    if (!rid || !ver || !title) return json(400, {error: "release_id, version, and title are required"});
    if (state.releases.some(r => r.release.release_id === rid)) return json(409, {error: "release already exists"});
    const relDate = String(body.release_date || "2026-12-15").trim();
    const candSha = String(body.candidate_sha || "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678").trim();
    const wfs = Array.isArray(body.required_workflows) && body.required_workflows.length > 0 ? body.required_workflows : splitCsv(body.workflows_csv || "ci.yml");
    const incCases = Array.isArray(body.included_cases) && body.included_cases.length > 0 ? body.included_cases : splitCsv(body.cases_csv);
    const incIssues = Array.isArray(body.included_issues) && body.included_issues.length > 0 ? body.included_issues : splitCsv(body.issues_csv);
    const issueError = demoReleaseIssueError(incIssues, body.zone || "secure");
    if (issueError) return issueError;
    const depCase = String(body.deploy_case_id || incCases[0] || "CASE-18").trim();
    const rawStages = Array.isArray(body.stages) && body.stages.length > 0
      ? body.stages.map(s => String(s || "").trim()).filter(Boolean)
      : [];
    let stages = rawStages;
    if (stages.length === 0) {
      const reqProj = String(body.project_id || "").trim();
      if (reqProj === "orders-api" || reqProj === "orders-staging" || !reqProj) {
        stages = ["orders-staging", "orders-api"];
      } else {
        stages = [reqProj];
      }
    }
    const projId = (stages.includes("orders-api") ? "orders-api" : String(body.project_id || stages[stages.length - 1] || "orders-api").trim());
    const defaultStageId = stages[0] || projId;
    const rawSchedule = body.test_schedule?.length ? body.test_schedule : [
      {milestone_id: "unit_regression", title: "단위 및 경합 회귀 테스트", owner_seat: "orders-api", planned_date: relDate, status: "pending"},
      {milestone_id: "staging_e2e", title: "스테이징 통합 시나리오 검증", owner_seat: "release-coordinator", planned_date: relDate, status: "pending"},
      {milestone_id: "security_audit", title: "보안 및 반출 감사", owner_seat: "platform-architect", planned_date: relDate, status: "pending"}
    ];
    const schedule = rawSchedule.map(m => ({...m, stage_id: String(m.stage_id || defaultStageId).trim()}));
    const stageStates = {};
    for (const sid of stages) stageStates[sid] = {stage_id: sid, state: "pending"};
    const newRow = {
      release: {
        release_id: rid, version: ver, title, zone: "secure", state: "planning", release_date: relDate,
        workspace_id: String(body.workspace_id || "orders-service").trim(),
        release_branch: String(body.release_branch || ("release/" + ver)).trim(),
        base_branch: String(body.base_branch || "main").trim(),
        project_id: projId, stages, stage_states: stageStates,
        target_repo_id: body.target_repo_id || "",
        included_cases: incCases, included_issues: incIssues,
        deployment: {
          environment: "production", strategy: "canary",
          connector: String(body.connector || "github-orders").trim(),
          gitops_connector: String(body.gitops_connector || "argocd-prod").trim(),
          gitops_app: String(body.gitops_app || "orders-service-prod").trim(),
          candidate_sha: candSha,
          required_workflows: wfs,
          rollback_ref: String(body.rollback_ref || "HEAD~1").trim(),
          deploy_case_id: depCase,
          deploy_decision_id: "dec_deploy_" + rid
        },
        test_schedule: schedule
      },
      ci_report: candSha ? {
        connector: String(body.connector || "github-orders").trim(), provider: "github", repo: "acme/orders-service",
        candidate_sha: candSha, required_workflows: wfs, overall_status: "passed",
        checks: wfs.map(w => ({provider: "github", repo: "acme/orders-service", workflow: w, commit_sha: candSha, status: "passed", completed_at: new Date().toISOString(), run_url: "https://github.com/acme/orders-service/actions"}))
      } : undefined
    };
    recomputeDemoReleaseReadiness(newRow);
    state.releases.unshift(newRow);
    broadcast({type: "release.planned", zone: "secure", data: {release_id: rid}});
    return json(201, {planned: true, release: newRow.release});
  }

  function updateDemoReleaseMilestone(rid, msId, body) {
    const row = state.releases.find(r => r.release.release_id === rid);
    if (!row) return json(404, {error: "release not found"});
    const ms = (row.release.test_schedule || []).find(m => m.milestone_id === msId);
    if (!ms) return json(404, {error: "milestone not found"});
    const hasMeta = body.owner_seat !== undefined || body.due_date !== undefined || Array.isArray(body.labels) || Boolean(String(body.add_comment || "").trim()) || Array.isArray(body.attachments) || Array.isArray(body.checklist);
    if (hasMeta) {
      if (body.owner_seat !== undefined) ms.owner_seat = String(body.owner_seat || "").trim();
      if (body.due_date !== undefined) ms.due_date = String(body.due_date || "").trim();
      if (Array.isArray(body.labels)) ms.labels = body.labels.map(s => String(s || "").trim()).filter(Boolean);
      if (String(body.add_comment || "").trim()) {
        ms.comments = Array.isArray(ms.comments) ? ms.comments : [];
        ms.comments.push({id: `cmt-${ms.comments.length + 1}`, author: "demo-manager", text: String(body.add_comment).trim(), created_at: new Date().toISOString()});
      }
      if (Array.isArray(body.attachments)) {
        ms.attachments = body.attachments.filter(a => a && a.url).map((a, idx) => ({
          id: String(a.id || `att-${idx + 1}`), title: String(a.title || a.url).trim(), url: String(a.url).trim(), added_by: a.added_by || "demo-manager"
        }));
      }
      if (Array.isArray(body.checklist)) {
        ms.checklist = body.checklist.filter(it => String(it?.label || "").trim()).map((it, idx) => ({
          id: String(it.id || `chk-${idx + 1}`),
          label: String(it.label).trim(),
          checked: Boolean(it.checked),
          checked_by: it.checked ? (it.checked_by || "demo-manager") : ""
        }));
        if (!ms.workflow && ms.checklist.some(it => it.checked) && (!ms.status || ms.status === "pending")) {
          ms.status = "running";
        }
      }
      if (!String(body.status || "").trim()) {
        broadcast({type: "release.test_updated", zone: "secure", data: {release_id: rid}});
        return json(200, {updated: true, release: row.release});
      }
    }
    const st = String(body.status || "passed").trim();
    if (st === "waived" && !body.waive_decision_id) {
      return json(403, {error: "waived milestone requires an approved milestone_waive decision"});
    }
    ms.status = st;
    if (body.artifact_uri) ms.artifact_uri = String(body.artifact_uri);
    if (body.waive_decision_id) ms.waive_decision_id = String(body.waive_decision_id);
    recomputeDemoReleaseReadiness(row);
    broadcast({type: "release.test_updated", zone: "secure", data: {release_id: rid}});
    return json(200, {updated: true, release: row.release});
  }

  function requestDemoReleaseDeploy(rid, body) {
    const row = state.releases.find(r => r.release.release_id === rid);
    if (!row) return json(404, {error: "release not found"});
    const cid = String(body.case_id || row.release.deployment?.deploy_case_id || "CASE-18").trim();
    const sha = String(body.candidate_sha || row.release.deployment?.candidate_sha || "").trim();
    if (!sha) return json(400, {error: "candidate_sha is required before requesting production deploy approval"});
    row.release.deployment.candidate_sha = sha;
    row.release.deployment.deploy_case_id = cid;
    row.deploy_approval_requested = true;
    const decId = "dec_deploy_" + rid;
    state.decisions = state.decisions.filter(d => d.decision_id !== decId);
    state.decisions.unshift({
      decision_id: decId,
      ref_id: rid,
      target_sha256: sha,
      case_id: cid,
      zone: "secure",
      kind: "deploy_approve",
      risk_tier: "high",
      blocking_case: false,
      headline: `릴리즈 ${rid} 운영(production) 배포 승인 요청`,
      blocking_impact: "승인 전까지 운영 배포 잠금 유지",
      tried_and_evidence: [`target_release: ${rid}`, `candidate_sha: ${sha}`],
      options: [
        {option_id: "approve_deploy", label: "(권장) 운영 배포 승인", expected_outcome: "배포 잠금 해제 (고정 후보 SHA 1회 유효)", risk: "운영 트래픽 반영"},
        {option_id: "reject_deploy", label: "배포 보류/거절", expected_outcome: "배포 차단 유지", risk: "출시 일정 연기"}
      ],
      approve_options: ["approve_deploy"],
      system_actions: ["defer", "abort_case"],
      recommendation: "approve_deploy",
      resolved: false
    });
    broadcast({type: "decision.requested", case_id: cid, zone: "secure", data: {decision_id: decId, kind: "deploy_approve"}});
    return json(200, {requested: true, release_id: rid, case_id: cid, decision_id: decId});
  }

  function requestDemoMilestoneWaive(rid, body) {
    const row = state.releases.find(r => r.release.release_id === rid);
    if (!row) return json(404, {error: "release not found"});
    const msId = String(body.milestone_id || "").trim();
    const cid = String(body.case_id || "CASE-18").trim();
    const reason = String(body.reason || "").trim();
    if (!msId || !cid || !reason) return json(400, {error: "milestone_id, case_id, and reason are required"});
    const decId = `dec_waive_${rid}_${msId}`;
    state.decisions = state.decisions.filter(d => d.decision_id !== decId);
    state.decisions.unshift({
      decision_id: decId,
      ref_id: `${rid}:${msId}`,
      case_id: cid,
      zone: "secure",
      kind: "milestone_waive",
      risk_tier: "high",
      blocking_case: false,
      headline: `릴리즈 ${rid} 테스트 관문 ${msId} 면제(waive) 승인 요청`,
      blocking_impact: "승인 전까지 waived 처리 및 배포 진행 불가",
      tried_and_evidence: [`target: ${rid}:${msId}`, `사유: ${reason}`],
      options: [
        {option_id: "approve_waive", label: "해당 마일스톤 1회 면제 승인", expected_outcome: "관문 예외 통과", risk: "미검증 경로 잔존 위험"},
        {option_id: "reject_waive", label: "면제 거절 (정식 테스트 수행 강제)", expected_outcome: "차단 유지", risk: "일정 지연"}
      ],
      approve_options: ["approve_waive"],
      system_actions: ["defer", "abort_case"],
      recommendation: "reject_waive",
      resolved: false
    });
    broadcast({type: "decision.requested", case_id: cid, zone: "secure", data: {decision_id: decId, kind: "milestone_waive"}});
    return json(200, {requested: true, release_id: rid, milestone_id: msId, case_id: cid, decision_id: decId});
  }

  function provisionDemoSeat(body) {
    const sid = String(body.seat_id || (body.display_name ? "seat-" + crypto.randomUUID() : "")).trim();
    const arch = String(body.archetype_id || "backend-dev").trim();
    const sz = String(body.zone || "secure").trim();
    const ns = Array.isArray(body.allowed_namespaces) ? body.allowed_namespaces : [];
    if (!sid || ns.length === 0) return json(400, {error: "seat_id and allowed_namespaces are required"});
    if (state.seats.some(s => s.seat_id === sid)) return json(400, {error: "seat_id already exists"});
    const seat = {
      seat_id: sid, display_name: body.display_name || sid, archetype_id: arch, zone: sz,
      delegate: String(body.delegate || "codex").trim(),
      endpoint_profile: String(body.endpoint_profile || "").trim(),
      model: String(body.model || "").trim(),
      required_capabilities: Array.isArray(body.required_capabilities) ? body.required_capabilities : [],
      responsibility: String(body.responsibility || "").trim(),
      instructions: String(body.instructions || ""),
      allowed_namespaces: ns
    };
    state.seats.push(seat);
    state.dossiers[sid] = {
      seat_id: sid, zone: sz, dream_revision: 0, active_tokens: 0,
      budgets: {max_active_tokens: 4096}, maturity: {completed_cases: 0, verified_artifacts: 0},
      standing_corrections: [], semantic_principles: []
    };
    broadcast({type: "seat.provisioned", zone: sz, data: {seat_id: sid}});
    return json(201, seat);
  }

  function switchDemoSeat(sid, body) {
    const seat = state.seats.find(s => s.seat_id === sid);
    if (!seat) return json(404, {error: "seat not found"});
    if (body.display_name) seat.display_name = body.display_name;
    if (body.new_delegate) seat.delegate = String(body.new_delegate).trim();
    if ("new_endpoint" in body) seat.endpoint_profile = String(body.new_endpoint || "").trim();
    if ("new_model" in body) seat.model = String(body.new_model || "").trim();
    if ("new_folder" in body) seat.folder = String(body.new_folder || "").trim();
    if ("new_start_dir" in body) seat.start_dir = String(body.new_start_dir || "").trim();
    if ("new_responsibility" in body) seat.responsibility = String(body.new_responsibility || "").trim();
    if ("new_instructions" in body) seat.instructions = String(body.new_instructions || "").trim();
    if (Array.isArray(body.new_required_capabilities)) seat.required_capabilities = body.new_required_capabilities;
    broadcast({type: "seat.delegate_switched", zone: seat.zone, data: {seat_id: sid, delegate: seat.delegate}});
    return json(200, {switched: true, seat_id: sid, display_name: seat.display_name});
  }

  function dreamDemoSeat(sid) {
    const seat = state.seats.find(s => s.seat_id === sid);
    if (!seat) return json(404, {error: "seat not found"});
    const dos = state.dossiers[sid] || (state.dossiers[sid] = {
      seat_id: sid, zone: seat.zone, dream_revision: 0, active_tokens: 120,
      budgets: {max_active_tokens: 4096}, maturity: {completed_cases: 1, verified_artifacts: 1},
      standing_corrections: [], semantic_principles: []
    });
    dos.dream_revision = (dos.dream_revision || 0) + 1;
    broadcast({type: "dream.consolidated", zone: seat.zone, data: {seat_id: sid}});
    return json(200, {consolidated: true, seats: [{seat_id: sid, zone: seat.zone, new_rev: dos.dream_revision}]});
  }

  function triageDemoIssues(body) {
    const mode = String(body.mode || "").trim();
    const ids = Array.isArray(body.issue_ids) ? body.issue_ids.map(x => String(x || "").trim()).filter(Boolean) : [];
    let cid = String(body.case_id || "").trim();
    if (ids.length === 0) return json(400, {error: "issue_ids are required"});
    if (mode === "bundle_new_case" || mode === "bundle") {
      if (!cid) cid = nextDemoCaseId();
      const details = String(body.details || "").trim();
      let goal = String(body.goal || "").trim();
      if (!goal && details) {
        goal = (details.split(/\r?\n/).map(l => l.replace(/^[#*\-+>\s]+/, "").trim()).find(Boolean) || "").slice(0, 120);
      }
      if (!goal) return json(400, {error: "goal or details is required"});
      const targetZone = String(body.zone || "secure").trim() || "secure";
      if (state.cases.some(c => c.case_id === cid)) return json(409, {error: "case already exists"});
      const targetIssues = [];
      for (const id of ids) {
        const iss = state.issues.find(i => i.issue_id === id);
        if (!iss) return json(404, {error: `issue not found: ${id}`});
        if (iss.status === "wontfix" || iss.status === "released") return json(409, {error: "issue already finalized"});
        if (iss.zone === "secure" && targetZone === "open") return json(403, {error: "direct secure-to-open write down is forbidden without declassification"});
        targetIssues.push(iss);
      }
      const primaryExt = targetIssues.find(i => i.external_ref && i.zone === targetZone)?.external_ref || "";
      const assignedSeat = String(body.assigned_seat || "").trim() || (targetZone === "open" ? "saas-researcher" : "orders-api");
      const assignedSess = String(body.session_id || body.assigned_session || "").trim() || ("case-" + cid);
      const created = {
        case_id: cid, goal, ...(details ? {details} : {}), zone: targetZone, state: "investigating",
        ...(assignedSeat ? {assigned_seat: assignedSeat, assigned_session: assignedSess} : {}),
        evidence_secured: false, pact_id: "", gates_passed: 0, gates_total: 0,
        external_ref: primaryExt,
        appetite: {max_minutes: 45, spent_minutes: 0, max_cost_usd: 2.0, spent_cost_usd: 0},
        forecast: {hill_position: "investigating", eta_p50_minutes: 20, eta_p85_minutes: 35},
        decisions: [], gate_tasks: [], dag_nodes: []
      };
      state.cases.unshift(created);
      (state.caseOutputs[cid] ||= []).push({
        output_id: `out_${cid}_init`,
        case_id: cid,
        task_id: "uphill_consult",
        seat_id: targetZone === "open" ? "saas-researcher" : "orders-api",
        delegate: targetZone === "open" ? "agy" : "codex",
        zone: targetZone,
        mode: "investigate",
        status: "completed",
        request_summary: `묶음 케이스 목표(${goal}) 기준 공통 원인 조사`,
        request_prompt: `Bundled Case ${cid}: ${goal}\nLinked Issues: ${targetIssues.map(i => i.issue_id).join(", ")}\n하위호환을 유지하는 최소 수정 경로를 도출하라`,
        headline: `묶음 이슈 ${targetIssues.length}건 공통 호출 경로 1차 스캔: 커넥션 풀 타임아웃 및 스키마 인덱스 동시 변경 검토 중`,
        excerpt: `[묶음 이슈 초기 분석 출력]\n대상 이슈: ${targetIssues.map(i => i.issue_id).join(", ")}\n공통 병목 후보로 커넥션 풀 대기 및 orders 테이블 보조 인덱스 추가(ALTER TABLE) 두 갈래를 함께 검토 중`,
        created_at: new Date().toISOString()
      });
      for (const iss of targetIssues) {
        iss.active_case_id = cid;
        if (iss.status === "open" || iss.status === "triaged") iss.status = "in_case";
        broadcast({type: "issue.updated", zone: iss.zone, data: {issue_id: iss.issue_id, active_case_id: cid}});
      }
      broadcast({type: "case.opened", case_id: cid, zone: targetZone, data: {goal}});
      return json(201, {mode: "bundle_new_case", case: created, case_id: cid, issues: targetIssues, count: targetIssues.length});
    }
    if (mode === "assign_existing_case" || mode === "assign") {
      const targetCase = state.cases.find(c => c.case_id === cid);
      if (!targetCase) return json(404, {error: "case not found"});
      if (targetCase.state === "closed" || targetCase.aborted) return json(400, {error: "cannot assign issues onto closed case"});
      const targetIssues = [];
      for (const id of ids) {
        const iss = state.issues.find(i => i.issue_id === id);
        if (!iss) return json(404, {error: `issue not found: ${id}`});
        if (iss.status === "wontfix" || iss.status === "released") return json(409, {error: "issue already finalized"});
        if (iss.zone === "secure" && targetCase.zone === "open") return json(403, {error: "direct secure-to-open write down is forbidden without declassification"});
        targetIssues.push(iss);
      }
      for (const iss of targetIssues) {
        iss.active_case_id = cid;
        if (iss.status === "open" || iss.status === "triaged") iss.status = "in_case";
        broadcast({type: "issue.updated", zone: iss.zone, data: {issue_id: iss.issue_id, active_case_id: cid}});
      }
      return json(200, {mode: "assign_existing_case", case_id: cid, issues: targetIssues, count: targetIssues.length});
    }
    return json(400, {error: "invalid triage mode"});
  }

  function proposeDemoCaseForIssueList(targetIssues) {
    const cleanIds = targetIssues.map(i => i.issue_id);
    const baseNum = String(targetIssues[0].issue_id || "90").replace(/^ISS-/i, "");
    let cid = `CASE-PROP-${baseNum}`;
    let seq = 2;
    while (state.cases.some(c => c.case_id === cid)) cid = `CASE-PROP-${baseNum}-${seq++}`;
    const targetZone = targetIssues.some(i => i.zone === "secure") ? "secure" : "secure";
    const goal = targetIssues.length === 1 ? targetIssues[0].title : `${targetIssues[0].title} 외 ${targetIssues.length - 1}건 통합 대응`;
    const created = {
      case_id: cid, goal, zone: targetZone, state: "triage",
      evidence_secured: false, pact_id: "", gates_passed: 0, gates_total: 0,
      external_ref: targetIssues[0].external_ref || "",
      appetite: {max_minutes: 45, spent_minutes: 0, max_cost_usd: 2.0, spent_cost_usd: 0},
      forecast: {hill_position: "triage", eta_p50_minutes: 20, eta_p85_minutes: 35},
      decisions: [], gate_tasks: [], dag_nodes: []
    };
    state.cases.unshift(created);
    const activeCases = state.cases.filter(c => !c.aborted && !c.dismissed_proposal && c.state !== "closed" && c.state !== "verified" && c.state !== "triage").slice(0, 2);
    const decId = "dec_propose_" + cid.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const options = [
      {option_id: "admit_case", label: "(권장) 제안된 케이스 생성 확인", expected_outcome: `${cid} 케이스를 개설하고 연결 이슈 ${targetIssues.length}건 조사를 시작합니다`, risk: "실제 코드 변경 전 별도 실행 계획 승인 단계를 거칩니다"},
      ...activeCases.map(ac => ({option_id: "merge_case:" + ac.case_id, label: `기존 케이스(${ac.case_id})에 연결`, expected_outcome: `새 케이스를 만들지 않고 ${ac.case_id} 케이스에 이슈를 묶습니다`, risk: "기존 케이스의 조사 및 실행 범위가 넓어질 수 있습니다"})),
      {option_id: "close_wontfix", label: "케이스 불필요 - 이슈 종결", expected_outcome: "케이스 개설 없이 해당 이슈를 불필요(wontfix) 상태로 종결합니다", risk: "외부 트래커 이슈는 자동으로 닫지 않습니다"}
    ];
    const dec = {
      decision_id: decId,
      case_id: cid,
      zone: targetZone,
      ref_id: cleanIds.join(","),
      kind: "case_propose",
      risk_tier: "low",
      blocking_case: false,
      case_proposal: {issue_ids: cleanIds, suggested_seat: "orders-api"},
      headline: targetIssues.length === 1 ? `케이스 제안: ${targetIssues[0].title} (${targetIssues[0].issue_id})` : `케이스 제안: ${targetIssues[0].title} 외 ${targetIssues.length - 1}건 (${cleanIds.join(", ")})`,
      blocking_impact: "확인 전까지 에이전트가 케이스 조사를 시작하지 않고 대기합니다",
      tried_and_evidence: [
        ...targetIssues.map(i => `유입 이슈 ${i.issue_id} (${i.severity}/${i.kind}): ${i.title}`),
        `제안 케이스: ${cid} (보안 구역: ${targetZone}, 시간 한도 45분, 비용 한도 $2.00)`,
        "추천 담당 에이전트: orders-api (backend-dev / codex)"
      ],
      options,
      approve_options: ["admit_case"],
      system_actions: ["defer", "abort_case"],
      recommendation: "admit_case",
      resolved: false
    };
    state.decisions.unshift(dec);
    broadcast({type: "decision.requested", case_id: cid, zone: targetZone, data: {decision_id: decId, kind: "case_propose"}});
    return {cid, decId};
  }

  function proposeDemoIssues(body) {
    const rawIds = Array.isArray(body?.issue_ids) ? body.issue_ids.map(x => String(x || "").trim()).filter(Boolean) : [];
    if (rawIds.length > 0) {
      const targetIssues = [];
      for (const id of rawIds) {
        const iss = state.issues.find(i => i.issue_id === id);
        if (!iss) return json(404, {error: `issue not found: ${id}`});
        if (iss.status === "wontfix" || iss.status === "released") return json(409, {error: "issue already finalized"});
        if (iss.active_case_id) return json(400, {error: `issue ${id} is already linked to case ${iss.active_case_id}`});
        targetIssues.push(iss);
      }
      const {cid, decId} = proposeDemoCaseForIssueList(targetIssues);
      return json(201, {proposed: true, count: 1, case_id: cid, decision_id: decId, case_ids: [cid]});
    }
    const alreadyProposed = new Set();
    for (const d of state.decisions) {
      if (d.kind === "case_propose") {
        for (const iid of (d.case_proposal?.issue_ids || [])) alreadyProposed.add(iid);
      }
    }
    const createdIds = [];
    for (const iss of state.issues) {
      if (iss.active_case_id || (iss.status !== "open" && iss.status !== "triaged") || alreadyProposed.has(iss.issue_id)) continue;
      const {cid} = proposeDemoCaseForIssueList([iss]);
      createdIds.push(cid);
    }
    return json(200, {proposed: createdIds.length > 0, count: createdIds.length, case_ids: createdIds});
  }

  function closeDemoIssue(issueId, body) {
    const iss = state.issues.find(i => i.issue_id === issueId);
    if (!iss) return json(404, {error: "issue not found"});
    if (iss.status === "released") return json(409, {error: "issue already released"});
    const seatId = String(body.seat_id || "").trim();
    const seat = seatId ? state.seats.find(s => s.seat_id === seatId) : null;
    if (seatId && !seat) return json(404, {error: "seat is not provisioned"});
    if (seat && iss.zone === "secure" && seat.zone === "open") return json(403, {error: "direct secure-to-open write down is forbidden without declassification"});
    const resRaw = String(body.resolution || "not_needed").trim();
    const resKind = resRaw === "completed" || resRaw === "verified" ? "completed" : (resRaw === "duplicate" ? "duplicate" : "not_needed");
    if (resKind === "completed") {
      const linkedCase = iss.active_case_id ? state.cases.find(c => c.case_id === iss.active_case_id) : null;
      const caseVerified = Boolean(linkedCase && !linkedCase.aborted && (linkedCase.state === "verified" || linkedCase.state === "closed"));
      if (!caseVerified && !iss.externally_verified) {
        return json(409, {error: "cannot close issue as completed until its linked case is verified/closed or external PR verification is recorded"});
      }
    }
    const nextStatus = resKind === "completed" ? "verified" : "wontfix";
    let comment = String(body.comment || "").trim();
    let commentSource = "operator";
    if (!comment) {
      const actor = seat ? `전담 에이전트 ${seat.seat_id} (${seat.delegate})` : "NERV 코디네이터";
      comment = resKind === "completed"
        ? `[${actor}] 요청하신 사항의 조치 및 검증이 완료되어 본 이슈(${iss.issue_id})를 해결 완료로 종결합니다.`
        : `[${actor}] 검토 결과 별도 코드 변경 케이스 개설 없이 현행 동작/설정 범위에서 안내 가능한 사안으로 확인되어 본 이슈(${iss.issue_id})를 종결합니다.`;
      commentSource = seat ? "delegate_consult" : "seat_template";
    }
    if (body.push_external && /(sk-[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{10,}|\.corp\.internal)/.test(comment)) {
      return json(422, {error: "outbound issue comment blocked by declassification secret scanner"});
    }
    iss.status = nextStatus;
    iss.resolution_kind = resKind;
    iss.resolution_note = comment;
    iss.closed_by_seat = seat ? seat.seat_id : "manager";
    const pushedExt = Boolean(body.push_external && iss.external_ref);
    broadcast({type: "issue.updated", zone: iss.zone, data: {issue_id: iss.issue_id, status: iss.status}});
    return json(200, {
      issue: iss, comment, comment_source: commentSource,
      pushed_external: pushedExt, connector_used: pushedExt ? "github-orders" : "", externally_closed: pushedExt
    });
  }

  function askDemoSeat(seatId, body) {
    const seat = state.seats.find(s => s.seat_id === seatId);
    if (!seat) return json(404, {error: "seat is not provisioned"});
    const q = String(body.question || "").trim();
    if (!q) return json(400, {error: "question is required"});
    const session = String(body.session_id || "default").trim() || "default";
    const list = (state.seatInquiries[seatId] ||= []);
    const sessionCount = list.filter(x => x.session_id === session).length;
    const ctx = body.context && typeof body.context === "object" ? body.context : null;
    const focusedId = String(ctx?.focused_id || "").trim();
    const focusedKind = String(ctx?.focused_kind || "").trim();
    const pageName = String(ctx?.page || "").trim();
    let answer = `[${seatId} / 세션 ${session} 응답 #${sessionCount + 1}] 담당 범위(${(seat.allowed_namespaces || []).join(", ")}) 및 직무 보관함 원칙을 기준으로 확인했습니다. 요청하신 사안은 무중단 하위호환 범위를 유지한 채 즉시 대응 가능합니다.`;
    let changeSummary = "";
    let changePath = "";
    let changeTarget = focusedId;
    let uiCommands = [];

    if (ctx) {
      const wantsFill = /채워|세팅|예시.*입력|입력.*예시|초안.*넣|fill/i.test(q);
      const wantsTour = /순서|절차|튜토리얼|온보딩|어떻게 시작|단계별|walkthrough|tour/i.test(q);
      const wantsGuide = /어디|설정|메뉴|안내|위치|where|guide/i.test(q);
      const wantsWhy = /왜|막혔|이유|원인|blocker|why|stuck/i.test(q);
      const wantsFix = /고쳐|수정|바꿔|해결|반영|fix|update|change/i.test(q);
      const relRow = focusedId ? state.releases.find(r => r.release.release_id === focusedId) : null;
      const caseRow = focusedId ? state.cases.find(c => c.case_id === focusedId) : null;
      const stageRow = focusedId && focusedKind === "stage" ? state.projects.find(p => p.project_id === focusedId) : null;
      const artRow = focusedId && focusedKind === "artifact"
        ? state.artifacts.find(a => `${a.artifact_uri}@v${a.version}` === focusedId || a.artifact_uri === focusedId)
        : null;
      if (wantsTour) {
        answer = "NERV 기본 운영 흐름을 3단계 화면 투어로 안내해 드립니다. 각 단계에서 '다음' 버튼을 눌러 따라와 주세요.\n1. 설정에서 Git 저장소 등록\n2. 릴리즈 화면에서 배포 대상 구성\n3. 새 릴리즈 등록 및 검증 확인";
        uiCommands = [
          {type: "navigate", path: "/settings"},
          {type: "attention", selector: "#add-repo-btn", style: "spotlight", message: "1단계: 먼저 설정 및 진단 화면에서 작업할 Git 저장소를 등록합니다."},
          {type: "navigate", path: "/releases"},
          {type: "attention", selector: "#rel-tab-projects", style: "spotlight", message: "2단계: 배포 대상 관리 탭에서 저장소별 환경과 검증 정책을 구성합니다."},
          {type: "attention", selector: "#new-rel-project", style: "coachmark", message: "3단계: 배포 대상을 선택해 새 릴리즈를 등록하고 검증 관문을 관리합니다."}
        ];
      } else if (wantsFill) {
        if (ctx.path === "/companions" || ctx.path === "/seats") {
          answer = "담당 에이전트 등록 폼에 예시 값을 채워 두었습니다. 내용을 확인한 뒤 등록 버튼을 눌러 완료해 주세요.";
          uiCommands = [
            {type: "fill", fields: {"#new-seat-id": "payments-qa", "#new-seat-ns": "services/payments/**", "#new-seat-responsibility": "결제 API 회귀 테스트 및 릴리즈 품질 검증 담당"}},
            {type: "attention", selector: "#submit-new-seat", style: "coachmark", message: "예시 값을 채웠습니다. 내용을 검토한 뒤 이 버튼으로 등록하세요."}
          ];
        } else if (ctx.path === "/settings") {
          answer = "워크스페이스 구성 폼에 예시 값을 채워 두었습니다. 저장소와 에이전트 할당을 확인한 뒤 저장해 주세요.";
          uiCommands = [
            {type: "fill", fields: {"#workspace-name": "커머스팀", "#workspace-id": "commerce-team"}},
            {type: "attention", selector: "#workspace-form", style: "coachmark", message: "예시 값을 채웠습니다. 검토 후 저장해 주세요."}
          ];
        } else {
          answer = "새 케이스 등록 폼에 예시 값을 채워 두었습니다. 목표와 상세 설명을 확인한 뒤 등록 버튼을 눌러 주세요.";
          uiCommands = [
            {type: "navigate", path: "/cases"},
            {type: "fill", fields: {"#new-case-goal": "결제 API 타임아웃 재현 및 재시도 정책 보완", "#new-case-details": "- 증상: 외부 PG 응답 지연 시 504 오류 발생\n- 목표: 타임아웃 5초 분리 및 멱등 재시도 테스트 추가"}},
            {type: "attention", selector: "#submit-new-case", style: "coachmark", message: "예시 값을 채워 두었습니다. 내용을 확인한 뒤 이 버튼으로 케이스를 생성하세요."}
          ];
        }
      } else if (/스캔라인|scanline|해저드|hazard/i.test(q)) {
        answer = "설정 및 진단 화면의 화면 표시 영역에서 HUD 스캔라인 토글(#scanline-toggle)로 화면을 가로질러 내려가는 주황색 스캔라인 효과를 켜거나 끌 수 있습니다.";
        uiCommands = [
          {type: "navigate", path: "/settings"},
          {type: "attention", selector: "#scanline-toggle", style: "spotlight", message: "이 스위치로 화면을 지나가는 주황색 HUD 스캔라인 표시 여부를 즉시 전환할 수 있습니다.", position: "bottom"}
        ];
      } else if (wantsGuide && /산출물|위키|허브|artifact|hub/i.test(q)) {
        answer = "산출물 위키(/hub)에서 좌측 경로 트리·검색으로 문서를 찾고, 우측 마크다운 본문과 하단 파생 계보 그래프를 확인할 수 있습니다.";
        uiCommands = [
          {type: "navigate", path: "/hub"},
          {type: "attention", selector: "#hub-wiki-search", style: "spotlight", message: "여기서 제목·경로·케이스 ID로 산출물 문서를 즉시 검색할 수 있습니다.", position: "bottom"}
        ];
      } else if (wantsGuide && /워크스페이스|workspace/i.test(q)) {
        answer = "좌상단 워크스페이스 선택기에서 작업 범위를 전환할 수 있습니다.";
        uiCommands = [{type: "attention", selector: "#active-workspace", style: "spotlight", message: "여기에서 워크스페이스를 전환하거나 노드 전체로 돌아갈 수 있습니다.", position: "bottom"}];
      } else if (wantsGuide && /설정|저장소|커넥터|settings/i.test(q)) {
        answer = "좌측 하단 설정 및 진단 메뉴로 이동하면 저장소, 커넥터, 워크스페이스, 사용자를 관리할 수 있습니다.";
        uiCommands = [
          {type: "navigate", path: "/settings"},
          {type: "attention", selector: "#open-settings", style: "spotlight", message: "설정 및 진단 화면에서 저장소, 커넥터, 워크스페이스, 사용자를 관리합니다.", position: "top"}
        ];
      } else if (!focusedId && (wantsWhy || wantsFix)) {
        answer = `지금 ${pageName || "현재 화면"}에 계신데 어떤 항목을 말씀하시는지 확실하지 않습니다. 대상 카드나 행(예: REL-... 또는 CASE-...)을 클릭한 뒤 다시 물어보시거나 ID를 알려 주세요.`;
      } else if (relRow) {
        const blockers = relRow.readiness?.blockers || [];
        if (wantsFix) {
          changeSummary = `${focusedId}의 미완료 검증 관문 메모를 갱신하고 재검토 준비 상태로 정리했습니다.`;
          changePath = "/releases";
          answer = `${changeSummary}\n\n요청하신 부분만 반영했으며, 배포 승인이나 다음 단계로 자동 진행하지 않았습니다.`;
          uiCommands = [{type: "attention", target_id: focusedId, style: "coachmark", message: changeSummary}];
        } else if (wantsWhy) {
          answer = blockers.length
            ? `${focusedId}가 막혀 있는 원인:\n- ${blockers.join("\n- ")}\n\n필요하시면 "고쳐 줘"라고 말씀해 주세요.`
            : `${focusedId}는 현재 차단 항목이 없습니다 (상태: ${relRow.release.state}).`;
          uiCommands = [{type: "attention", target_id: focusedId, style: "spotlight", message: blockers.length ? `${focusedId} 차단 사유: ${blockers[0]}` : `${focusedId}는 현재 차단 항목이 없습니다.`}];
        } else {
          answer = `${focusedId} (${relRow.release.version}, 상태: ${relRow.release.state}) 기준으로 확인했습니다. ${blockers.length ? "현재 차단 사유 " + blockers.length + "건이 있습니다." : "배포 준비 조건을 충족했습니다."}`;
        }
      } else if (caseRow) {
        if (wantsFix) {
          changeSummary = `${focusedId}의 작업 목표와 검증 메모를 요청에 맞게 보완했습니다.`;
          changePath = "/cases/" + encodeURIComponent(focusedId);
          answer = `${changeSummary}\n\n요청하신 부분만 수정했고, 다음 단계는 자동으로 진행하지 않았습니다.`;
        } else if (wantsWhy) {
          const blockedNodes = (caseRow.dag_nodes || []).filter(n => n.status === "blocked").map(n => n.label);
          answer = blockedNodes.length
            ? `${focusedId}가 막혀 있는 원인: 대기 중인 선행 결정/게이트(${blockedNodes.join(", ")})가 아직 승인되지 않았습니다.`
            : `${focusedId} (상태: ${caseRow.state})는 현재 차단된 선행 게이트 없이 진행 중입니다 (${caseRow.gates_passed}/${caseRow.gates_total} 통과).`;
        } else {
          answer = `${focusedId} (${caseRow.goal}) 맥락을 확인했습니다. 필요한 조치나 질문을 이어서 말씀해 주세요.`;
        }
      } else if (artRow) {
        const ref = `${artRow.artifact_uri}@v${artRow.version}`;
        const derivedText = (artRow.derived_from || []).length ? artRow.derived_from.join(", ") : "없음 (최상위 정본)";
        const flags = [artRow.tainted ? "tainted" : "", artRow.stale ? "stale" : ""].filter(Boolean).join(", ") || "정상";
        answer = `산출물 **${artRow.title}** (\`${ref}\`)을 확인했습니다.\n- 출처 구역: \`${artRow.origin_zone}\` · 작성 에이전트: \`${artRow.producer_seat || "—"}\` · 케이스: \`${artRow.source_case_id || "—"}\`\n- 상태: ${flags} · 파생 원본: ${derivedText}`;
      } else if (stageRow) {
        answer = `배포 스테이지 **${stageRow.name || stageRow.project_id}** (\`${stageRow.project_id}\`) 설정을 확인했습니다.\n- 대상 저장소: \`${stageRow.repo_id}\` · 환경: \`${stageRow.default_environment || stageRow.default_env || "production"}\` · 검증 관문: ${(stageRow.milestones || []).length}건`;
      } else if (focusedId) {
        if (wantsFix) {
          changeSummary = `${focusedId} (${focusedKind || pageName || "항목"}) 요청 사항을 반영했습니다.`;
          changePath = String(ctx.path || "");
          answer = `${changeSummary}\n\n요청한 변경만 적용했으며 다음 단계는 자동으로 실행하지 않았습니다.`;
        } else {
          answer = `${focusedId} (${pageName || "현재 화면"}) 기준으로 확인했습니다. 추가 설명이나 수정이 필요하면 말씀해 주세요.`;
        }
      }
    }

    const inq = {
      inquiry_id: `inq_seat_${seatId}_${list.length + 1}`,
      seat_id: seatId,
      session_id: session,
      zone: seat.zone,
      delegate: seat.delegate,
      question: q,
      answer,
      change_summary: changeSummary || undefined,
      change_path: changePath || undefined,
      change_target: changeTarget || undefined,
      thinking: ctx ? `현재 화면(${pageName || ctx.path || "/"})과 포커스 항목(${focusedId || "없음"})을 기준으로 NERV 상태를 확인했습니다.` : undefined,
      tool_calls: ctx ? [
        focusedId && focusedKind === "artifact"
          ? `[tool] nerv_hub_overview {"artifact_uri":"${focusedId}"}`
          : focusedId && focusedKind === "stage"
          ? `[tool] nerv_workspace_overview {}`
          : focusedId && focusedId.startsWith("REL-")
          ? `[tool] nerv_release_overview {"release_id":"${focusedId}"}`
          : focusedId && focusedId.startsWith("CASE-")
          ? `[tool] nerv_case_overview {"case_id":"${focusedId}"}`
          : `[tool] nerv_system_guide {"topic":"all"}`,
        ...(uiCommands.length ? [`[tool] nerv_ui_guide {"commands":${uiCommands.length}}`] : [])
      ] : undefined,
      ui_commands: uiCommands.length ? uiCommands : undefined,
      source: "delegate_consult",
      asked_at: new Date().toISOString()
    };
    if (q.startsWith("Propose a release plan for repository ")) {
      const rawScope=q.match(/release scope as data: ([^\n]+)/);
      const scope=rawScope ? JSON.parse(rawScope[1]) : {};
      const covers=[...(scope.cases||[]),...(scope.issues||[])].map(item=>item.id);
      inq.answer = JSON.stringify({title:seat.repo_id+" 릴리즈",milestones:[{description:"저장소 회귀 테스트 실행",covers},{description:"스테이징 배포 검증",covers:[]}]});
    }
    list.push(inq);
    broadcast({type: "seat.inquired", zone: seat.zone, data: {seat_id: seatId, session_id: session}});
    return json(200, inq);
  }

  function steerDemoCase(caseId, body) {
    const c = state.cases.find(x => x.case_id === caseId);
    if (!c) return json(404, {error: "case not found"});
    if (c.state === "verified" || c.state === "closed" || c.aborted) {
      return json(409, {error: "cannot steer or interrupt an already verified or closed case"});
    }
    const action = String(body.action || "nudge").trim();
    const directive = String(body.directive || "").trim();
    if ((action === "nudge" || action === "interrupt_and_steer") && !directive) {
      return json(400, {error: "steering directive message is required"});
    }
    const seatId = String(body.seat_id || "").trim();
    const seat = seatId ? state.seats.find(s => s.seat_id === seatId) : null;
    if (seatId && !seat) return json(404, {error: "seat is not provisioned"});
    if (seat && c.zone === "secure" && seat.zone === "open") {
      return json(403, {error: "direct secure-to-open write down is forbidden without declassification"});
    }
    const prevState = c.state;
    const interrupted = [];
    if (action === "interrupt" || action === "interrupt_and_steer") {
      for (const ag of state.agents) {
        if (ag.active_case_id === caseId) {
          interrupted.push(`run_${caseId}_${ag.delegate}`);
          if (ag.live_output) {
            (state.caseOutputs[caseId] ||= []).push({
              output_id: `out_halt_${caseId}_${Date.now()}`,
              case_id: caseId,
              task_id: ag.live_task_id || "t1_impl",
              seat_id: ag.live_seat_id || seatId || "orders-api",
              delegate: ag.delegate,
              zone: c.zone,
              mode: "execute",
              status: "interrupted",
              request_summary: String(ag.live_request_summary || c.goal || "").trim(),
              request_prompt: String(ag.live_request_prompt || ag.live_request_summary || c.goal || "").trim(),
              headline: lastLineOf(ag.live_output),
              excerpt: ag.live_output,
              created_at: new Date().toISOString()
            });
          }
          delete ag.active_case_id;
          delete ag.live_output;
          delete ag.live_request_summary;
          delete ag.live_request_prompt;
        }
      }
      c.state = "coordinating";
      if (c.forecast) c.forecast.hill_position = "coordinating";
      broadcast({type: "hill.moved", case_id: caseId, zone: c.zone, data: {from: prevState, to: "coordinating"}});
    }
    if (directive) {
      const ackSeat = seat ? seat.seat_id : "orders-api";
      const ackDel = seat ? seat.delegate : "codex";
      (state.caseOutputs[caseId] ||= []).push({
        output_id: `out_steer_${caseId}_${Date.now()}`,
        case_id: caseId,
        task_id: "steering_realign",
        seat_id: ackSeat,
        delegate: ackDel,
        zone: c.zone,
        mode: "investigate",
        status: "completed",
        request_summary: `[관리자 방향 교정 지시] ${directive}`,
        request_prompt: `[관리자 실시간 방향 교정 지시 - 최우선 준수]\n- [${ackSeat} 대상 지시] ${directive}\nCase Goal: ${c.goal}`,
        headline: `관리자 교정 지시 반영 완료: ${directive}`,
        excerpt: `[방향 재정렬 응답 - ${ackSeat}]\n수신 지시: "${directive}"\n기존 접근을 보류하고 지시하신 제약 범위 안에서 실행 계획을 재구성했습니다.`,
        created_at: new Date().toISOString()
      });
    }
    let pinned = false;
    if (body.pin_to_dossier && seat && directive) {
      const dos = (state.dossiers[seat.seat_id] ||= {
        seat_id: seat.seat_id, zone: seat.zone, dream_revision: 0, active_tokens: 120,
        budgets: {max_active_tokens: 4096}, maturity: {completed_cases: 1, verified_artifacts: 1},
        standing_corrections: [], semantic_principles: []
      });
      dos.standing_corrections = dos.standing_corrections || [];
      dos.standing_corrections.push({
        id: "cor_steer_" + (dos.standing_corrections.length + 1),
        pinned: true,
        source_zone: c.zone,
        from_decision: "steer:" + caseId,
        rule: directive
      });
      pinned = true;
    }
    const sess = String(body.session_id || ("case-" + caseId)).trim() || ("case-" + caseId);
    const ack = action === "interrupt" && !directive
      ? `실행 중이던 작업을 즉시 중단하고 케이스(${caseId})를 조율 대기 상태로 전환했습니다.`
      : (seat
        ? `[${seat.seat_id} 지시 반영] "${directive}" 기준에 맞춰 다음 조사 및 구현 범위를 즉시 조정합니다.`
        : `케이스(${caseId}) 공통 스티어링 지시로 등록되어 이후 모든 에이전트 실행에 최우선 주입됩니다.`);
    if (seat && directive) {
      (state.seatInquiries[seat.seat_id] ||= []).push({
        inquiry_id: `inq_steer_${caseId}_${Date.now()}`,
        seat_id: seat.seat_id,
        session_id: sess,
        zone: seat.zone,
        delegate: seat.delegate,
        question: `[케이스 ${caseId} 스티어링] ${directive}`,
        answer: ack,
        source: "delegate_consult",
        asked_at: new Date().toISOString()
      });
    }
    const list = (state.caseSteering[caseId] ||= []);
    const entry = {
      steer_id: `steer_${caseId}_${list.length + 1}`,
      case_id: caseId,
      seat_id: seat ? seat.seat_id : "",
      session_id: sess,
      zone: c.zone,
      action,
      directive,
      agent_ack: ack,
      ack_source: action === "interrupt" && !directive ? "interrupt_halt" : "delegate_consult",
      pinned_to_dossier: pinned,
      interrupted_run_ids: interrupted,
      previous_state: prevState,
      resulting_state: c.state,
      created_at: new Date().toISOString()
    };
    list.push(entry);
    broadcast({type: "case.steered", case_id: caseId, zone: c.zone, data: {action, seat_id: entry.seat_id}});
    return json(200, {entry, interrupted_count: interrupted.length, resulting_state: c.state});
  }

  function tokenOf(init) {
    try {
      let raw = (new Headers(init.headers || {}).get("X-Nerv-Token") || "").trim();
      if (raw.startsWith("{")) {
        const obj = JSON.parse(raw);
        raw = String(obj.secure_token || obj.open_token || raw).trim();
      }
      return raw;
    } catch { return ""; }
  }
  async function handle(path, params, init) {
    await ready;
    const method = String(init.method || "GET").toUpperCase();
    if (method === "GET" && path === "/auth/options") {
      return json(200, {oidc: false});
    }
    const role = TOKENS[tokenOf(init)];
    if (!role) return json(401, {error: "missing or invalid session token"});
    if (method === "POST" && path === "/api/logout") {
      return json(200, {ok: true});
    }
    if (method === "POST" && path === "/api/stream/ticket") {
      const zt = zoneFor(role, params);
      if (zt.error) return json(zt.status, {error: zt.error});
      return issueTicket(role, zt.zone);
    }
    if (method !== "GET") {
      if (role !== "manager") return json(403, {error: "mutation requires secure manager session token"});
      const relAttMatch = /^\/api\/releases\/([^/]+)\/milestones\/([^/]+)\/attachments$/.exec(path);
      if (method === "POST" && relAttMatch && typeof FormData !== "undefined" && init.body instanceof FormData) {
        const rid = decodeURIComponent(relAttMatch[1]);
        const msId = decodeURIComponent(relAttMatch[2]);
        const row = state.releases.find(r => r.release.release_id === rid);
        if (!row) return json(404, {error: "release not found"});
        const ms = (row.release.test_schedule || []).find(m => m.milestone_id === msId);
        if (!ms) return json(404, {error: "milestone not found"});
        const file = init.body.get("file");
        const titleVal = String(init.body.get("title") || "").trim();
        if (!file || typeof file === "string") return json(400, {error: "file is required"});
        const attId = "att-up-" + Date.now().toString(36);
        const url = URL.createObjectURL(file);
        const att = {
          id: attId,
          title: titleVal || file.name || "첨부파일",
          url,
          filename: file.name || "attachment",
          content_type: file.type || "application/octet-stream",
          size_bytes: file.size || 0,
          added_by: "demo-manager",
          created_at: new Date().toISOString()
        };
        ms.attachments = Array.isArray(ms.attachments) ? ms.attachments : [];
        ms.attachments.push(att);
        broadcast({type: "release.test_updated", zone: "secure", data: {release_id: rid}});
        return json(201, {attachment: att, release: row.release});
      }
      let body = {};
      try { if (init.body) body = JSON.parse(init.body); } catch { return json(400, {error: "invalid JSON body"}); }

      if ((path === "/api/capabilities/preview" || path === "/api/setup/capabilities/preview" || path === "/api/capabilities") && (method === "POST" || method === "PUT")) {
        const z = params.get("zone") || body.zone || "secure";
        const wsId = params.get("workspace_id") || body.workspace_id || "nerv";
        const modeVal = body.mode || (path.startsWith("/api/setup/") ? "initial" : "workspace");
        state.capState = state.capState || {
          revision: "demo-cap-v1",
          enabled: { repo: true, seats: true, connector: true, stages: true },
          providers: { "pr.provider": "github-orders", "ci.provider": "github-orders" },
        };
        if (body.changes && typeof body.changes === "object") {
          if (body.expected_revision && body.expected_revision !== state.capState.revision) {
            return json(409, { error: "catalog changed", code: "revision_conflict" });
          }
          const nextEnabled = { ...state.capState.enabled };
          const nextProviders = { ...state.capState.providers };
          for (const [fid, patch] of Object.entries(body.changes)) {
            if (typeof patch?.enabled === "boolean") nextEnabled[fid] = patch.enabled;
            if (patch?.providers && typeof patch.providers === "object") {
              Object.assign(nextProviders, patch.providers);
            }
          }
          const affected = [];
          const diagnostics = [];
          if (!nextEnabled.repo && nextEnabled.stages) {
            affected.push("stages");
            diagnostics.push({
              code: "missing_capability",
              severity: "warning",
              feature_id: "stages",
              capability: "repository.git",
              message: "Disabling Git repository affects PR and back-merge automation; generic stages remain available.",
              action_path: "/settings",
            });
          }
          const valid = diagnostics.every(d => d.severity !== "error");
          const applied = method === "PUT" && path === "/api/capabilities" && valid;
          if (applied) {
            state.capState.enabled = nextEnabled;
            state.capState.providers = nextProviders;
            state.capState.revision = "demo-cap-v" + (Date.now() % 10000);
          }
          const mkFeat = (id, order, uiExtIds, extra = {}) => ({
            id, version: "1.0.0", modes: ["initial", "workspace"], order,
            configurable: true,
            desired_state: nextEnabled[id] ? "enabled" : "disabled",
            effective_state: nextEnabled[id] ? "enabled" : "disabled",
            ui_extension_ids: uiExtIds,
            permissions: [],
            reasons: diagnostics.filter(d => d.feature_id === id),
            ...extra,
          });
          return json(200, {
            contract_version: 1,
            revision: state.capState.revision,
            mode: modeVal,
            zone: z,
            workspace_id: wsId,
            valid,
            applied,
            affected,
            diagnostics,
            granted_permissions: [],
            features: [
              mkFeat("repo", 10, [], { provides: [{ capability: "repository.git", version: "1.0.0" }] }),
              mkFeat("seats", 20, ["seats"], { provides: [{ capability: "companion.manage", version: "1.0.0" }] }),
              mkFeat("connector", 30, [], {
                provides: [{ capability: "pr.provider", version: "1.0.0" }, { capability: "ci.provider", version: "1.0.0" }],
                providers: [
                  { id: "github-orders", label: "GitHub (acme/orders-service)", capabilities: ["pr.provider", "ci.provider"] },
                  { id: "gitlab-orders", label: "GitLab (acme/orders-service)", capabilities: ["pr.provider", "ci.provider"] },
                ],
                current_providers: { ...nextProviders },
              }),
              mkFeat("stages", 40, ["releases"], { provides: [{ capability: "stage.manage", version: "1.0.0" }] }),
            ],
          });
        }
        const selected = Array.isArray(body.selected_features) ? body.selected_features : [];
        const chosenProviders = (body.provider_choices && typeof body.provider_choices === "object") ? body.provider_choices : {};
        const stageKind = String(body.stage_kind || "software").trim().toLowerCase();
        const repoCfg = state.settings?.repos;
        const hasExistingRepo = Array.isArray(repoCfg) ? repoCfg.length > 0 : Object.keys(repoCfg || {}).length > 0;
        const hasRepo = selected.includes("repo") || hasExistingRepo;
        const stagesBlocked = selected.includes("stages") && stageKind === "software" && !hasRepo;
        const features = [
          {
            id: "repo", version: "1.0.0", modes: ["initial", "workspace", "join_cluster"], order: 10,
            provides: [{capability: "git.repository", version: "1"}], requires: [], optional: [], conflicts: [],
            effective_state: selected.includes("repo") ? "enabled" : "disabled", reasons: [], later_path: "/settings",
          },
          {
            id: "seats", version: "1.0.0", modes: ["initial", "workspace", "join_cluster"], order: 20,
            provides: [{capability: "companion.seats", version: "1"}], requires: [], optional: [], conflicts: [],
            effective_state: selected.includes("seats") ? "enabled" : "disabled", reasons: [], later_path: "/companions",
          },
          {
            id: "connector", version: "1.0.0", modes: ["initial", "workspace"], order: 30,
            provides: [{capability: "pr.provider", version: "1"}, {capability: "ci.provider", version: "1"}],
            requires: [], optional: [], conflicts: [],
            providers: [
              {id: "github-orders", label: "GitHub (acme/orders-service)", capabilities: ["pr.provider", "ci.provider"]},
              {id: "gitlab-orders", label: "GitLab (acme/orders-service)", capabilities: ["pr.provider", "ci.provider"]},
            ],
            effective_state: selected.includes("connector") ? "enabled" : "disabled", reasons: [], later_path: "/settings",
          },
          {
            id: "stages", version: "1.0.0", modes: ["initial", "workspace"], order: 40,
            provides: [{capability: "release.stages", version: "1"}], requires: [], optional: [], conflicts: [],
            conditional_requires: [
              {when: "pr_automation", requires: [{capability: "pr.provider", version: "1"}]},
              {when: "backmerge", requires: [{capability: "pr.provider", version: "1"}]},
              {when: "ci", requires: [{capability: "ci.provider", version: "1"}]},
            ],
            effective_state: stagesBlocked ? "blocked" : (selected.includes("stages") ? "enabled" : "disabled"),
            reasons: stagesBlocked ? [{code: "missing_repository", message: "Software delivery requires a connected repository.", feature_id: "repo", action_path: "/settings"}] : [],
            later_path: "/releases/stages",
          },
        ];
        const missingProvider = selected.includes("connector") && !chosenProviders["pr.provider"];
        return json(200, {
          contract_version: 1,
          revision: "demo-cap-v1",
          mode: modeVal,
          zone: z,
          workspace_id: wsId,
          valid: !stagesBlocked && !missingProvider,
          applied: false,
          features,
          diagnostics: stagesBlocked
            ? [{code: "missing_repository", message: "Software delivery stage requires a Git repository."}]
            : (missingProvider ? [{code: "provider_choice_required", message: "Explicitly choose a provider for pr.provider."}] : []),
        });
      }

      if (path === "/api/agents/quota/refresh" && method === "POST") {
        const zt = zoneFor(role, params);
        if (zt.error) return json(zt.status, {error: zt.error});
        const z = zt.zone;
        if (role !== "manager" || z !== "secure") return json(403, {error: "forbidden"});
        const rtId = String(body?.runtime_id || "").trim();
        if (!rtId) return json(400, {error: "invalid runtime_id"});
        const target = byZone(state.agents, z).find(a => a.runtime_id === rtId);
        if (!target) return json(404, {error: "runtime not found"});
        const nowIso = new Date().toISOString();
        const prev = target.provider_quota;
        if (!prev || prev.status === "unsupported") {
          return json(200, {
            runtime_id: rtId,
            provider_quota: {
              status: "unsupported", source: prev?.source || null, observed_at: null,
              stale: false, can_refresh: false, retry_at: null, windows: []
            }
          });
        }
        if (prev.status === "auth_expired") {
          target.provider_quota = {
            ...prev,
            status: "auth_expired",
            stale: Boolean(prev.observed_at),
            can_refresh: true
          };
          return json(200, {runtime_id: rtId, provider_quota: target.provider_quota});
        }
        const nextWindows = (prev.windows || []).map((w, i) => {
          if (i === 0 && typeof w.remaining_pct === "number") {
            const nextPct = w.remaining_pct === 0 ? 0 : Math.min(100, Math.round((w.remaining_pct + 5.5) * 10) / 10);
            return {...w, remaining_pct: nextPct};
          }
          return w;
        });
        target.provider_quota = {
          ...prev,
          status: "ok",
          observed_at: nowIso,
          stale: false,
          can_refresh: true,
          retry_at: null,
          windows: nextWindows
        };
        return json(200, {runtime_id: rtId, provider_quota: target.provider_quota});
      }

      if (path === "/api/users" && method === "PUT") {
        const subject = String(body.subject || "").trim();
        const userRole = String(body.role || "viewer").trim();
        const scope = userRole === "admin" ? "secure" : String(body.scope || "open").trim();
        if (!subject) return json(400, {error: "subject is required"});
        const entry = {issuer: body.issuer || state.usersIssuer, subject, role: userRole, scope, managed_seats:body.managed_seats || []};
        const idx = state.users.findIndex(u => u.subject === subject && u.issuer === entry.issuer);
        if (idx >= 0) state.users[idx] = entry;
        else state.users.push(entry);
        return json(200, {user: entry, users: state.users});
      }
      if (path === "/api/users" && method === "DELETE") {
        const subject = String(body.subject || "").trim();
        state.users = state.users.filter(u => u.subject !== subject || u.issuer !== body.issuer);
        return json(200, {revoked: true, subject});
      }
      if (path === "/api/users/end-sessions" && method === "POST") {
        const subject = String(body.subject || "").trim();
        return json(200, {ended: true, subject});
      }
      if (path === "/api/remote-handoffs" && method === "POST") {
        const id = String(body.id || "").trim();
        const node = String(body.node || "").trim();
        const act = String(body.action || "").trim();
        const idx = state.remoteHandoffs.findIndex(h => h.id === id && (!node || h.node === node));
        if (idx < 0) return json(404, {error: "remote handoff not found"});
        const job = state.remoteHandoffs[idx];
        if (act === "approve") {
          job.status = "review";
          job.draft = `에이전트 분석 초안: ${job.seat} 담당 에이전트가 원격 요청("${job.request}")을 검토했습니다.\n예상 산출물(${job.expected})을 기준으로 원 세션(${job.node} / ${job.parent})에 회신할 내용을 검토 후 전송해 주세요.`;
          broadcast({type: "node.catalog.changed", zone: job.zone, data: {id: job.id, status: job.status}});
          return json(200, {ok: true, request: job});
        }
        if (act === "release" || act === "reject") {
          state.remoteHandoffs.splice(idx, 1);
          broadcast({type: "node.catalog.changed", zone: job.zone, data: {id: job.id, action: act}});
          return json(200, {ok: true, action: act, id: job.id});
        }
        return json(400, {error: "unsupported remote handoff action"});
      }
      const patchRelMatch = /^\/api\/releases\/([^/]+)$/.exec(path);
      if (method === "PATCH" && patchRelMatch) {
        const rid = decodeURIComponent(patchRelMatch[1]);
        const row = state.releases.find(r => r.release.release_id === rid);
        if (!row) return json(404, {error: "release not found"});
        if (row.release.state === "released" || row.release.state === "rolled_back") {
          return json(409, {error: "cannot modify finalized release"});
        }
        const rel = row.release;
        const issues = typeof body.issues_csv === "string" ? splitCsv(body.issues_csv) : body.included_issues || rel.included_issues || [];
        const issueError = demoReleaseIssueError(issues, rel.zone || "secure");
        if (issueError) return issueError;
        if (typeof body.version === "string" && body.version.trim()) rel.version = body.version.trim();
        if (typeof body.title === "string" && body.title.trim()) rel.title = body.title.trim();
        if (typeof body.release_date === "string" && body.release_date.trim()) rel.release_date = body.release_date.trim();
        if (typeof body.freeze_date === "string" && body.freeze_date.trim()) rel.freeze_date = body.freeze_date.trim();
        rel.deployment = rel.deployment || {};
        if (typeof body.candidate_sha === "string") rel.deployment.candidate_sha = body.candidate_sha.trim();
        if (typeof body.rollback_ref === "string") rel.deployment.rollback_ref = body.rollback_ref.trim();
        if (typeof body.connector === "string") rel.deployment.connector = body.connector.trim();
        if (typeof body.deploy_case_id === "string") rel.deployment.deploy_case_id = body.deploy_case_id.trim();
        if (typeof body.workflows_csv === "string") {
          rel.deployment.required_workflows = body.workflows_csv.split(",").map(s => s.trim()).filter(Boolean);
        }
        if (typeof body.cases_csv === "string") {
          rel.included_cases = body.cases_csv.split(",").map(s => s.trim()).filter(Boolean);
        }
        rel.included_issues = issues;
        rel.state = "planning";
        rel.deployment.deploy_decision_id = "";
        for (const ms of (rel.test_schedule || [])) {
          ms.status = "pending";
          ms.completed_at = "";
          ms.artifact_uri = "";
          ms.waive_decision_id = "";
          if (rel.release_date) ms.planned_date = rel.release_date;
        }
        recomputeDemoReleaseReadiness(row);
        broadcast({type: "release.updated", zone: rel.zone, data: {release_id: rid}});
        return json(200, {release: rel});
      }

      const pruneMatch = /^\/api\/seats\/([^/]+)\/dossier\/([^/]+)$/.exec(path);
      if (method === "DELETE" && pruneMatch) {
        const zr = zoneFor(role, params);
        if (zr.error) return json(zr.status, {error: zr.error});
        return pruneDossier(decodeURIComponent(pruneMatch[1]), decodeURIComponent(pruneMatch[2]), zr.zone);
      }
      const delSeatMatch = /^\/api\/seats\/([^/]+)$/.exec(path);
      if (method === "DELETE" && delSeatMatch) {
        const sid = decodeURIComponent(delSeatMatch[1]);
        const idx = state.seats.findIndex(s => s.seat_id === sid);
        if (idx < 0) return json(404, {error: "seat not found"});
        const removed = state.seats.splice(idx, 1)[0];
        broadcast({type: "seat.retired", zone: removed.zone, data: {seat_id: sid}});
        return json(200, {deleted: true, seat_id: sid});
      }
      const deployMatch = /^\/api\/releases\/([^/]+)\/deploy$/.exec(path);
      if (method === "POST" && deployMatch) return deployDemoRelease(decodeURIComponent(deployMatch[1]));
      const rollbackMatch = /^\/api\/releases\/([^/]+)\/rollback$/.exec(path);
      if (method === "POST" && rollbackMatch) return rollbackDemoRelease(decodeURIComponent(rollbackMatch[1]));
      const relDocsMatch = /^\/api\/releases\/([^/]+)\/docs$/.exec(path);
      if (method === "POST" && relDocsMatch) return publishDemoReleaseDoc(decodeURIComponent(relDocsMatch[1]), body);
      const relTestsMatch = /^\/api\/releases\/([^/]+)\/tests$/.exec(path);
      if (method === "POST" && relTestsMatch) {
        const rid = decodeURIComponent(relTestsMatch[1]);
        const row = state.releases.find(r => r.release.release_id === rid);
        if (!row) return json(404, {error: "release not found"});
        const wf = String(body.workflow || "").trim();
        const stId = String(body.stage_id || "").trim();
        for (const m of row.release.test_schedule || []) {
          if (wf && m.workflow !== wf) continue;
          if (stId && m.stage_id !== stId) continue;
          if (m.workflow) m.status = "running";
        }
        recomputeDemoReleaseReadiness(row);
        broadcast({type: "release.test_updated", zone: "secure", data: {release_id: rid}});
        return json(200, {checked: true});
      }
      const relMsMatch = /^\/api\/releases\/([^/]+)\/milestones\/([^/]+)$/.exec(path);
      if (method === "POST" && relMsMatch) return updateDemoReleaseMilestone(decodeURIComponent(relMsMatch[1]), decodeURIComponent(relMsMatch[2]), body);
      const reqDeployMatch = /^\/api\/releases\/([^/]+)\/request-deploy$/.exec(path);
      if (method === "POST" && reqDeployMatch) return requestDemoReleaseDeploy(decodeURIComponent(reqDeployMatch[1]), body);
      const archRelMatch = /^\/api\/releases\/([^/]+)\/archive$/.exec(path);
      if (method === "POST" && archRelMatch) {
        const rid = decodeURIComponent(archRelMatch[1]);
        const relRow = state.releases.find(r => r.release.release_id === rid);
        if (!relRow) return json(404, {error: "release not found"});
        const wantArch = body.archived === undefined ? true : Boolean(body.archived);
        const st = relRow.release.state;
        if (wantArch && st !== "released" && st !== "rolled_back") {
          return json(400, {error: "only finalized releases can be archived"});
        }
        const nowIso = wantArch ? new Date().toISOString() : "";
        relRow.archived = wantArch;
        relRow.archived_at = nowIso;
        const linkedCaseIds = new Set(relRow.release.included_cases || []);
        if (relRow.release.deploy_case_id) linkedCaseIds.add(relRow.release.deploy_case_id);
        const linkedIssueIds = new Set(relRow.release.included_issues || []);
        for (const iss of state.issues) {
          if (iss.target_release_id === rid) {
            linkedIssueIds.add(iss.issue_id);
            if (iss.active_case_id) linkedCaseIds.add(iss.active_case_id);
          }
        }
        for (const c of state.cases) {
          if (!linkedCaseIds.has(c.case_id)) continue;
          c.archived = wantArch;
          c.archived_at = nowIso;
        }
        const linkedFbIds = new Set();
        for (const iss of state.issues) {
          if (!linkedIssueIds.has(iss.issue_id) && !linkedCaseIds.has(iss.active_case_id)) continue;
          iss.archived = wantArch;
          iss.archived_at = nowIso;
          if (wantArch && iss.status !== "released" && iss.status !== "closed" && iss.status !== "wontfix") iss.status = "closed";
          for (const fid of (iss.feedback_ids || [])) linkedFbIds.add(fid);
        }
        for (const fb of state.feedbacks) {
          if (linkedFbIds.has(fb.feedback_id) || linkedIssueIds.has(fb.linked_issue_id)) {
            fb.archived = wantArch;
            fb.archived_at = nowIso;
          }
        }
        broadcast({type: "release.updated", zone: relRow.release.zone || "secure", data: {release_id: rid, archived: wantArch}});
        return json(200, {release_id: rid, archived: wantArch, archived_at: nowIso});
      }
      const reqWaiveMatch = /^\/api\/releases\/([^/]+)\/request-waive$/.exec(path);
      if (method === "POST" && reqWaiveMatch) return requestDemoMilestoneWaive(decodeURIComponent(reqWaiveMatch[1]), body);
      if (method === "POST" && path === "/api/releases/validate-issues") {
        const ids = body.included_issues?.length ? body.included_issues : splitCsv(body.issues_csv);
        return demoReleaseIssueError(ids, body.zone || "secure") || json(200, {valid:true});
      }
      if (method === "POST" && path === "/api/releases") return planDemoRelease(body);
      if (method === "POST" && path === "/api/projects") {
        const pid = String(body.project_id || "").trim();
        if (!pid) return json(400, {error: "project_id is required"});
        if (!String(body.repo_id || "").trim()) return json(400, {error: "repo_id is required"});
        const proj = {
          zone: "secure", default_branch: "main", default_env: "prod", default_strategy: "rolling",
          milestone_source: "inline", enabled: true, ...body, project_id: pid,
          name: String(body.name || pid).trim()
        };
        const idx = state.projects.findIndex(p => p.project_id === pid);
        if (idx >= 0) state.projects[idx] = proj;
        else state.projects.push(proj);
        broadcast({type: "project.updated", zone: proj.zone, data: {project_id: pid}});
        return json(201, {project: proj});
      }
      const projValMatch = /^\/api\/projects\/([^/]+)\/validate$/.exec(path);
      if (method === "POST" && projValMatch) {
        const pid = decodeURIComponent(projValMatch[1]);
        const proj = state.projects.find(p => p.project_id === pid);
        if (!proj) return json(404, {error: "project not found"});
        const checks = [
          {name: "repo", status: "ok", message: `대상 저장소(${proj.repo_id}) 연결 확인됨`},
          {name: "ci_connector", status: proj.ci_connector ? "ok" : "warn", message: proj.ci_connector ? `CI 커넥터(${proj.ci_connector}) 확인됨` : "CI 커넥터가 미지정 상태입니다"}
        ];
        if (proj.gitops_connector) checks.push({name: "gitops_connector", status: "ok", message: `GitOps 커넥터(${proj.gitops_connector}) 확인됨`});
        if (proj.canary_connector) checks.push({name: "canary_connector", status: "ok", message: `카나리아 커넥터(${proj.canary_connector}) 확인됨`});
        return json(200, {project_id: pid, ok: checks.every(c => c.status !== "error"), checks});
      }
      const projItemMatch = /^\/api\/projects\/([^/]+)$/.exec(path);
      if (method === "PUT" && projItemMatch) {
        const pid = decodeURIComponent(projItemMatch[1]);
        const idx = state.projects.findIndex(p => p.project_id === pid);
        const proj = {
          zone: "secure", default_branch: "main", default_env: "prod", default_strategy: "rolling",
          milestone_source: "inline", enabled: true, ...body, project_id: pid
        };
        if (idx >= 0) state.projects[idx] = proj;
        else state.projects.push(proj);
        broadcast({type: "project.updated", zone: proj.zone, data: {project_id: pid}});
        return json(200, {project: proj});
      }
      if (method === "DELETE" && projItemMatch) {
        const pid = decodeURIComponent(projItemMatch[1]);
        const idx = state.projects.findIndex(p => p.project_id === pid);
        if (idx < 0) return json(404, {error: "project not found"});
        state.projects.splice(idx, 1);
        broadcast({type: "project.deleted", zone: "secure", data: {project_id: pid}});
        return json(200, {deleted: true, project_id: pid});
      }
      if (method === "POST" && path === "/api/declassify") return requestDemoDeclassify(body);
      const solveMatch = /^\/api\/cases\/([^/]+)\/solve$/.exec(path);
      if (method === "POST" && solveMatch) {
        const cid = decodeURIComponent(solveMatch[1]);
        const c = state.cases.find(x => x.case_id === cid);
        if (!c) return json(404, {error: "case not found"});
        const sid = String(body.seat_id || c.assigned_seat || "orders-api").trim();
        const sess = String(body.session_id || c.assigned_session || ("case-" + cid)).trim();
        c.assigned_seat = sid;
        c.assigned_session = sess;
        c.state = "verified";
        c.evidence_secured = true;
        c.steps = [
          {step_id: "step_1", title: "케이스 목표 및 코드 영향 범위 확인", status: "done"},
          {step_id: "step_2", title: "격리 작업공간 구현 및 회귀 테스트 통과", status: "done"},
          {step_id: "step_3", title: "대상 브랜치 통합 완료", status: "done"}
        ];
        (state.caseOutputs[cid] ||= []).push({
          output_id: `out_solve_${cid}_${Date.now()}`,
          case_id: cid,
          task_id: "case_solve",
          seat_id: sid,
          session_id: sess,
          delegate: "codex",
          zone: c.zone,
          mode: "execute",
          status: "completed",
          request_summary: String(body.prompt || c.goal || "").trim(),
          request_prompt: String(body.prompt || c.goal || "").trim(),
          headline: "담당 에이전트 자율 수행 및 통합 완료",
          excerpt: "- [x] 케이스 목표 및 코드 영향 범위 확인\n- [x] 격리 작업공간 구현 및 회귀 테스트 통과\n- [x] 대상 브랜치 통합 완료",
          created_at: new Date().toISOString()
        });
        broadcast({type: "hill.moved", case_id: cid, zone: c.zone, data: {to: "verified"}});
        return json(200, {case_id: cid, seat_id: sid, session_id: sess, mode: "execute", resulting_hill_state: "verified", steps: c.steps});
      }
      const stepsMatch = /^\/api\/cases\/([^/]+)\/steps$/.exec(path);
      if (method === "POST" && stepsMatch) {
        const cid = decodeURIComponent(stepsMatch[1]);
        const c = state.cases.find(x => x.case_id === cid);
        if (!c) return json(404, {error: "case not found"});
        c.steps = (Array.isArray(body.steps) ? body.steps : []).map((st, idx) => ({
          step_id: st.step_id || ("step_" + (idx + 1)),
          title: String(st.title || "").trim(),
          status: String(st.status || "pending").trim(),
          ...(st.assigned_seat ? {assigned_seat: String(st.assigned_seat).trim()} : {})
        })).filter(st => st.title);
        broadcast({type: "stream.output", zone: c.zone});
        return json(200, {case_id: cid, steps: c.steps});
      }
      const planStepsMatch = /^\/api\/cases\/([^/]+)\/plan-steps$/.exec(path);
      if (method === "POST" && planStepsMatch) {
        const cid = decodeURIComponent(planStepsMatch[1]);
        const c = state.cases.find(x => x.case_id === cid);
        if (!c) return json(404, {error: "case not found"});
        const zSeats = state.seats.filter(s => s.zone === c.zone);
        const s1 = String(body.seat_id || c.assigned_seat || zSeats[0]?.seat_id || "sec-dev").trim();
        const s2 = zSeats.find(s => s.seat_id !== s1)?.seat_id || s1;
        c.steps = [
          {step_id: "step_1", title: "원인 분석 및 핵심 수정", status: "pending", assigned_seat: s1},
          {step_id: "step_2", title: "연관 모듈 반영 및 회귀 검증", status: "pending", assigned_seat: s2}
        ];
        broadcast({type: "stream.output", zone: c.zone});
        return json(200, {case_id: cid, seat_id: s1, session_id: c.assigned_session || ("case-" + cid), steps: c.steps});
      }
      const assigneeMatch = /^\/api\/cases\/([^/]+)\/assignee$/.exec(path);
      if (method === "POST" && assigneeMatch) {
        const cid = decodeURIComponent(assigneeMatch[1]);
        const c = state.cases.find(x => x.case_id === cid);
        if (!c) return json(404, {error: "case not found"});
        const seatId = String(body.seat_id || "").trim();
        if (!seatId) return json(400, {error: "seat_id is required"});
        if (c.aborted || c.state === "closed" || c.state === "verified") {
          return json(409, {code: "case_finalized", error: "case is finalized"});
        }
        const expected = String(body.expected_assigned_seat || "").trim();
        const prevSeat = String(c.assigned_seat || "").trim();
        if (expected && prevSeat !== expected) {
          return json(409, {code: "assignee_conflict", error: "concurrent assignee conflict"});
        }
        const seatObj = state.seats.find(s => s.seat_id === seatId);
        if (!seatObj) return json(404, {error: "seat not found"});
        if (c.zone === "open" && seatObj.zone === "secure") {
          return json(403, {error: "cannot assign open-zone case to secure seat"});
        }
        const nextSess = String(body.session_id || "").trim();
        c.assigned_seat = seatId;
        c.assigned_session = seatId === prevSeat && !nextSess ? (c.assigned_session || "") : nextSess;
        const activeRunPreserved = c.state === "cell_running" || c.state === "downhill" || (Array.isArray(c.active_runs) && c.active_runs.length > 0);
        const queued = Number(c.queue_position || 0) > 0;
        const queueReplaced = queued && prevSeat !== seatId;
        broadcast({type: "case.updated", case_id: cid, zone: c.zone, data: {assigned_seat: c.assigned_seat, assigned_session: c.assigned_session}});
        return json(200, {
          case_id: cid,
          assigned_seat: c.assigned_seat,
          assigned_session: c.assigned_session,
          previous_seat: prevSeat,
          state: c.state,
          queued,
          queue_position: queued ? Number(c.queue_position || 1) : 0,
          queue_replaced: queueReplaced,
          active_run_preserved: activeRunPreserved
        });
      }
      const relOptsMatch = /^\/api\/cases\/([^/]+)\/release-options$/.exec(path);
      if (method === "POST" && relOptsMatch) {
        const cid = decodeURIComponent(relOptsMatch[1]);
        const c = state.cases.find(x => x.case_id === cid);
        if (!c) return json(404, {error: "case not found"});
        const targetRelId = String(body.target_release_id || "").trim();
        const autoMerge = Boolean(body.auto_merge_on_verify);
        if (autoMerge && !targetRelId) {
          return json(400, {error: "auto_merge_on_verify requires target_release_id"});
        }
        c.target_release_id = targetRelId;
        c.auto_merge_on_verify = autoMerge;
        if (targetRelId) {
          const relRow = state.releases.find(r => r.release.release_id === targetRelId && r.release.state !== "released" && r.release.state !== "rolled_back");
          if (relRow) {
            relRow.release.included_cases = relRow.release.included_cases || [];
            if (!relRow.release.included_cases.includes(cid)) relRow.release.included_cases.push(cid);
            if (relRow.release.release_branch) c.target_branch = relRow.release.release_branch;
          }
        }
        broadcast({type: "case.updated", case_id: cid, zone: c.zone, data: {target_release_id: targetRelId, auto_merge_on_verify: autoMerge}});
        return json(200, {case: c, target_release_id: c.target_release_id, auto_merge_on_verify: c.auto_merge_on_verify});
      }
      const invMatch = /^\/api\/cases\/([^/]+)\/investigate$/.exec(path);
      if (method === "POST" && invMatch) return investigateDemoCase(decodeURIComponent(invMatch[1]), body);
      const pactSubMatch = /^\/api\/cases\/([^/]+)\/pact\/submit$/.exec(path);
      if (method === "POST" && pactSubMatch) return submitDemoCasePact(decodeURIComponent(pactSubMatch[1]), body);
      const pactRatMatch = /^\/api\/cases\/([^/]+)\/pact\/ratify$/.exec(path);
      if (method === "POST" && pactRatMatch) return ratifyDemoCasePact(decodeURIComponent(pactRatMatch[1]));
      const runCaseMatch = /^\/api\/cases\/([^/]+)\/run$/.exec(path);
      if (method === "POST" && runCaseMatch) return runDemoCase(decodeURIComponent(runCaseMatch[1]), body);
      const steerCaseMatch = /^\/api\/cases\/([^/]+)\/steer$/.exec(path);
      if (method === "POST" && steerCaseMatch) return steerDemoCase(decodeURIComponent(steerCaseMatch[1]), body);
      const retroMatch = /^\/api\/cases\/([^/]+)\/retro$/.exec(path);
      if (method === "POST" && retroMatch) return publishDemoCaseReport(decodeURIComponent(retroMatch[1]), body);
      const caseDocsMatch = /^\/api\/cases\/([^/]+)\/docs$/.exec(path);
      if (method === "POST" && caseDocsMatch) return attachDemoCaseDoc(decodeURIComponent(caseDocsMatch[1]), body);
      if (method === "POST" && path === "/api/issues/triage") return triageDemoIssues(body);
      if (method === "POST" && path === "/api/issues/propose") return proposeDemoIssues(body);
      const closeIssMatch = /^\/api\/issues\/([^/]+)\/close$/.exec(path);
      if (method === "POST" && closeIssMatch) return closeDemoIssue(decodeURIComponent(closeIssMatch[1]), body);
      function cascadeDemoCaseArchive(cid, wantArch, nowIso) {
        const linkedIssIds = new Set();
        const linkedFbIds = new Set();
        for (const iss of state.issues) {
          if (iss.active_case_id !== cid) continue;
          iss.archived = wantArch;
          iss.archived_at = nowIso;
          if (wantArch && iss.status !== "released" && iss.status !== "closed" && iss.status !== "wontfix") iss.status = "closed";
          linkedIssIds.add(iss.issue_id);
          for (const fid of (iss.feedback_ids || [])) linkedFbIds.add(fid);
        }
        for (const fb of state.feedbacks) {
          if (linkedFbIds.has(fb.feedback_id) || linkedIssIds.has(fb.linked_issue_id)) {
            fb.archived = wantArch;
            fb.archived_at = nowIso;
          }
        }
      }
      if (method === "POST" && path === "/api/cases/archive-completed") {
        const targetZone = String(body.zone || "secure") === "open" ? "open" : "secure";
        let count = 0;
        const nowIso = new Date().toISOString();
        for (const c of state.cases) {
          if (targetZone === "open" && c.zone !== "open") continue;
          const isFin = c.state === "verified" || c.state === "closed" || Boolean(c.aborted);
          if (isFin && !c.archived) {
            c.archived = true;
            c.archived_at = nowIso;
            cascadeDemoCaseArchive(c.case_id, true, nowIso);
            count++;
          }
        }
        return json(200, {zone: targetZone, count});
      }
      const archCaseMatch = /^\/api\/cases\/([^/]+)\/archive$/.exec(path);
      if (method === "POST" && archCaseMatch) {
        const cid = decodeURIComponent(archCaseMatch[1]);
        const c = state.cases.find(x => x.case_id === cid);
        if (!c) return json(404, {error: "case not found"});
        const wantArch = body.archived === undefined ? true : Boolean(body.archived);
        if (wantArch && !canArchiveCase(c, activeRunsFor("secure", cid))) return json(400, {error: "case cannot be archived"});
        const nowIso = wantArch ? new Date().toISOString() : "";
        c.archived = wantArch;
        c.archived_at = nowIso;
        cascadeDemoCaseArchive(cid, wantArch, nowIso);
        return json(200, {case_id: cid, archived: c.archived, archived_at: c.archived_at});
      }
      if (method === "POST" && path === "/api/cases") return createDemoCase(body);
      if (method === "POST" && path === "/api/team-roles") {
        const z = String(body.zone || "secure").trim() || "secure";
        state.teamRoles ||= {secure: {revision: 0, text: ""}, open: {revision: 0, text: ""}};
        const cur = state.teamRoles[z] || {revision: 0, text: ""};
        state.teamRoles[z] = {revision: cur.revision + 1, text: String(body.text || "").trim()};
        return json(200, state.teamRoles[z]);
      }
      if (method === "POST" && path === "/api/seats") return provisionDemoSeat(body);
      if (method === "POST" && path === "/api/judges") {
        const z = String(body.zone || "secure").trim() || "secure";
        state.judges ||= [];
        state.judges = state.judges.filter(j => j.zone !== z);
        if (!body.delete) {
          state.judges.push({
            zone: z,
            delegate: String(body.delegate || "").trim(),
            endpoint_profile: String(body.endpoint_profile || "").trim(),
            model: String(body.model || "").trim(),
            ...(Array.isArray(body.issue_features) && body.issue_features.length ? {issue_features: body.issue_features} : {})
          });
        }
        return json(200, {saved: true, judges: state.judges});
      }
      if (method === "POST" && path === "/api/judges/diagnose-roles") {
        const z = String(body.zone || "secure").trim() || "secure";
        const zSeats = byZone(state.seats, z);
        const unassigned = zSeats.filter(s => !String(s.responsibility || "").trim()).map(s => s.seat_id);
        return json(200, {
          zone: z,
          verdict: "gaps_found",
          summary: "현재 백엔드 개발 컴패니언은 구성되어 있으나, 독립적인 **QA/E2E 검증 전담**과 **릴리즈/보안 반출 검토** 역할이 비어 있습니다. 아래 제안 역할을 클릭해 새 에이전트에 바로 배정할 수 있습니다.",
          suggested_roles: ["QA/E2E 자동 검증 전담", "보안 및 반출 검토", "릴리즈 운영 및 모니터링"],
          seats_count: zSeats.length,
          unassigned_seats: unassigned
        });
      }
      const askSeatMatch = /^\/api\/seats\/([^/]+)\/ask$/.exec(path);
      if (method === "POST" && askSeatMatch) return askDemoSeat(decodeURIComponent(askSeatMatch[1]), body);
      const swSeatMatch = /^\/api\/seats\/([^/]+)\/switch$/.exec(path);
      if (method === "POST" && swSeatMatch) return switchDemoSeat(decodeURIComponent(swSeatMatch[1]), body);
      const drSeatMatch = /^\/api\/seats\/([^/]+)\/dream$/.exec(path);
      if (method === "POST" && drSeatMatch) return dreamDemoSeat(decodeURIComponent(drSeatMatch[1]));
      if (method === "POST" && path === "/api/peers/invite") {
        const z = String(body.zone || "secure").trim() || "secure";
        const project = String(body.project || "").trim() || (state.settings?.workspaces?.[0]?.id || "orders-service");
        const advUrl = String(body.advertise_url || "").trim() || "https://seoul-hq.nerv.internal:18443";
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
        const payloadObj = {
          v: 1,
          node_id: "node-seoul-hq",
          url: advUrl,
          cert_sha256: "7f4e9a2c1b8d6034e5a19f02c8b7d4e61234567890abcdef1234567890abcdef",
          zone: z,
          project,
          pairing_token: "demo_tok_" + Math.random().toString(36).slice(2, 12),
          expires_at: expiresAt
        };
        const rawJson = JSON.stringify(payloadObj);
        const b64 = (typeof btoa === "function"
          ? btoa(unescape(encodeURIComponent(rawJson)))
          : Buffer.from(rawJson, "utf8").toString("base64"))
          .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        return json(200, {
          invite_key: "nerv-peer-v1:" + b64,
          node_id: payloadObj.node_id,
          url: payloadObj.url,
          cert_sha256: payloadObj.cert_sha256,
          zone: z,
          project,
          expires_at: expiresAt
        });
      }
      if (method === "POST" && path === "/api/peers/register") {
        const rawKey = String(body.invite_key || "").trim();
        if (!rawKey) return json(400, {error: "invite_key is required"});
        let parsed = null;
        if (rawKey.startsWith("nerv-peer-v1:")) {
          try {
            const b64 = rawKey.slice("nerv-peer-v1:".length).replace(/-/g, "+").replace(/_/g, "/");
            const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
            const decoded = typeof atob === "function"
              ? decodeURIComponent(escape(atob(padded)))
              : Buffer.from(padded, "base64").toString("utf8");
            parsed = JSON.parse(decoded);
          } catch (_) {
            parsed = null;
          }
        }
        state.configuredPeers ||= [];
        const peerId = String(parsed?.node_id || ("node-paired-" + (state.configuredPeers.length + 1))).trim();
        const peerZone = String(parsed?.zone || "secure").trim() || "secure";
        const peerProject = String(parsed?.project || "orders-service").trim() || "orders-service";
        const peerUrl = String(parsed?.url || ("https://" + peerId + ".nerv.internal:18443")).trim();
        const peerPin = String(parsed?.cert_sha256 || "3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d").trim();
        const sendHandoffs = body.send_handoffs !== false;
        const existingIdx = state.configuredPeers.findIndex(p => p.id === peerId);
        const peerEntry = {
          id: peerId,
          url: peerUrl,
          cert_sha256: peerPin,
          zone: peerZone,
          project: peerProject,
          send_handoffs: sendHandoffs,
          publish: existingIdx >= 0 ? (state.configuredPeers[existingIdx].publish || []) : []
        };
        if (existingIdx >= 0) state.configuredPeers[existingIdx] = peerEntry;
        else state.configuredPeers.push(peerEntry);
        state.remoteNodes ||= [];
        if (!state.remoteNodes.some(n => n.node_id === peerId)) {
          state.remoteNodes.push({node_id: peerId, project: peerProject, zone: peerZone, online: true, seats: []});
        }
        let createdWorkspace = false;
        const remoteMeta = buildDemoWorkspaceMeta(peerProject);
        if (body.create_workspace && peerProject) {
          state.settings ||= {};
          state.settings.workspaces ||= [];
          if (!state.settings.workspaces.some(w => (w.workspace_id || w.id) === peerProject)) {
            state.settings.workspaces.push({workspace_id: peerProject, name: remoteMeta.name || peerProject, repositories: [], seats: [], connectors: []});
            state.workspaceContexts[peerProject] = {description: remoteMeta.description || ""};
            state.workspaceMetaRevisions[peerProject] = remoteMeta.revision || 1;
            createdWorkspace = true;
          }
        }
        return json(200, {paired: true, peer: peerEntry, created_workspace: createdWorkspace, workspace_meta: remoteMeta});
      }
      if (method === "POST" && path === "/api/peers/pair/accept") {
        const peerProject = String(body.project || "orders-service").trim() || "orders-service";
        const peerId = String(body.node_id || "node-remote-peer").trim();
        return json(200, {
          paired: true,
          peer: {id: peerId, url: String(body.url || "https://remote-peer.nerv.internal:18443"), zone: String(body.zone || "secure"), project: peerProject, send_handoffs: true},
          workspace_meta: buildDemoWorkspaceMeta(peerProject)
        });
      }
      if (method === "PUT" && path === "/api/workspaces") {
        const wsId = String(body.workspace_id || body.id || "").trim();
        if (!wsId) return json(400, {error: "workspace_id is required"});
        const wsName = String(body.name || wsId).trim() || wsId;
        const wsDesc = String(body.description || "").trim();
        const entry = {
          workspace_id: wsId,
          name: wsName,
          repositories: Array.isArray(body.repositories) ? body.repositories.map(s => String(s || "").trim()).filter(Boolean) : [],
          seats: Array.isArray(body.seats) ? body.seats.map(s => String(s || "").trim()).filter(Boolean) : [],
          connectors: Array.isArray(body.connectors) ? body.connectors.map(s => String(s || "").trim()).filter(Boolean) : []
        };
        state.settings.workspaces ||= [];
        const idx = state.settings.workspaces.findIndex(w => (w.workspace_id || w.id) === wsId);
        if (idx >= 0) state.settings.workspaces[idx] = entry;
        else state.settings.workspaces.push(entry);
        state.workspaceContexts ||= {};
        state.workspaceContexts[wsId] = {description: wsDesc};
        state.workspaceMetaRevisions ||= {};
        state.workspaceMetaRevisions[wsId] = Number(state.workspaceMetaRevisions[wsId] || 0) + 1;
        broadcast({type: "node.catalog.changed", zone: "secure", data: {workspace_id: wsId, revision: state.workspaceMetaRevisions[wsId]}});
        return json(200, {workspace: entry, revision: state.workspaceMetaRevisions[wsId]});
      }
      const peerPubMatch = /^\/api\/peers\/([^/]+)\/publish$/.exec(path);
      if (method === "PUT" && peerPubMatch) {
        const pid = decodeURIComponent(peerPubMatch[1]);
        state.configuredPeers ||= [];
        const peer = state.configuredPeers.find(p => p.id === pid);
        if (!peer) return json(404, {error: "peer not found"});
        peer.publish ||= [];
        if (body.toggle_seat && typeof body.toggle_seat === "object") {
          const seat = String(body.toggle_seat.seat || "").trim();
          const enabled = Boolean(body.toggle_seat.enabled);
          const roleText = String(body.toggle_seat.role || seat).trim();
          const handoff = body.toggle_seat.handoff !== false;
          if (!seat) return json(400, {error: "seat is required"});
          peer.publish = peer.publish.filter(x => x.seat !== seat);
          if (enabled) peer.publish.push({seat, role: roleText, handoff});
        } else if (Array.isArray(body.publish)) {
          peer.publish = body.publish.map(x => ({
            seat: String(x.seat || "").trim(),
            role: String(x.role || x.seat || "").trim(),
            handoff: x.handoff !== false
          })).filter(x => x.seat);
        }
        return json(200, {ok: true, peer});
      }
      if (method === "PUT" && path === "/api/peers/upgrade/config") {
        const feedUrl = String(body?.release_feed_url || "").trim();
        if (!feedUrl) return json(400, {error: "release_feed_url is required"});
        state.clusterUpgradeFeedUrl = feedUrl;
        return json(200, {saved: true, release_feed_url: feedUrl});
      }
      if (method === "POST" && path === "/api/peers/upgrade/check") {
        const usedUrl = String(body?.feed_url || state.clusterUpgradeFeedUrl || "https://api.github.com/repos/sayaya1090/nerv/releases");
        return json(200, {
          feed_url: usedUrl,
          local_version: {version: "v0.10.65", commit_sha: "demo1065", protocol_version: "1.0", release_channel: "stable", is_dev_build: false},
          latest_verified: "v0.10.66",
          update_available: true,
          releases: [
            {version: "v0.10.66", download_url: usedUrl + "/download/v0.10.66", sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", notes: "Demo verified release", published_at: nowIso()}
          ]
        });
      }
      if (method === "POST" && path === "/api/peers/upgrade/trigger") {
        const ver = String(body?.version || "v0.10.66").trim() || "v0.10.66";
        const uid = "UPG-" + Math.random().toString(16).slice(2, 10).toUpperCase();
        const targets = (state.configuredPeers || []).map(p => p.id);
        const peerStatuses = {};
        targets.forEach(id => { peerStatuses[id] = "pending"; });
        const man = {
          upgrade_id: uid,
          version: ver,
          target_version: ver,
          state: "pending_approval",
          source: "manual",
          sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
          artifact_sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
          target_peers: targets,
          peer_statuses: peerStatuses,
          local_applied: false,
          created_at: nowIso()
        };
        state.clusterUpgrades = [man, ...(state.clusterUpgrades || [])];
        return json(200, {upgrade: man});
      }
      const upgActMatch = /^\/api\/peers\/upgrade\/([^/]+)\/(approve|apply-local|cancel)$/.exec(path);
      if (method === "POST" && upgActMatch) {
        const uid = decodeURIComponent(upgActMatch[1]);
        const act = upgActMatch[2];
        const found = (state.clusterUpgrades || []).find(u => u.upgrade_id === uid);
        if (!found) return json(404, {error: "upgrade not found"});
        if (act === "cancel") {
          found.state = "cancelled";
          return json(200, {cancelled: true, upgrade: found});
        }
        if (act === "apply-local") {
          found.local_applied = true;
          found.local_applied_at = nowIso();
          const targets = Array.isArray(found.target_peers) ? found.target_peers : [];
          const statuses = found.peer_statuses || {};
          if (targets.every(pid => statuses[pid] === "applied")) {
            found.state = "completed";
          }
          return json(200, {applied: true, restart_scheduled: false, upgrade: found});
        }
        found.state = "staged";
        return json(200, {approved: true, upgrade: found});
      }
      const peerDelMatch = /^\/api\/peers\/([^/]+)$/.exec(path);
      if (method === "DELETE" && peerDelMatch) {
        const pid = decodeURIComponent(peerDelMatch[1]);
        state.configuredPeers = (state.configuredPeers || []).filter(p => p.id !== pid);
        state.remoteNodes = (state.remoteNodes || []).filter(n => n.node_id !== pid);
        (state.clusterUpgrades || []).forEach(u => {
          if (Array.isArray(u.target_peers)) {
            u.target_peers = u.target_peers.filter(id => id !== pid);
          }
          if (u.peer_statuses && Object.prototype.hasOwnProperty.call(u.peer_statuses, pid)) {
            delete u.peer_statuses[pid];
          }
          if ((u.state === "staged" || u.state === "rolling_out") && u.local_applied && (!u.target_peers || u.target_peers.length === 0)) {
            u.state = "completed";
          }
        });
        return json(200, {ok: true, deleted: pid});
      }
      if (method === "POST" && path === "/api/scheduler/routines") {
        const seatId = String(body.seat_id || "").trim();
        const title = String(body.title || "").trim();
        const schedule = String(body.schedule || "").trim();
        const prompt = String(body.prompt || "").trim();
        if (!seatId || !title || !schedule || !prompt) {
          return json(400, {error: "seat_id, title, schedule, and prompt are required"});
        }
        const seatObj = state.seats.find(s => s.seat_id === seatId);
        if (!seatObj) return json(400, {error: "seat not found"});
        const rawId = String(body.id || "").trim();
        const slug = rawId || ("rt_" + title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 24) + "_" + Date.now().toString(36).slice(-4));
        const now = new Date().toISOString();
        const enabled = body.enabled === undefined ? true : Boolean(body.enabled);
        const rt = {
          id: slug,
          kind: "companion",
          seat_id: seatId,
          workspace_id: String(body.workspace_id || "orders-service").trim(),
          zone: seatObj.zone || "secure",
          title,
          enabled,
          schedule,
          prompt,
          artifact_uri: String(body.artifact_uri || "").trim(),
          notify_on_change: Boolean(body.notify_on_change),
          max_cost_usd: Number(body.max_cost_usd) > 0 ? Number(body.max_cost_usd) : 2.0,
          max_turns: Number(body.max_turns) > 0 ? Number(body.max_turns) : 12,
          max_consecutive_errors: Number(body.max_consecutive_errors) > 0 ? Number(body.max_consecutive_errors) : 3,
          last_status: enabled ? "idle" : "disabled",
          runs_total: 0,
          updated_at: now
        };
        state.routines ||= [];
        const idx = state.routines.findIndex(r => r.id === rt.id);
        if (idx >= 0) state.routines[idx] = {...state.routines[idx], ...rt};
        else state.routines.push(rt);
        broadcast({type: "delegate.status_changed", zone: rt.zone, data: {routine_id: rt.id}});
        return json(201, {routine: rt, scheduler: schedulerStatusFor("secure")});
      }
      const rtRunMatch = /^\/api\/scheduler\/routines\/([^/]+)\/run$/.exec(path);
      if (method === "POST" && rtRunMatch) {
        const rid = decodeURIComponent(rtRunMatch[1]);
        const rt = (state.routines || []).find(r => r.id === rid);
        if (!rt) return json(404, {error: "routine not found"});
        const now = new Date().toISOString();
        rt.runs_total = (rt.runs_total || 0) + 1;
        rt.last_run_at = now;
        rt.updated_at = now;
        rt.last_status = "ok";
        rt.last_summary = `${rt.title} 즉시 실행 완료 (데모)`;
        if (rt.artifact_uri) {
          rt.last_artifact_uri = rt.artifact_uri;
          rt.last_artifact_version = (rt.last_artifact_version || 0) + 1;
        }
        broadcast({type: "delegate.status_changed", zone: rt.zone || "secure", data: {routine_id: rid}});
        return json(200, {routine: rt, scheduler: schedulerStatusFor("secure")});
      }
      const rtItemMatch = /^\/api\/scheduler\/routines\/([^/]+)$/.exec(path);
      if (method === "PUT" && rtItemMatch) {
        const rid = decodeURIComponent(rtItemMatch[1]);
        const rt = (state.routines || []).find(r => r.id === rid);
        if (!rt) return json(404, {error: "routine not found"});
        const now = new Date().toISOString();
        const onlyToggle = body.enabled !== undefined && !String(body.seat_id || "").trim() && !String(body.title || "").trim() && !String(body.schedule || "").trim() && !String(body.prompt || "").trim();
        if (onlyToggle) {
          rt.enabled = Boolean(body.enabled);
          rt.last_status = rt.enabled ? (rt.runs_total > 0 ? "ok" : "idle") : "disabled";
          rt.updated_at = now;
        } else {
          if (String(body.seat_id || "").trim()) {
            const seatObj = state.seats.find(s => s.seat_id === String(body.seat_id).trim());
            if (!seatObj) return json(400, {error: "seat not found"});
            rt.seat_id = seatObj.seat_id;
            rt.zone = seatObj.zone || rt.zone;
          }
          if (String(body.title || "").trim()) rt.title = String(body.title).trim();
          if (String(body.schedule || "").trim()) rt.schedule = String(body.schedule).trim();
          if (String(body.prompt || "").trim()) rt.prompt = String(body.prompt).trim();
          if (body.artifact_uri !== undefined) rt.artifact_uri = String(body.artifact_uri || "").trim();
          if (body.enabled !== undefined) {
            rt.enabled = Boolean(body.enabled);
            rt.last_status = rt.enabled ? (rt.runs_total > 0 ? "ok" : "idle") : "disabled";
          }
          if (body.notify_on_change !== undefined) rt.notify_on_change = Boolean(body.notify_on_change);
          if (Number(body.max_cost_usd) > 0) rt.max_cost_usd = Number(body.max_cost_usd);
          if (Number(body.max_turns) > 0) rt.max_turns = Number(body.max_turns);
          rt.updated_at = now;
        }
        broadcast({type: "delegate.status_changed", zone: rt.zone || "secure", data: {routine_id: rid}});
        return json(200, {routine: rt, scheduler: schedulerStatusFor("secure")});
      }
      if (method === "DELETE" && rtItemMatch) {
        const rid = decodeURIComponent(rtItemMatch[1]);
        const idx = (state.routines || []).findIndex(r => r.id === rid);
        if (idx < 0) return json(404, {error: "routine not found"});
        const removed = state.routines.splice(idx, 1)[0];
        broadcast({type: "delegate.status_changed", zone: removed.zone || "secure", data: {routine_id: rid, deleted: true}});
        return json(200, {deleted: true, id: rid, scheduler: schedulerStatusFor("secure")});
      }
      if (method === "POST" && path === "/api/scheduler/run") return runDemoScheduler(body);
      if (method === "POST" && path === "/api/settings") return saveDemoSettings(body);
      if (method === "POST" && path === "/api/decisions/ask") return askDecision(body);
      if (method === "POST" && path === "/api/decisions/evidence") return inspectEvidence(body);
      if (method === "POST" && path === "/api/decisions/resolve") {
        if (!String(body.snapshot_token || "").trim()) return json(400, {error: "snapshot_token is required to prevent TOCTOU queue shifts"});
        return resolveDecision(body);
      }
      return json(404, {error: "unknown API endpoint"});
    }
    if (path === "/api/secure/hub") {
      if (role !== "manager") return json(403, {error: "secure hub requires secure manager privilege"});
      const secCases = state.cases.filter(c => c.zone === "secure" && c.state !== "closed").map(c => c.case_id);
      return json(200, {zone: "secure", deployment_tier: state.settings.deployment_tier, cases: secCases, artifacts: state.artifacts});
    }
    if (path === "/api/open/hub") {
      const openArts = byZone(state.artifacts, "open", "origin_zone").map(({declassified_from_uri, ...rest}) => rest);
      return json(200, {zone: "open", artifacts: openArts});
    }
    if (path === "/api/doctor") {
      if (role !== "manager") return json(403, {error: "doctor diagnostics require secure manager privilege"});
      return json(200, doctorReport());
    }
    if (path === "/api/peers") {
      if (role !== "manager") return json(403, {error: "peer catalog requires secure manager privilege"});
      const wsIds = (state.settings?.workspaces || []).map(w => w.id || w.workspace_id).filter(Boolean);
      const seatIds = (state.seats || []).map(s => s.seat_id).filter(Boolean);
      const now = nowIso();
      const enriched = (state.configuredPeers || []).map((p, idx) => ({
        ...p,
        status: p.status || "online",
        latency_ms: p.latency_ms ?? (14 + idx * 7),
        checked_at: now,
        version: p.version || "v0.10.65",
        commit_sha: p.commit_sha || "demo1065",
        protocol_version: p.protocol_version || "1.0",
        release_channel: p.release_channel || "stable",
        is_dev_build: Boolean(p.is_dev_build),
        version_relation: p.version_relation || "same"
      }));
      return json(200, {
        enabled: true,
        local_node: "node-seoul-hq",
        local_cert_sha256: "7f4e9a2c1b8d6034e5a19f02c8b7d4e61234567890abcdef1234567890abcdef",
        local_version: {version: "v0.10.65", commit_sha: "demo1065", protocol_version: "1.0", release_channel: "stable", is_dev_build: false},
        workspaces: wsIds.length ? wsIds : ["orders-service", "billing-platform"],
        seats: seatIds,
        peers: enriched
      });
    }
    if (path === "/api/peers/upgrade") {
      if (role !== "manager") return json(403, {error: "cluster upgrade requires secure manager privilege"});
      const now = nowIso();
      const livePeers = (state.configuredPeers || []).map((p, idx) => ({
        peer_id: p.id,
        url: p.url || "",
        zone: p.zone || "secure",
        project: p.project || "",
        status: p.status || "online",
        latency_ms: p.latency_ms ?? (14 + idx * 7),
        checked_at: now,
        version: p.version || "v0.10.65",
        commit_sha: p.commit_sha || "demo1065",
        protocol_version: p.protocol_version || "1.0",
        release_channel: p.release_channel || "stable",
        is_dev_build: Boolean(p.is_dev_build),
        version_relation: p.version_relation || "same"
      }));
      return json(200, {
        local_version: {version: "v0.10.65", commit_sha: "demo1065", protocol_version: "1.0", release_channel: "stable", is_dev_build: false},
        release_feed_url: state.clusterUpgradeFeedUrl || "https://api.github.com/repos/sayaya1090/nerv/releases",
        peers: livePeers,
        upgrades: state.clusterUpgrades || []
      });
    }
    function buildDemoSeatMetaList(seat) {
      const sid = seat.seat_id;
      const inqList = state.seatInquiries[sid] || [];
      const outList = Object.values(state.caseOutputs || {}).flat().filter(o => o.seat_id === sid);
      const map = new Map();
      map.set("default", {session_id: "default", title: "기본 세션 (default)", preview: "", updated_at: "", source: "nerv"});
      if (seat.zone === "secure") {
        map.set("resume-cli-01", {
          session_id: "resume-cli-01",
          title: "기존 CLI 세션에서 나눴던 아키텍처 점검 질문",
          preview: "기존 CLI 세션에서 나눴던 아키텍처 점검 질문 기존 CLI 세션에서 기록된 /resume 답변 본문입니다.",
          updated_at: "2026-11-28T01:00:00Z",
          source: "harness"
        });
      }
      for (const inq of inqList) {
        const sess = (inq.session_id || "default").trim();
        const cur = map.get(sess) || {session_id: sess, title: "", preview: "", updated_at: "", source: "nerv"};
        if ((!cur.title || sess === "default") && inq.question) {
          cur.title = sess === "default" ? ("기본 세션 (default) - " + inq.question.slice(0, 48)) : inq.question.slice(0, 64);
        }
        cur.preview = `${inq.question || ""} ${inq.answer || ""}`.trim().slice(0, 180);
        if ((inq.asked_at || "") >= (cur.updated_at || "")) cur.updated_at = inq.asked_at || new Date().toISOString();
        map.set(sess, cur);
      }
      for (const ro of outList) {
        const sess = (ro.session_id || "").trim();
        if (!sess) continue;
        const cur = map.get(sess) || {session_id: sess, title: "", preview: "", updated_at: "", source: "nerv"};
        if (!cur.title && ro.request_summary) cur.title = ro.request_summary.slice(0, 64);
        cur.preview = `${ro.request_summary || ""} ${ro.excerpt || ""}`.trim().slice(0, 180);
        if ((ro.created_at || "") >= (cur.updated_at || "")) cur.updated_at = ro.created_at || new Date().toISOString();
        map.set(sess, cur);
      }
      return Array.from(map.values());
    }
    function buildDemoPreferredMap(metaMap) {
      const out = {};
      for (const [sid, list] of Object.entries(metaMap)) {
        let best = "default", bestTs = "";
        for (const it of list) {
          if (it.updated_at && it.updated_at > bestTs) {
            bestTs = it.updated_at;
            best = it.session_id;
          }
        }
        out[sid] = best;
      }
      return out;
    }
    const sessSearchMatch = /^\/api\/seats\/([^/]+)\/sessions$/.exec(path);
    if (sessSearchMatch) {
      const zrSearch = zoneFor(role, params);
      if (zrSearch.error) return json(zrSearch.status, {error: zrSearch.error});
      const sid = decodeURIComponent(sessSearchMatch[1]);
      const seatObj = byZone(state.seats, zrSearch.zone).find(s => s.seat_id === sid);
      if (!seatObj) return json(404, {error: "seat not provisioned"});
      const q = String(params.get("q") || "").trim().toLowerCase();
      const tokens = q ? q.split(/\s+/) : [];
      const allMeta = buildDemoSeatMetaList(seatObj);
      const matched = [];
      for (const item of allMeta) {
        if (!tokens.length) {
          matched.push(item);
          continue;
        }
        const turns = [
          ...(item.session_id === "resume-cli-01" ? ["기존 CLI 세션에서 나눴던 아키텍처 점검 질문", "기존 CLI 세션에서 기록된 /resume 답변 본문입니다."] : []),
          ...((state.seatInquiries[sid] || []).filter(x => (x.session_id || "default") === item.session_id).flatMap(x => [x.question || "", x.answer || ""])),
          ...(Object.values(state.caseOutputs || {}).flat().filter(o => o.seat_id === sid && o.session_id === item.session_id).flatMap(o => [o.request_summary || "", o.excerpt || ""]))
        ];
        const blob = `${item.session_id} ${item.title || ""} ${item.preview || ""} ${turns.join(" ")}`.toLowerCase();
        if (tokens.every(t => blob.includes(t))) {
          const hitTurn = turns.find(t => t.toLowerCase().includes(tokens[0])) || item.preview || item.title || "";
          matched.push({...item, match_snippet: hitTurn.slice(0, 96)});
        }
      }
      return json(200, {seat_id: sid, query: q, sessions: matched});
    }
    const sessTransMatch = /^\/api\/seats\/([^/]+)\/sessions\/([^/]+)$/.exec(path);
    if (sessTransMatch) {
      if (role !== "manager") return json(403, {error: "forbidden"});
      const sid = decodeURIComponent(sessTransMatch[1]), sess = decodeURIComponent(sessTransMatch[2]);
      const prefix = sess === "resume-cli-01" ? [{
        inquiry_id: "resume_1",
        seat_id: sid,
        session_id: sess,
        question: "기존 CLI 세션에서 나눴던 아키텍처 점검 질문",
        answer: "기존 CLI 세션에서 기록된 /resume 답변 본문입니다.",
        delegate: "opencode"
      }] : [];
      const turns = [...prefix, ...(state.seatInquiries[sid] || []).filter(x => (x.session_id || "default") === sess)];
      return json(200, {seat_id: sid, session_id: sess, turns});
    }
    const zr = zoneFor(role, params);
    if (zr.error) return json(zr.status, {error: zr.error});
    const z = zr.zone;
    const detail = method === "GET" && path !== "/api/releases/ci" && path.match(/^\/api\/(cases|seats|releases)\/([^/]+)$/);
    const selectedID = detail ? decodeURIComponent(detail[2]) : "";
    switch (detail ? "/api/" + detail[1] : path) {
      case "/api/menus": return json(200, menus(role, z));
      case "/api/settings/oidc": return role === "manager" ? json(200,{issuer:state.usersIssuer,client_id:"demo",environment_managed:true}) : json(403,{error:"administrator required"});
      case "/api/users": {
        if (role !== "manager") return json(403, {error: "manager privilege required"});
        return json(200, {
          issuer: state.usersIssuer,
          users: state.users,
          workspaces: state.settings.workspaces || [],
          workspace_contexts: state.workspaceContexts || {},
          workspace_peer_counts: workspacePeerCounts(),
          workspace_meta_revisions: state.workspaceMetaRevisions || {},
          repositories: (state.settings.repos || []).map(r => r.id),
          connectors: (state.settings.integrations || []).map(i => i.name)
        });
      }
      case "/api/workspace/config": {
        if (role !== "manager") return json(403, {error: "workspace admin privilege required"});
        return json(200, {
          workspaces: state.settings.workspaces || [],
          workspace_contexts: state.workspaceContexts || {},
          workspace_peer_counts: workspacePeerCounts(),
          workspace_meta_revisions: state.workspaceMetaRevisions || {},
          repositories: (state.settings.repos || []).map(r => r.id),
          connectors: (state.settings.integrations || []).map(i => i.name),
          seats: state.seats || []
        });
      }
      case "/api/routines/runs":
        return json(200, {zone:z, runs:[], total:0, routines:byZone(state.routines || [], z)});
      case "/api/scheduler/routines": {
        const seatFilter = String(params.get("seat_id") || "").trim();
        const st = schedulerStatusFor(z, seatFilter);
        return json(200, {
          zone: z,
          scheduler: st,
          routines: st.routines
        });
      }
      case "/api/cluster": {
        const localSeats = byZone(state.seats, z).map(s => ({
          id: s.seat_id,
          role: s.role_title || s.template || "",
          environment: s.repo_id || s.zone,
          busy: s.seat_id === "orders-api"
        }));
        return json(200, {
          local: {
            node_id: "node-seoul-hq",
            project: "orders-service",
            zone: z,
            online: true,
            seats: localSeats
          },
          peers: remoteNodesFor(z)
        });
      }
      case "/api/remote-handoffs": {
        if (role !== "manager") return json(403, {error: "manager privilege required"});
        const jobs = pendingRemoteHandoffs(z);
        if (params.get("count") === "1") return json(200, {count: jobs.length});
        return json(200, {zone: z, requests: jobs});
      }
      case "/api/inbox": {
        if (role !== "manager") return json(403, {error: "manager decision inbox requires secure manager privilege"});
        if (z !== "secure") return json(403, {error: "manager decision inbox requires secure zone"});
        const items = pending();
        const assignees = {}, inquiries = {}, case_links = {}, doc_refs = {}, ci_reports = {}, gitops_reports = {};
        for (const it of items) {
          assignees[it.decision_id] = assigneesForDecision(it);
          if (state.inquiries[it.decision_id]) inquiries[it.decision_id] = state.inquiries[it.decision_id];
          const refs = (state.docRefs || []).filter(r => r.case_id === it.case_id && (!r.decision_id || r.decision_id === it.decision_id));
          if (refs.length > 0) doc_refs[it.decision_id] = refs;
          if (!case_links[it.case_id]) {
            const lks = linksForCase(it.case_id, "secure");
            if (lks.length > 0) case_links[it.case_id] = lks;
          }
          if (it.kind === "deploy_approve" && it.ref_id) {
            const relRow = state.releases.find(r => r.release.release_id === it.ref_id);
            if (relRow?.ci_report) ci_reports[it.decision_id] = relRow.ci_report;
            if (relRow?.gitops_report) gitops_reports[it.decision_id] = relRow.gitops_report;
          }
        }
        const secSeats = byZone(state.seats, "secure");
        const seat_session_meta = Object.fromEntries(secSeats.map(s => [s.seat_id, buildDemoSeatMetaList(s)]));
        const seat_sessions = Object.fromEntries(secSeats.map(s => [s.seat_id, seat_session_meta[s.seat_id].map(m => m.session_id)]));
        const preferred_sessions = buildDemoPreferredMap(seat_session_meta);
        const case_sessions = Object.fromEntries(state.cases.filter(c => c.assigned_session).map(c => [c.case_id, c.assigned_session]));
        const case_seats = Object.fromEntries(state.cases.filter(c => c.assigned_seat).map(c => [c.case_id, c.assigned_seat]));
        const seat_runtime_states = Object.fromEntries(secSeats.map((s, idx) => {
          const st = idx === 0 ? "working" : (idx === 1 ? "idle" : "stopped");
          return [s.seat_id, {state: st, alive: st !== "stopped", active_runs: st === "working" ? 1 : 0}];
        }));
        return json(200, {
          remote_requests: pendingRemoteHandoffs(z), snapshot_token: snapshot(items), items, assignees, inquiries,
          active_releases: activeReleasesFor(z), workspace_projects: state.workspaceProjects || [],
          seat_sessions, seat_session_meta, preferred_sessions, seat_runtime_states, case_seats, case_sessions, case_links, doc_refs, ci_reports, gitops_reports
        });
      }
      case "/api/cases": {
        const vaults = state.settings.vaults.filter(v => z === "secure" || v.zone === "open").map(v => ({name: v.name, zone: v.zone}));
        const connectors = state.settings.integrations.filter(i => z === "secure" || i.zone === "open").map(i => ({name: i.name, provider: i.provider, zone: i.zone}));
        const cList = casesFor(z).filter(c => selectedID ? c.case_id === selectedID : !c.archived || params.get("include_archived") === "1");
        const cIdSet = new Set(cList.map(c => c.case_id));
        const issList = byZone(state.issues, z).map(i => ({
          ...i,
          active_case_id: z === "secure" || cIdSet.has(i.active_case_id) ? i.active_case_id : "",
          external_links: linksForIssue(i)
        }));
        return json(200, {
          zone: z,
          deployment_tier: state.settings.deployment_tier,
          investigate_enabled: z === "secure",
          execution_enabled: z === "secure",
          cases: cList,
          issues: issList,
          active_releases: activeReleasesFor(z),
          workspace_projects: z === "secure" ? (state.workspaceProjects || []) : [],
          squad_matrix: squadMatrixFor(z),
          seats: z === "secure" ? state.seats : [],
          ...(() => {
            const zsSeats = byZone(state.seats, z);
            const seat_session_meta = Object.fromEntries(zsSeats.map(s => [s.seat_id, buildDemoSeatMetaList(s)]));
            const seat_sessions = Object.fromEntries(zsSeats.map(s => [s.seat_id, seat_session_meta[s.seat_id].map(m => m.session_id)]));
            const preferred_sessions = buildDemoPreferredMap(seat_session_meta);
            const seat_runtime_states = Object.fromEntries(zsSeats.map((s, idx) => {
              const st = idx === 0 ? "working" : (idx === 1 ? "idle" : "stopped");
              return [s.seat_id, {state: st, alive: st !== "stopped", active_runs: st === "working" ? 1 : 0}];
            }));
            return {seat_sessions, seat_session_meta, preferred_sessions, seat_runtime_states};
          })(),
          vaults,
          connectors
        });
      }
      case "/api/seats": {
        const visibleSeats = byZone(state.seats, z).filter(s => !selectedID || s.seat_id === selectedID);
        const dossiers = {}, inquiries = {};
        for (const s of visibleSeats) {
          if (state.dossiers[s.seat_id]) dossiers[s.seat_id] = state.dossiers[s.seat_id];
          if (state.seatInquiries[s.seat_id]) inquiries[s.seat_id] = state.seatInquiries[s.seat_id];
        }
        return json(200, {
          zone: z,
          active_runs: activeRunsFor(z),
          local_node: "node-seoul-hq", remote_nodes: remoteNodesFor(z),
          configured_peers: role === "manager" ? (state.configuredPeers || []) : [],
          deployment_tier: state.settings.deployment_tier,
          endpoints: (state.settings.endpoints || []).map(e => e.name),
          endpoint_profiles: (state.settings.endpoints || [])
            .filter(e => z === "secure" || e.zone === "open")
            .map(e => ({
              name: e.name,
              zone: e.zone,
              harnesses: Array.isArray(e.harnesses) && e.harnesses.length > 0 ? e.harnesses : ["codex", "opencode", "claude"],
              fallback_model: e.fallback_model || "",
              supports_vision: true,
              supports_image_gen: false
            })),
          repos: z === "secure" ? ["orders-service", "payments-service"] : [],
          seat_runtime_states: Object.fromEntries(visibleSeats.map((s, idx) => {
            const st = idx === 0 ? "working" : (idx === 1 ? "idle" : "stopped");
            return [s.seat_id, {state: st, alive: st !== "stopped", active_runs: st === "working" ? 1 : 0}];
          })),
          team_roles: (state.teamRoles && state.teamRoles[z]) || {revision: 0, text: ""},
          judges: (state.judges || []).filter(j => z === "secure" || j.zone === z),
          templates: [
            {id: "code-readwrite", title_en: "Internal Workspace (Read & Write)", title_ko: "내부 수정 (읽기 및 쓰기)", summary_ko: "보안 구역 격리 워크트리에서 코드 탐색, 수정, 검증 러너 및 외부 자료 조회 가능 (호스트 비밀키 격리)", summary_en: "Reads and modifies code inside an isolated secure worktree (host credentials isolated)", default_zone: "secure", allowed_zones: ["secure"], modality: "text", required_capabilities: ["repo_read", "cell_write"], optional_capabilities: ["vision_input", "image_gen"], default_namespace: "services/**"},
            {id: "code-readonly", title_en: "Internal Read-Only (Inspect & Verify)", title_ko: "내부 읽기 전용 (분석 및 검증)", summary_ko: "보안 구역 저장소를 읽기 전용으로 조사 및 검증하며 파일 쓰기 권한 차단", summary_en: "Strictly read-only repository inspection and verification", default_zone: "secure", allowed_zones: ["secure"], modality: "text", required_capabilities: ["repo_read"], optional_capabilities: ["vision_input"], default_namespace: "reviews/**"},
            {id: "external-research", title_en: "External Work (Open Zone Only)", title_ko: "외부 작업 (개방 구역 전용)", summary_ko: "외부 허용 도메인 탐색, 시각/시장 분석, 대외 소통 초안 작성 (내부 저장소 마운트 차단)", summary_en: "Open-zone external endpoint for web research, visual analysis, and public comms (internal repos blocked)", default_zone: "open", allowed_zones: ["open"], modality: "text", required_capabilities: ["web_egress"], optional_capabilities: ["vision_input", "external_publish", "image_gen"], default_namespace: "research/**"}
          ],
          native_routes: z === "secure" ? [
            {template: "code-readwrite", delegate: "magi", zone: "secure", endpoint: "", model: "", capabilities: ["repo_read", "cell_write"]},
            {template: "code-readwrite", delegate: "codex", zone: "secure", endpoint: "", model: "", capabilities: ["repo_read", "cell_write", "vision_input"]},
            {template: "code-readwrite", delegate: "opencode", zone: "secure", endpoint: "", model: "", capabilities: ["repo_read", "cell_write", "vision_input"]},
            {template: "code-readwrite", delegate: "claude", zone: "secure", endpoint: "", model: "", capabilities: ["repo_read", "cell_write"]},
            {template: "code-readwrite", delegate: "agy", zone: "secure", endpoint: "", model: "", capabilities: ["repo_read", "cell_write"]},
            {template: "code-readonly", delegate: "magi", zone: "secure", endpoint: "", model: "", capabilities: ["repo_read"]},
            {template: "code-readonly", delegate: "codex", zone: "secure", endpoint: "", model: "", capabilities: ["repo_read", "vision_input"]},
            {template: "code-readonly", delegate: "opencode", zone: "secure", endpoint: "", model: "", capabilities: ["repo_read", "vision_input"]},
            {template: "code-readonly", delegate: "claude", zone: "secure", endpoint: "", model: "", capabilities: ["repo_read"]},
            {template: "code-readonly", delegate: "agy", zone: "secure", endpoint: "", model: "", capabilities: ["repo_read"]},
            {template: "external-research", delegate: "codex", zone: "open", endpoint: "", model: "", capabilities: ["web_egress", "vision_input", "external_publish"]},
            {template: "external-research", delegate: "opencode", zone: "open", endpoint: "", model: "", capabilities: ["web_egress", "vision_input", "external_publish"]},
            {template: "external-research", delegate: "agy", zone: "open", endpoint: "", model: "", capabilities: ["web_egress", "external_publish"]}
          ] : [
            {template: "external-research", delegate: "codex", zone: "open", endpoint: "", model: "", capabilities: ["web_egress", "vision_input", "external_publish"]},
            {template: "external-research", delegate: "opencode", zone: "open", endpoint: "", model: "", capabilities: ["web_egress", "vision_input", "external_publish"]},
            {template: "external-research", delegate: "agy", zone: "open", endpoint: "", model: "", capabilities: ["web_egress", "external_publish"]}
          ],
          runtime_providers: {
            magi: [
              {id: "claudecode", label: "claudecode (Claude Code)", prefix_model: true, models: ["opus", "sonnet", "haiku"]},
              {id: "codex", label: "codex (OpenAI Codex)", prefix_model: true, models: ["codex-default", "gpt-5.4", "o3"]},
              {id: "antigravity", label: "antigravity (Antigravity)", prefix_model: true, models: ["Gemini 3.1 Pro (High)", "Gemini 3.1 Flash (Medium)"]},
              {id: "default", label: "default (http://localhost:11434/v1)", prefix_model: true, models: ["qwen3-coder:30b", "gpt-oss:20b"]}
            ],
            claude: [
              {id: "claude", label: "Claude Code", prefix_model: false, models: ["opus", "sonnet", "haiku"]}
            ],
            codex: [
              {id: "codex", label: "OpenAI Codex", prefix_model: false, models: ["gpt-5.4", "o3", "o4-mini"]}
            ],
            agy: [
              {id: "agy", label: "Antigravity", prefix_model: false, models: ["Gemini 3.1 Pro (High)", "Gemini 3.1 Flash (Medium)"]}
            ],
            opencode: [
              {id: "anthropic", label: "anthropic", prefix_model: true, models: ["claude-opus-4-6", "claude-sonnet-4-6"]},
              {id: "ollama", label: "ollama", prefix_model: true, models: ["qwen3-coder:30b", "gpt-oss:20b"]}
            ]
          },
          template_routes: z === "secure" ? [
            {template: "code-readwrite", delegate: "codex", zone: "secure", endpoint: "corp-gateway", model: "gpt-5-codex", capabilities: ["repo_read", "cell_write", "vision_input"]},
            {template: "code-readwrite", delegate: "opencode", zone: "secure", endpoint: "corp-gateway", model: "gpt-5-codex", capabilities: ["repo_read", "cell_write", "vision_input"]},
            {template: "code-readwrite", delegate: "claude", zone: "secure", endpoint: "corp-gateway", model: "gpt-5-codex", capabilities: ["repo_read", "cell_write"]},
            {template: "code-readwrite", delegate: "codex", zone: "secure", endpoint: "corp-gateway", model: "qwen3-coder:30b", capabilities: ["repo_read", "cell_write"]},
            {template: "code-readwrite", delegate: "magi", zone: "secure", endpoint: "local-ollama", model: "local-qwen", capabilities: ["repo_read", "cell_write"]},
            {template: "code-readonly", delegate: "claude", zone: "secure", endpoint: "vpc-bedrock", model: "claude-private", capabilities: ["repo_read"]},
            {template: "external-research", delegate: "codex", zone: "open", endpoint: "public-gemini", model: "gemini-public", capabilities: ["web_egress", "vision_input"]},
            {template: "external-research", delegate: "agy", zone: "open", endpoint: "public-gemini", model: "gemini-public", capabilities: ["web_egress"]}
          ] : [
            {template: "external-research", delegate: "codex", zone: "open", endpoint: "public-gemini", model: "gemini-public", capabilities: ["web_egress", "vision_input"]},
            {template: "external-research", delegate: "agy", zone: "open", endpoint: "public-gemini", model: "gemini-public", capabilities: ["web_egress"]}
          ],
          seats: visibleSeats,
          routines: byZone(state.routines || [], z),
          ...(() => {
            const seat_session_meta = Object.fromEntries(visibleSeats.map(s => [s.seat_id, buildDemoSeatMetaList(s)]));
            const seat_sessions = Object.fromEntries(visibleSeats.map(s => [s.seat_id, seat_session_meta[s.seat_id].map(m => m.session_id)]));
            const preferred_sessions = buildDemoPreferredMap(seat_session_meta);
            return {seat_sessions, seat_session_meta, preferred_sessions};
          })(),
          dossiers,
          inquiries
        });
      }
      case "/api/releases": {
        const cList = visibleCases(z).map(c => ({
          case_id: c.case_id, goal: c.goal, state: c.state, zone: c.zone,
          repo_id: c.repo_id || "orders-service",
          archived: Boolean(c.archived),
          gates_passed: c.gates_passed, gates_total: c.gates_total,
          external_links: linksForCase(c.case_id, z)
        }));
        const cIds = new Set(cList.map(c => c.case_id));
        const rawRels = state.releases.filter(r => (!selectedID || r.release.release_id === selectedID) && (z === "secure" || r.release.zone === "open"));
        const rIds = new Set(rawRels.map(r => r.release.release_id));
        const iss = byZone(state.issues, z).map(i => ({
          ...i,
          active_case_id: z === "secure" || cIds.has(i.active_case_id) ? i.active_case_id : "",
          target_release_id: z === "secure" || rIds.has(i.target_release_id) ? i.target_release_id : "",
          external_links: linksForIssue(i)
        }));
        const issById = Object.fromEntries(iss.map(i => [i.issue_id, i]));
        const rels = rawRels.map(r => {
          const seen = new Set(), external_links = [];
          for (const iid of (r.release.included_issues || [])) {
            for (const lk of (issById[iid]?.external_links || [])) {
              if (!seen.has(lk.ref)) { seen.add(lk.ref); external_links.push(lk); }
            }
          }
          for (const cid of (r.release.included_cases || [])) {
            for (const lk of linksForCase(cid, z)) {
              if (!seen.has(lk.ref)) { seen.add(lk.ref); external_links.push(lk); }
            }
          }
          if (r.gitops_report?.app_url) {
            const ref = "argocd:" + r.gitops_report.application;
            if (!seen.has(ref)) {
              seen.add(ref);
              external_links.push({provider: "argocd", kind: "gitops", ref, label: `Argo CD ${r.gitops_report.application} (${r.gitops_report.sync_status}/${r.gitops_report.health_status})`, url: r.gitops_report.app_url});
            }
          }
          const published_docs = (state.publishedDocs || []).filter(p => p.entity_kind === "release" && p.entity_id === r.release.release_id && (z === "secure" || p.zone === "open"));
          for (const pd of published_docs) {
            if (pd.url) {
              const ref = `${pd.provider}:relnote:${r.release.release_id}:${pd.doc_id || pd.version}`;
              if (!seen.has(ref)) {
                seen.add(ref);
                external_links.push({provider: pd.provider, kind: "doc", ref, label: `Confluence 릴리즈 노트 #${pd.doc_id || "1"}`, url: pd.url});
              }
            }
          }
          const approved_waive_decisions = {};
          if (z === "secure") {
            for (const d of state.decisions) {
              if (d.kind === "milestone_waive" && d.resolved && d.selected_option === "approve_waive" && String(d.ref_id || "").startsWith(r.release.release_id + ":")) {
                approved_waive_decisions[d.ref_id.slice(r.release.release_id.length + 1)] = d.decision_id;
              }
            }
          }
          return {
            ...r,
            archived: Boolean(r.archived),
            archived_at: r.archived_at || "",
            can_archive: r.release.state === "released" || r.release.state === "rolled_back",
            published_docs,
            approved_waive_decisions,
            can_export_vault: z === "secure" && state.settings.vaults.length > 0,
            can_publish_wiki: z === "secure" && state.settings.integrations.some(i => i.provider === "confluence"),
            external_links
          };
        });
        const issIds = new Set(iss.map(i => i.issue_id));
        const fbs = byZone(state.feedbacks, z, "origin_zone").map(f => ({
          ...f,
          linked_issue_id: z === "secure" || issIds.has(f.linked_issue_id) ? f.linked_issue_id : ""
        }));
        const connectors = state.settings.integrations.filter(i => z === "secure" || i.zone === "open").map(i => ({name: i.name, provider: i.provider, zone: i.zone}));
        const has_connector_ci = connectors.some(c => c.provider === "github");
        const release_planners = {};
        if (z === "secure") {
          for (const seat of state.seats.filter(s => s.zone === "secure" && s.repo_id).sort((a, b) => a.seat_id.localeCompare(b.seat_id))) {
            release_planners[seat.repo_id] ??= seat.seat_id;
          }
        }
        const repo_heads = {
          "orders-service": {
            head_sha: "7f4e2a9c18b304d5e6f7a8b9c0d1e2f3a4b5c6d7",
            default_branch: "main",
            connector: "github-orders",
            gitops_connector: "argocd-prod",
            gitops_app: "orders-service-prod",
            canary_connector: "prom-canary",
            planner_seat: "orders-api",
            workflows: ["ci.yml", "e2e.yml"],
            suggested_milestones: [
              {milestone_id: "ci", title: "CI 빌드 및 단위 테스트", mode: "ci_auto", workflow: "ci.yml"},
              {milestone_id: "e2e", title: "E2E 통합 테스트", mode: "ci_auto", workflow: "e2e.yml"}
            ],
            commits: [
              {sha: "7f4e2a9c18b304d5e6f7a8b9c0d1e2f3a4b5c6d7", short_sha: "7f4e2a9", subject: "feat(billing): team plan tier API"},
              {sha: "3a91c0de48f2b19a77e1c2d3e4f5061728394a5b", short_sha: "3a91c0d", subject: "perf(orders): batch query p99 fix"}
            ]
          },
          "payments-service": {
            head_sha: "9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d",
            default_branch: "main",
            connector: "github-orders",
            gitops_connector: "argocd-prod",
            gitops_app: "payments-service-prod",
            canary_connector: "prom-canary",
            planner_seat: "payments-api",
            workflows: ["ci.yml", "release-e2e.yml"],
            suggested_milestones: [
              {milestone_id: "ci", title: "CI 빌드 및 단위 테스트", mode: "ci_auto", workflow: "ci.yml"},
              {milestone_id: "release-e2e", title: "E2E 통합 테스트", mode: "ci_auto", workflow: "release-e2e.yml"}
            ],
            commits: [
              {sha: "9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d", short_sha: "9c8d7e6", subject: "fix(payments): idempotency key check"}
            ]
          }
        };
        const seat_ids = state.seats.filter(s => z === "secure" || s.zone === "open").map(s => s.seat_id).sort();
        const projects = byZone(state.projects || [], z);
        return json(200, {
          zone: z, releases: rels, issues: iss, feedbacks: fbs, cases: cList, connectors, has_connector_ci, release_planners,
          projects, seat_ids, repo_heads, next_release_id: "REL-2026.12.15", next_version: "v2.5.0", today: "2026-12-03"
        });
      }
      case "/api/projects": {
        return json(200, {zone: z, projects: byZone(state.projects || [], z)});
      }
      case "/api/releases/ci": {
        const ghConns = state.settings.integrations.filter(i => i.provider === "github" && (z === "secure" || i.zone === "open"));
        const connector_ci = ghConns.map(c => {
          const matchRel = state.releases.find(r => r.ci_report?.connector === c.name);
          if (matchRel?.ci_report) return matchRel.ci_report;
          return {
            connector: c.name, provider: "github", repo: c.repo || "acme/orders-service",
            candidate_sha: "7f4e2a9c18b304d5e6f7a8b9c0d1e2f3a4b5c6d7",
            required_workflows: c.required_workflows || ["ci.yml"],
            overall_status: "passed",
            checks: (c.required_workflows || ["ci.yml"]).map(w => ({
              provider: "github", repo: c.repo || "acme/orders-service", workflow: w,
              commit_sha: "7f4e2a9c18b304d5e6f7a8b9c0d1e2f3a4b5c6d7", status: "passed",
              completed_at: "2026-11-28T16:40:12Z", run_url: `https://github.com/${c.repo || "acme/orders-service"}/actions`
            }))
          };
        });
        return json(200, {zone: z, connector_ci});
      }
      case "/api/agents": {
        const canOperateAgents = role === "manager" && z === "secure";
        const scopedAgents = byZone(state.agents, z).map(a => {
          if (!a.provider_quota) return a;
          return {
            ...a,
            provider_quota: {
              ...a.provider_quota,
              can_refresh: Boolean(a.provider_quota.can_refresh && canOperateAgents && a.zone === "secure")
            }
          };
        });
        return json(200, {
          zone: z,
          workspace_id: params.get("workspace_id") || "nerv",
          node_admin: role === "manager",
          can_operate_workspace_agents: canOperateAgents,
          agents: scopedAgents,
          seats: byZone(state.seats, z),
          active_runs: activeRunsFor(z),
          recent_outputs: latestOutputsByDelegate(z),
          companion_workloads: companionWorkloadsFor(z),
          squad_matrix: squadMatrixFor(z),
          scheduler: schedulerStatusFor(z)
        });
      }
      case "/api/telemetry/usage": return json(200, usageFor(z));
      case "/api/capabilities":
      case "/api/setup/capabilities": {
        const modeVal = params.get("mode") || (path.startsWith("/api/setup/") ? "initial" : "workspace");
        state.capState = state.capState || {
          revision: "demo-cap-v1",
          enabled: { repo: true, seats: true, connector: true, stages: true },
          providers: { "pr.provider": "github-orders", "ci.provider": "github-orders" },
        };
        const en = state.capState.enabled;
        return json(200, {
          contract_version: 1,
          revision: state.capState.revision,
          mode: modeVal,
          zone: z,
          workspace_id: params.get("workspace_id") || "nerv",
          granted_permissions: ["repository.read", "pull_request.write"],
          features: [
            {
              id: "repo", version: "1.0.0", modes: ["initial", "workspace", "join_cluster"], order: 10,
              configurable: true, ui_extension_ids: [], permissions: ["repository.read"],
              provides: [{capability: "repository.git", version: "1.0.0"}], requires: [], optional: [], conflicts: [],
              desired_state: en.repo ? "enabled" : "disabled",
              effective_state: en.repo ? "enabled" : "disabled", reasons: [], later_path: "/settings",
            },
            {
              id: "seats", version: "1.0.0", modes: ["initial", "workspace", "join_cluster"], order: 20,
              configurable: true, ui_extension_ids: ["seats"], permissions: [],
              provides: [{capability: "companion.manage", version: "1.0.0"}], requires: [], optional: [], conflicts: [],
              desired_state: en.seats ? "enabled" : "disabled",
              effective_state: en.seats ? "enabled" : "disabled", reasons: [], later_path: "/companions",
            },
            {
              id: "connector", version: "1.0.0", modes: ["initial", "workspace"], order: 30,
              configurable: true, ui_extension_ids: [], permissions: ["pull_request.write"],
              provides: [{capability: "pr.provider", version: "1.0.0"}, {capability: "ci.provider", version: "1.0.0"}],
              requires: [], optional: [], conflicts: [],
              providers: [
                {id: "github-orders", label: "GitHub (acme/orders-service)", capabilities: ["pr.provider", "ci.provider"]},
                {id: "gitlab-orders", label: "GitLab (acme/orders-service)", capabilities: ["pr.provider", "ci.provider"]},
              ],
              current_providers: { ...state.capState.providers },
              desired_state: en.connector ? "enabled" : "disabled",
              effective_state: en.connector ? "enabled" : "disabled", reasons: [], later_path: "/settings",
            },
            {
              id: "stages", version: "1.0.0", modes: ["initial", "workspace"], order: 40,
              configurable: true, ui_extension_ids: ["releases"], permissions: [],
              provides: [{capability: "stage.manage", version: "1.0.0"}], requires: [], optional: [], conflicts: [],
              conditional_requires: [
                {when: "pr_automation", requires: [{capability: "pr.provider", version: "1.0.0"}]},
                {when: "backmerge", requires: [{capability: "pr.provider", version: "1.0.0"}]},
                {when: "ci", requires: [{capability: "ci.provider", version: "1.0.0"}]},
              ],
              desired_state: en.stages ? "enabled" : "disabled",
              effective_state: en.stages ? "enabled" : "disabled", reasons: [], later_path: "/releases/stages",
            },
          ],
        });
      }
      case "/api/settings": {
        if (role !== "manager" || z !== "secure") {
          return json(200, {
            zone: z, can_manage: false, is_manager_session: role === "manager",
            can_manage_workspace_scheduler: false,
            deployment_tier: state.settings.deployment_tier,
            scheduler_status: schedulerStatusFor(z)
          });
        }
        return json(200, {
          zone: z, can_manage: true, is_manager_session: true,
          can_manage_workspace_scheduler: true,
          ...state.settings,
          scheduler_status: schedulerStatusFor(z)
        });
      }
      default: return json(404, {error: "unknown API endpoint"});
    }
  }

  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    let path = url.pathname;
    if (BASE && (path.startsWith(BASE + "/api/") || path.startsWith(BASE + "/auth/"))) path = path.slice(BASE.length);
    if (url.origin !== location.origin || (!path.startsWith("/api/") && !path.startsWith("/auth/"))) return realFetch(input, init);
    return handle(path, url.searchParams, init);
  };

  function decorate() {
    const banner = document.createElement("div");
    banner.id = "demo-banner";
    banner.setAttribute("role", "note");
    const verPrefix = DEMO_VERSION ? `데모 (${DEMO_VERSION})` : "데모";
    banner.textContent = `${verPrefix} — 모든 데이터는 가짜이며 실제 NERV 서버나 에이전트, 토큰과 연결되지 않습니다. 새로고침하면 처음 상태로 돌아갑니다.`;
    document.body.prepend(banner);
    const hint = document.querySelector("#login-form .hint");
    if (hint) hint.textContent = "데모 토큰 — 관리자: demo-manager | 열람자(open 구역): demo-viewer";
    const form = document.getElementById("login-form"), connect = document.getElementById("connect"), input = document.getElementById("token");
    if (!form || !connect || !input) return;
    const quick = document.createElement("div");
    quick.className = "demo-quick";
    for (const [label, value, iconName] of [["관리자로 체험", "demo-manager", "shield-halved"], ["열람자로 체험", "demo-viewer", "users"]]) {
      const button = document.createElement("md-outlined-button");
      button.setAttribute("type", "button");
      const ic = window.__nervIcons?.svg?.(iconName, { size: "sm", slot: "icon" });
      if (ic) button.append(ic);
      button.append(document.createTextNode(label));
      button.addEventListener("click", () => {
        const attempt = tries => {
          if (connect.disabled && tries < 100) { setTimeout(() => attempt(tries + 1), 100); return; }
          input.value = value;
          form.requestSubmit();
        };
        attempt(0);
      });
      quick.append(button);
    }
    connect.after(quick);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", decorate);
  else decorate();
})();
