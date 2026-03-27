const DATA_BASE = "./data";

const state = {
  summary: null,
  entities: [],
};

const SEARCH_EXAMPLES = ["金融", "银行", "会计", "预测", "审稿快", "低费用", "附表2"];

const TOPIC_MAP = {
  finance: ["finance", "financial", "bank", "banking", "asset", "market", "markets", "trading", "investment", "portfolio", "fintech", "insurance", "risk", "金融", "银行", "证券", "资本市场", "财务", "保险"],
  forecast: ["forecast", "forecasting", "time series", "prediction", "predictive", "预测", "时间序列"],
  econ: ["economics", "economic", "econometric", "econometrics", "macro", "micro", "计量", "经济学", "宏观", "微观"],
  om: ["operations research", "optimization", "optimisation", "operational", "logistics", "supply chain", "运筹", "优化", "调度", "物流"],
  data: ["data", "ai", "machine learning", "artificial intelligence", "analytics", "information systems", "algorithm", "数据", "人工智能", "算法", "信息系统"],
};

const FINANCE_CORE_TOKENS = ["finance", "financial", "bank", "banking", "asset", "assets", "portfolio", "trading", "investment", "investments", "fintech", "insurance", "insurer", "actuarial", "accounting", "accountability", "财务", "金融", "银行", "证券", "保险", "精算", "会计"];

const TOPIC_LABELS = {
  finance: "金融",
  forecast: "预测",
  econ: "经济/计量",
  om: "运筹/优化",
  data: "数据/算法",
};

const TIMING_SOURCE_LABELS = {
  official_review_metric: "官方外审时间",
  official_first_decision_only: "官方首决定",
  official_acceptance_only: "官方录用时间",
  official_no_numeric_metric: "官方无数值",
  community_estimate: "社区估计",
  not_found: "未取到",
};

const TIMING_SOURCE_PRIORITY = {
  official_review_metric: 5,
  official_first_decision_only: 4,
  official_acceptance_only: 3,
  official_no_numeric_metric: 2,
  community_estimate: 1,
  not_found: 0,
};

const SEARCH_ALIASES = {
  forcasting: "forecasting",
  "journal of forcasting": "journal of forecasting",
};

function reviewMetric(entity) {
  return entity?.ranking?.review_decision_months ?? null;
}

function firstDecisionMetric(entity) {
  return entity?.ranking?.first_decision_months ?? null;
}

function acceptanceMetric(entity) {
  return entity?.ranking?.acceptance_months ?? null;
}

function feeValue(entity) {
  return entity?.ranking?.mandatory_fee_usd ?? null;
}

function difficultyValue(entity) {
  return entity?.ranking?.difficulty ?? null;
}

function fitValue(entity) {
  return entity?.ranking?.fit_for_coding_algorithm_student ?? null;
}

function hasSourceConflict(entity) {
  return (entity.source_flags || []).includes("cross_appendix_conflict");
}

function timingLevel(entity) {
  return entity?.ranking?.timing_source_level || "not_found";
}

function timingStatus(entity) {
  if (reviewMetric(entity) != null) return "review_known";
  if (firstDecisionMetric(entity) != null) return "first_only";
  if (acceptanceMetric(entity) != null) return "accept_only";
  return "fully_missing";
}

function timingStatusLabel(entity) {
  return {
    review_known: "有外审后决定",
    first_only: "仅首个决定",
    accept_only: "仅录用时间",
    fully_missing: "时间未公开",
  }[timingStatus(entity)];
}

function topicHitCount(entity, topic) {
  const tokens = TOPIC_MAP[topic] || [];
  const ranking = entity.ranking || {};
  const text = [
    entity.primary_name,
    ...(entity.all_names || []),
    ...(ranking.scope_match_keywords || []),
    ...(ranking.evidence_notes || []).slice(0, 3),
  ]
    .join(" ")
    .toLowerCase();
  return tokens.filter((token) => text.includes(token)).length;
}

function topicMatch(entity, topic) {
  if (!topic) return true;
  return topicHitCount(entity, topic) > 0;
}

function appendixMatch(entity, appendixFilter) {
  if (!appendixFilter) return true;
  return (entity.entries || []).some((entry) => formatAppendixShort(entry) === appendixFilter);
}

function financeScore(entity) {
  return topicHitCount(entity, "finance") * 10 + (fitValue(entity) || 0) - (difficultyValue(entity) || 10);
}

function financeCoreMatch(entity) {
  const ranking = entity.ranking || {};
  const text = [entity.primary_name, ...(ranking.scope_match_keywords || [])].join(" ").toLowerCase();
  return FINANCE_CORE_TOKENS.some((token) => text.includes(token));
}

function isFinanceFriendly(entity) {
  return financeCoreMatch(entity) && financeScore(entity) >= 10;
}

function compareNumber(a, b, nullsLast = true) {
  const left = a ?? (nullsLast ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY);
  const right = b ?? (nullsLast ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY);
  return left - right;
}

function formatCurrency(value) {
  return value == null ? "未公开" : `$${value}`;
}

function formatMonths(value) {
  return value == null ? "未公开" : `${value} 月`;
}

function formatValue(value, fallback = "未公开") {
  return value == null || value === "" ? fallback : value;
}

function timingEvidenceScore(entity) {
  return TIMING_SOURCE_PRIORITY[timingLevel(entity)] || 0;
}

function graduationBucket(entity) {
  const difficulty = difficultyValue(entity);
  const review = reviewMetric(entity);

  if (hasSourceConflict(entity)) return "conflict";
  if (review != null && difficulty != null && difficulty <= 7 && timingEvidenceScore(entity) >= 1) return "main";
  if (review != null && difficulty != null && difficulty <= 8) return "watch";
  if (timingStatus(entity) === "first_only") return "first_only";
  if (review != null) return "hard";
  return "missing";
}

function bucketLabel(bucket) {
  return {
    main: "主榜",
    watch: "次选",
    first_only: "仅首决定",
    hard: "高难",
    missing: "缺时间",
    conflict: "冲突",
  }[bucket];
}

function graduationScore(entity) {
  const difficulty = difficultyValue(entity) ?? 10;
  const fit = fitValue(entity) ?? 0;
  const review = reviewMetric(entity);
  const fee = feeValue(entity);
  const evidence = timingEvidenceScore(entity);

  const reviewPart = review == null ? 0 : Math.max(0, 100 - review * 12);
  const feePart = fee == null ? 45 : Math.max(0, 100 - fee / 25);
  const difficultyPart = Math.max(0, 100 - difficulty * 10);
  const fitPart = fit * 10;
  const evidencePart = evidence * 10;
  const conflictPenalty = hasSourceConflict(entity) ? 40 : 0;

  return Math.round(reviewPart * 0.32 + feePart * 0.2 + difficultyPart * 0.28 + fitPart * 0.12 + evidencePart * 0.08 - conflictPenalty);
}

function sortForGraduation(a, b) {
  const bucketOrder = { main: 0, watch: 1, first_only: 2, hard: 3, missing: 4, conflict: 5 };
  return (
    compareNumber(bucketOrder[graduationBucket(a)], bucketOrder[graduationBucket(b)]) ||
    compareNumber(difficultyValue(a), difficultyValue(b)) ||
    compareNumber(reviewMetric(a), reviewMetric(b)) ||
    compareNumber(feeValue(a), feeValue(b)) ||
    compareNumber(-timingEvidenceScore(a), -timingEvidenceScore(b), false) ||
    compareNumber(-(fitValue(a) ?? 0), -(fitValue(b) ?? 0), false) ||
    a.primary_name.localeCompare(b.primary_name)
  );
}

function sortForEasyFastCheap(a, b) {
  return (
    compareNumber(graduationBucket(a) === "main" ? 0 : 1, graduationBucket(b) === "main" ? 0 : 1) ||
    compareNumber(difficultyValue(a), difficultyValue(b)) ||
    compareNumber(reviewMetric(a), reviewMetric(b)) ||
    compareNumber(feeValue(a), feeValue(b)) ||
    compareNumber(-timingEvidenceScore(a), -timingEvidenceScore(b), false) ||
    a.primary_name.localeCompare(b.primary_name)
  );
}

const SORTERS = {
  easy_fast_cheap: (a, b) => sortForEasyFastCheap(a, b),
  graduation: (a, b) => sortForGraduation(a, b),
  finance: (a, b) =>
    compareNumber(graduationBucket(a) === "main" ? 0 : 1, graduationBucket(b) === "main" ? 0 : 1) ||
    compareNumber(difficultyValue(a), difficultyValue(b)) ||
    compareNumber(reviewMetric(a), reviewMetric(b)) ||
    compareNumber(feeValue(a), feeValue(b)) ||
    compareNumber(-(financeScore(a)), -(financeScore(b)), false) ||
    a.primary_name.localeCompare(b.primary_name),
  review: (a, b) =>
    compareNumber(reviewMetric(a) == null ? 1 : 0, reviewMetric(b) == null ? 1 : 0) ||
    compareNumber(reviewMetric(a), reviewMetric(b)) ||
    compareNumber(difficultyValue(a), difficultyValue(b)) ||
    compareNumber(feeValue(a), feeValue(b)) ||
    a.primary_name.localeCompare(b.primary_name),
  fee: (a, b) =>
    compareNumber(feeValue(a), feeValue(b)) ||
    compareNumber(difficultyValue(a), difficultyValue(b)) ||
    compareNumber(reviewMetric(a), reviewMetric(b)) ||
    a.primary_name.localeCompare(b.primary_name),
  difficulty: (a, b) =>
    compareNumber(difficultyValue(a), difficultyValue(b)) ||
    compareNumber(reviewMetric(a), reviewMetric(b)) ||
    compareNumber(feeValue(a), feeValue(b)) ||
    a.primary_name.localeCompare(b.primary_name),
};

function activeSearchText() {
  const raw = document.getElementById("search-input").value.trim().toLowerCase();
  return SEARCH_ALIASES[raw] || raw;
}

function matchSearch(entity, search) {
  if (!search) return true;
  const ranking = entity.ranking || {};
  const haystack = [
    entity.primary_name,
    ...(entity.all_names || []),
    ...(entity.issns || []),
    ...entity.disciplines,
    ...entity.appendices,
    ...(ranking.scope_match_keywords || []),
    ranking.publisher || "",
  ]
    .join(" ")
    .toLowerCase();

  if (search === "审稿快") return reviewMetric(entity) != null && reviewMetric(entity) <= 2.5;
  if (search === "低费用") return (feeValue(entity) ?? 0) <= 300;
  if (search === "附表2") return entity.appendices.some((item) => item.includes("附表2"));
  return haystack.includes(search);
}

function filteredEntities() {
  const discipline = document.getElementById("discipline-filter").value;
  const timingFilter = document.getElementById("timing-filter").value;
  const topic = document.getElementById("topic-filter").value;
  const appendixFilter = document.getElementById("appendix-filter").value;
  const difficultyMax = document.getElementById("difficulty-filter").value;
  const reviewMax = document.getElementById("review-max-filter").value;
  const feeMax = document.getElementById("fee-max-filter").value;
  const financeOnly = document.getElementById("finance-only").checked;
  const strictMode = document.getElementById("strict-only").checked;
  const search = activeSearchText();
  const sortKey = document.getElementById("sort-filter").value;

  return state.entities
    .filter((entity) => entity.ranking)
    .filter((entity) => {
      if (discipline && !entity.disciplines.includes(discipline)) return false;
      if (timingFilter && timingStatus(entity) !== timingFilter) return false;
      if (financeOnly && !isFinanceFriendly(entity)) return false;
      if (!topicMatch(entity, topic)) return false;
      if (!appendixMatch(entity, appendixFilter)) return false;
      if (!matchSearch(entity, search)) return false;
      if (difficultyMax && (difficultyValue(entity) == null || difficultyValue(entity) > Number(difficultyMax))) return false;
      if (reviewMax && (reviewMetric(entity) == null || reviewMetric(entity) > Number(reviewMax))) return false;
      if (feeMax && (feeValue(entity) == null || feeValue(entity) > Number(feeMax))) return false;
      if (strictMode && graduationBucket(entity) !== "main") return false;
      return true;
    })
    .sort(SORTERS[sortKey] || SORTERS.graduation);
}

function activeFilterReasons() {
  const reasons = [];
  if (document.getElementById("discipline-filter").value) reasons.push("学科");
  if (document.getElementById("timing-filter").value) reasons.push("时间状态");
  if (document.getElementById("topic-filter").value) reasons.push("方向");
  if (document.getElementById("appendix-filter").value) reasons.push("出处等级");
  if (document.getElementById("difficulty-filter").value) reasons.push("最高难度");
  if (document.getElementById("review-max-filter").value) reasons.push("最快外审");
  if (document.getElementById("fee-max-filter").value) reasons.push("最高费用");
  if (document.getElementById("finance-only").checked) reasons.push("只看偏金融");
  if (document.getElementById("strict-only").checked) reasons.push("只看主榜");
  if (activeSearchText()) reasons.push("搜索词");
  return reasons;
}

function emptyFilterHint() {
  const reasons = activeFilterReasons();
  if (!reasons.length) return "当前没有结果。";
  return `当前没有结果，可能是这些条件卡得太严：${reasons.join("、")}。可尝试点“清空筛选”后重试。`;
}

function shortlist(entities) {
  return entities.filter((entity) => graduationBucket(entity) === "main");
}

function createMetric(label, value) {
  const item = document.createElement("div");
  item.className = "metric";
  item.innerHTML = `<span class="metric-label">${label}</span><strong class="metric-value">${value}</strong>`;
  return item;
}

function renderHero() {
  const metrics = document.getElementById("hero-metrics");
  const strictCount = shortlist(state.entities).length;
  const reviewKnown = state.entities.filter((entity) => reviewMetric(entity) != null).length;
  metrics.innerHTML = "";
  metrics.append(
    createMetric("总期刊", state.summary.unique_entity_count),
    createMetric("已调研", state.summary.researched_entity_count),
    createMetric("有外审时间", reviewKnown),
    createMetric("主榜候选", strictCount),
  );
}

function renderSearchHints() {
  const box = document.getElementById("search-hints");
  box.innerHTML = "";
  SEARCH_EXAMPLES.forEach((item) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "hint-chip";
    btn.textContent = item;
    btn.addEventListener("click", () => {
      document.getElementById("search-input").value = item;
      renderAll();
    });
    box.appendChild(btn);
  });
}

function applyPreset(preset) {
  document.getElementById("search-input").value = "";
  document.getElementById("discipline-filter").value = "";
  document.getElementById("sort-filter").value = "easy_fast_cheap";
  document.getElementById("timing-filter").value = "";
  document.getElementById("topic-filter").value = "";
  document.getElementById("difficulty-filter").value = "";
  document.getElementById("review-max-filter").value = "";
  document.getElementById("fee-max-filter").value = "";
  document.getElementById("finance-only").checked = false;
  document.getElementById("strict-only").checked = false;

  if (preset === "graduate_fast") {
    document.getElementById("strict-only").checked = true;
    document.getElementById("difficulty-filter").value = "6";
    document.getElementById("review-max-filter").value = "3";
    document.getElementById("fee-max-filter").value = "300";
    document.getElementById("sort-filter").value = "easy_fast_cheap";
  }
  if (preset === "finance_fast") {
    document.getElementById("finance-only").checked = true;
    document.getElementById("topic-filter").value = "finance";
    document.getElementById("strict-only").checked = true;
    document.getElementById("difficulty-filter").value = "6";
    document.getElementById("review-max-filter").value = "3";
    document.getElementById("fee-max-filter").value = "300";
    document.getElementById("sort-filter").value = "finance";
  }
  if (preset === "low_cost") {
    document.getElementById("fee-max-filter").value = "100";
    document.getElementById("sort-filter").value = "fee";
  }
  if (preset === "review_only") {
    document.getElementById("timing-filter").value = "review_known";
    document.getElementById("review-max-filter").value = "3";
    document.getElementById("sort-filter").value = "review";
  }

  renderAll();
}

function resetFilters() {
  document.getElementById("search-input").value = "";
  document.getElementById("discipline-filter").value = "";
  document.getElementById("sort-filter").value = "easy_fast_cheap";
  document.getElementById("timing-filter").value = "";
  document.getElementById("topic-filter").value = "";
  document.getElementById("appendix-filter").value = "";
  document.getElementById("difficulty-filter").value = "";
  document.getElementById("review-max-filter").value = "";
  document.getElementById("fee-max-filter").value = "";
  document.getElementById("finance-only").checked = false;
  document.getElementById("strict-only").checked = false;
  renderAll();
}

function populateFilters() {
  const disciplineSelect = document.getElementById("discipline-filter");
  [...new Set(state.entities.flatMap((item) => item.disciplines))]
    .sort()
    .forEach((discipline) => {
      const option = document.createElement("option");
      option.value = discipline;
      option.textContent = discipline;
      disciplineSelect.appendChild(option);
    });

  const appendixSelect = document.getElementById("appendix-filter");
  const appendixLabels = [];
  state.entities.forEach((entity) => {
    (entity.entries || []).forEach((entry) => {
      const label = formatAppendixShort(entry);
      if (!appendixLabels.includes(label)) appendixLabels.push(label);
    });
  });
  appendixLabels.sort().forEach((label) => {
    const option = document.createElement("option");
    option.value = label;
    option.textContent = label;
    appendixSelect.appendChild(option);
  });
}

function formatAppendixShort(entry) {
  return `${entry.discipline} · ${entry.appendix_title}`;
}

function sourcePills(entity, limit = 3) {
  const seen = new Set();
  const parts = [];
  (entity.entries || []).forEach((entry) => {
    const label = formatAppendixShort(entry);
    if (!seen.has(label)) {
      seen.add(label);
      parts.push(label);
    }
  });
  return parts.slice(0, limit);
}

function topicBadges(entity) {
  return Object.keys(TOPIC_MAP)
    .filter((topic) => topicHitCount(entity, topic) > 0)
    .slice(0, 3)
    .map((topic) => `<span class="mini-pill">${TOPIC_LABELS[topic]}</span>`)
    .join("");
}

function rowReason(entity) {
  const parts = [];
  parts.push(timingStatusLabel(entity));
  parts.push(TIMING_SOURCE_LABELS[timingLevel(entity)] || "未分类");
  if ((entity.entries || []).length > 1) parts.push(`多出处 ${sourcePills(entity, 4).length}`);
  if (hasSourceConflict(entity)) parts.push("源文件冲突");
  if (difficultyValue(entity) != null) parts.push(`难度 ${difficultyValue(entity)}/10`);
  return parts.join(" · ");
}

function renderSnapshot(entities) {
  const host = document.getElementById("snapshot");
  const mainCount = entities.filter((entity) => graduationBucket(entity) === "main").length;
  const watchCount = entities.filter((entity) => graduationBucket(entity) === "watch").length;
  const firstOnlyCount = entities.filter((entity) => graduationBucket(entity) === "first_only").length;
  const missingCount = entities.filter((entity) => graduationBucket(entity) === "missing").length;
  const conflictCount = entities.filter(hasSourceConflict).length;
  host.innerHTML = `
    <div class="snapshot-card"><span>当前命中</span><strong>${entities.length}</strong></div>
    <div class="snapshot-card"><span>主榜</span><strong>${mainCount}</strong></div>
    <div class="snapshot-card"><span>次选</span><strong>${watchCount}</strong></div>
    <div class="snapshot-card"><span>仅首决定</span><strong>${firstOnlyCount}</strong></div>
    <div class="snapshot-card"><span>缺时间</span><strong>${missingCount}</strong></div>
    <div class="snapshot-card"><span>源冲突</span><strong>${conflictCount}</strong></div>
  `;
}

function renderLeaderboard(entities) {
  const board = document.getElementById("leaderboard-list");
  const title = document.getElementById("leaderboard-title");
  const strict = document.getElementById("strict-only").checked;
  const financeOnly = document.getElementById("finance-only").checked;
  const sortKey = document.getElementById("sort-filter").value;

  let source = shortlist(entities);
  if (financeOnly) {
    source = source.filter((entity) => isFinanceFriendly(entity));
  }
  if (!source.length && !strict) {
    source = entities.filter((entity) => ["main", "watch"].includes(graduationBucket(entity)));
  }

  if (sortKey === "easy_fast_cheap") {
    title.textContent = financeOnly ? "金融低难度快毕业榜" : "低难度快毕业榜";
  } else {
    title.textContent = financeOnly ? "金融毕业主榜" : "毕业主榜";
  }
  board.innerHTML = "";

  source.slice(0, 12).forEach((entity, index) => {
    const sources = sourcePills(entity, 2);
    const item = document.createElement("article");
    item.className = "leader-row";
    item.innerHTML = `
      <div class="leader-rank">${String(index + 1).padStart(2, "0")}</div>
      <div class="leader-main">
        <div class="leader-source-row">
          ${sources.map((label) => `<span class="source-pill">${label}</span>`).join("")}
        </div>
        <div class="leader-title">${entity.primary_name}</div>
        <div class="leader-sub">${rowReason(entity)}</div>
      </div>
      <div class="leader-meta">
        <span>${formatMonths(reviewMetric(entity))}</span>
        <span>${formatCurrency(feeValue(entity))}</span>
        <span>${sources.length} 个出处</span>
      </div>
    `;
    board.appendChild(item);
  });

  if (!source.length) {
    board.innerHTML = `<div class="empty-state">${emptyFilterHint()}</div>`;
  }
}

function renderCards(entities) {
  const grid = document.getElementById("catalog-grid");
  document.getElementById("catalog-count").textContent = `显示 ${Math.min(entities.length, 120)} / ${entities.length}`;
  grid.innerHTML = "";

  if (!entities.length) {
    grid.innerHTML = `<div class="empty-state">${emptyFilterHint()}</div>`;
    return;
  }

  entities.slice(0, 120).forEach((entity) => {
    const ranking = entity.ranking || {};
    const firstEntry = entity.entries?.[0];
    const sources = sourcePills(entity, 4);
    const timingText = reviewMetric(entity) != null ? `外审后决定 ${formatMonths(reviewMetric(entity))}` : timingStatusLabel(entity);
    const feeText = `费用 ${formatCurrency(feeValue(entity))}`;
    const diffText = `难度 ${formatValue(difficultyValue(entity), "?")}/10`;
    const links = (ranking.timing_links || ranking.source_links || []).slice(0, 3);

    const card = document.createElement("article");
    card.className = `journal-row is-${graduationBucket(entity)}`;
    card.innerHTML = `
      <div class="journal-main">
        <div class="journal-top">
          <span class="bucket-tag bucket-${graduationBucket(entity)}">${bucketLabel(graduationBucket(entity))}</span>
          <span class="score-chip">${graduationScore(entity)}</span>
          ${(entity.entries || []).length > 1 ? '<span class="warn-pill">多出处</span>' : ""}
          ${hasSourceConflict(entity) ? '<span class="warn-pill">冲突</span>' : ""}
        </div>
        <div class="source-row">
          ${sources.map((label) => `<span class="source-pill">${label}</span>`).join("")}
        </div>
        <h3>${entity.primary_name}</h3>
        <p class="journal-meta">${timingText} · ${feeText} · ${diffText}</p>
        <p class="journal-sub">${rowReason(entity)}</p>
        <div class="mini-pills">
          <span class="mini-pill">${TIMING_SOURCE_LABELS[timingLevel(entity)] || "未分类"}</span>
          ${topicBadges(entity)}
        </div>
      </div>
      <div class="journal-side">
        <div class="journal-side-block">
          <span>出处</span>
          <strong>${entity.appendices.slice(0, 2).join(" · ") || "未分配"}</strong>
        </div>
        <div class="journal-side-block">
          <span>ISSN</span>
          <strong>${entity.issns?.[0] || "无"}</strong>
        </div>
        <div class="journal-links">
          ${links.map((link, idx) => `<a href="${link}" target="_blank" rel="noreferrer">来源 ${idx + 1}</a>`).join("")}
        </div>
      </div>
    `;
    grid.appendChild(card);
  });
}

function renderAll() {
  const entities = filteredEntities();
  renderSnapshot(entities);
  renderLeaderboard(entities);
  renderCards(entities);
}

async function boot() {
  const [summary, entities] = await Promise.all([
    fetch(`${DATA_BASE}/summary.json`).then((res) => res.json()),
    fetch(`${DATA_BASE}/entities_enriched.json`).then((res) => res.json()),
  ]);

  state.summary = summary;
  state.entities = entities;

  renderHero();
  renderSearchHints();
  populateFilters();
  renderAll();

  ["search-input", "discipline-filter", "sort-filter", "timing-filter", "topic-filter", "appendix-filter", "difficulty-filter", "review-max-filter", "fee-max-filter", "finance-only", "strict-only"].forEach((id) => {
    const node = document.getElementById(id);
    node.addEventListener("input", renderAll);
    node.addEventListener("change", renderAll);
  });

  document.querySelectorAll("[data-preset]").forEach((node) => {
    node.addEventListener("click", () => applyPreset(node.dataset.preset));
  });

  document.getElementById("reset-filters").addEventListener("click", resetFilters);
}

boot();
