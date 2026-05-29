import {
  buildIndexes,
  getMonsterLocationDetails,
  isConcreteMonster,
  locationDetailLabel,
  locationLabel,
  monsterLabel,
  monsterSearchLabel,
  monsterSubLabel,
  solvePlan,
} from "./planner.js";

const STORAGE_KEY = "dqm3-mix-state-v1";
const DATA_FILES = {
  monsters: "data/raw/Monster.json",
  syntheses: "data/raw/MonsterSynthesis.json",
  monsterLocations: "data/raw/MonsterLocation.json",
  locations: "data/raw/Location.json",
  ranks: "data/raw/Rank.json",
  families: "data/raw/Family.json",
  seasons: "data/raw/Season.json",
  weather: "data/raw/Weather.json",
};

const elements = {
  statusStrip: document.querySelector("#statusStrip"),
  targetFilter: document.querySelector("#targetFilter"),
  targetSelect: document.querySelector("#targetSelect"),
  ownedFilter: document.querySelector("#ownedFilter"),
  ownedSelect: document.querySelector("#ownedSelect"),
  addOwnedButton: document.querySelector("#addOwnedButton"),
  clearOwnedButton: document.querySelector("#clearOwnedButton"),
  ownedChips: document.querySelector("#ownedChips"),
  presetButtons: document.querySelector("#presetButtons"),
  locationGroups: document.querySelector("#locationGroups"),
  resolveRequirements: document.querySelector("#resolveRequirements"),
  includeMiniBosses: document.querySelector("#includeMiniBosses"),
  summaryGrid: document.querySelector("#summaryGrid"),
  resultTitle: document.querySelector("#resultTitle"),
  resultMeta: document.querySelector("#resultMeta"),
  leafPanel: document.querySelector("#leafPanel"),
  tree: document.querySelector("#tree"),
  expandAllButton: document.querySelector("#expandAllButton"),
  collapseAllButton: document.querySelector("#collapseAllButton"),
};

let index;
let state;
let lastPlan;

init().catch((error) => {
  console.error(error);
  const isFileUrl = window.location.protocol === "file:";
  elements.statusStrip.textContent = isFileUrl
    ? "index.htmlを直接開いています"
    : "データ読込に失敗しました";
  elements.tree.replaceChildren(
    emptyState(
      isFileUrl
        ? "ブラウザの制限でローカルJSONを読めません。npm run serve を実行して http://localhost:5173/ を開いてください。"
        : `${error.message}。http://localhost:5173/ から開いているか確認してください。`,
    ),
  );
});

async function init() {
  const data = await loadData();
  index = buildIndexes(data);
  state = loadState(index);

  renderMonsterSelect(elements.targetSelect, elements.targetFilter.value, state.targetMonsterId);
  renderMonsterSelect(elements.ownedSelect, elements.ownedFilter.value, null);
  renderLocations();
  bindEvents();
  render();
}

async function loadData() {
  const entries = await Promise.all(
    Object.entries(DATA_FILES).map(([key, path]) => loadJson(key, path)),
  );
  return Object.fromEntries(entries);
}

async function loadJson(key, path) {
  const url = new URL(path, window.location.href);

  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${path} が HTTP ${response.status}`);
    return [key, await response.json()];
  } catch (error) {
    throw new Error(`${path} を読み込めません (${error.message})`);
  }
}

function bindEvents() {
  elements.targetFilter.addEventListener("input", () => {
    renderMonsterSelect(elements.targetSelect, elements.targetFilter.value, state.targetMonsterId);
  });

  elements.targetSelect.addEventListener("change", () => {
    state.targetMonsterId = Number(elements.targetSelect.value);
    saveState();
    render();
  });

  elements.ownedFilter.addEventListener("input", () => {
    renderMonsterSelect(elements.ownedSelect, elements.ownedFilter.value, null);
  });

  elements.addOwnedButton.addEventListener("click", () => {
    const id = Number(elements.ownedSelect.value);
    if (!id) return;
    state.ownedMonsterIds.add(id);
    elements.ownedFilter.value = "";
    renderMonsterSelect(elements.ownedSelect, "", null);
    saveState();
    render();
  });

  elements.clearOwnedButton.addEventListener("click", () => {
    state.ownedMonsterIds.clear();
    saveState();
    render();
  });

  elements.ownedChips.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-owned-id]");
    if (!button) return;
    state.ownedMonsterIds.delete(Number(button.dataset.ownedId));
    saveState();
    render();
  });

  elements.locationGroups.addEventListener("change", (event) => {
    const checkbox = event.target.closest("input[data-location-id]");
    if (!checkbox) return;
    const id = Number(checkbox.dataset.locationId);
    if (checkbox.checked) state.selectedLocationIds.add(id);
    else state.selectedLocationIds.delete(id);
    saveState();
    render();
  });

  elements.presetButtons.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-preset]");
    if (!button) return;
    state.selectedLocationIds = presetLocationIds(button.dataset.preset);
    saveState();
    renderLocations();
    render();
  });

  elements.resolveRequirements.addEventListener("change", () => {
    state.resolveRequirements = elements.resolveRequirements.checked;
    saveState();
    render();
  });

  elements.includeMiniBosses.addEventListener("change", () => {
    state.includeMiniBosses = elements.includeMiniBosses.checked;
    saveState();
    render();
  });

  elements.expandAllButton.addEventListener("click", () => {
    elements.tree.querySelectorAll("details").forEach((details) => {
      details.open = true;
    });
  });

  elements.collapseAllButton.addEventListener("click", () => {
    elements.tree.querySelectorAll("details").forEach((details) => {
      details.open = false;
    });
    const root = elements.tree.querySelector("details");
    if (root) root.open = true;
  });
}

function loadState(indexRef) {
  const saved = readSavedState();
  const defaultLocations = presetLocationIds("lower");
  const firstMonster = indexRef.concreteMonsters.find((monster) => monster.Name === "Angel Slime")
    ?? indexRef.concreteMonsters[0];

  return {
    targetMonsterId: Number(saved.targetMonsterId ?? firstMonster.MonsterId),
    selectedLocationIds: new Set(saved.selectedLocationIds ?? [...defaultLocations]),
    ownedMonsterIds: new Set(saved.ownedMonsterIds ?? []),
    includeMiniBosses: Boolean(saved.includeMiniBosses),
    resolveRequirements: saved.resolveRequirements !== false,
  };
}

function readSavedState() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
  } catch {
    return {};
  }
}

function saveState() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      targetMonsterId: state.targetMonsterId,
      selectedLocationIds: [...state.selectedLocationIds],
      ownedMonsterIds: [...state.ownedMonsterIds],
      includeMiniBosses: state.includeMiniBosses,
      resolveRequirements: state.resolveRequirements,
    }),
  );
}

function render() {
  elements.resolveRequirements.checked = state.resolveRequirements;
  elements.includeMiniBosses.checked = state.includeMiniBosses;
  elements.targetSelect.value = String(state.targetMonsterId);

  lastPlan = solvePlan(index, state.targetMonsterId, {
    selectedLocationIds: state.selectedLocationIds,
    ownedMonsterIds: state.ownedMonsterIds,
    includeMiniBosses: state.includeMiniBosses,
    resolveRequirements: state.resolveRequirements,
  });

  renderStatus();
  renderSummary(lastPlan);
  renderOwnedChips();
  renderLeafPanel(lastPlan.root);
  renderTree(lastPlan.root);
}

function renderStatus() {
  const target = index.monstersById.get(state.targetMonsterId);
  const selectedCount = state.selectedLocationIds.size;
  const scoutableCount = lastPlan.scoutableMonsterIds.size;
  elements.statusStrip.textContent = `${monsterLabel(target, index)} / エリア ${selectedCount} / スカウト候補 ${scoutableCount}`;
  elements.resultTitle.textContent = monsterLabel(target, index);
  elements.resultMeta.textContent = monsterSubLabel(target, index);
}

function renderSummary(plan) {
  const stats = plan.summary;
  const metrics = [
    ["配合回数", stats.syntheses],
    ["スカウト", stats.scouts],
    ["手持ち", stats.owned],
    ["未到達", stats.missing],
    ["葉", stats.leaves],
  ];

  elements.summaryGrid.replaceChildren(
    ...metrics.map(([label, value]) => {
      const node = div("metric");
      node.append(span("", label), strong("", String(value)));
      return node;
    }),
  );
}

function renderMonsterSelect(select, filterText, selectedId) {
  const filter = normalize(filterText);
  const matches = index.concreteMonsters.filter((monster) => {
    if (!filter) return true;
    return normalize(monsterSearchLabel(monster, index)).includes(filter);
  });
  const selectedMonster = selectedId ? index.monstersById.get(Number(selectedId)) : null;
  const options = [...matches];
  if (selectedMonster && !options.some((monster) => monster.MonsterId === selectedMonster.MonsterId)) {
    options.unshift(selectedMonster);
  }

  select.replaceChildren(
    ...options.map((monster) => {
      const option = document.createElement("option");
      option.value = String(monster.MonsterId);
      option.textContent = `${String(monster.Number).padStart(3, "0")} ${monsterSearchLabel(monster, index)}`;
      return option;
    }),
  );

  if (selectedId) select.value = String(selectedId);
}

function renderLocations() {
  const groups = groupLocations();
  elements.locationGroups.replaceChildren(
    ...groups.map((group) => {
      const wrapper = div("location-group");
      wrapper.append(h3("", group.label));

      for (const location of group.locations) {
        const label = document.createElement("label");
        label.className = "check-row";
        const input = document.createElement("input");
        input.type = "checkbox";
        input.dataset.locationId = String(location.LocationId);
        input.checked = state.selectedLocationIds.has(location.LocationId);
        const text = span("", locationLabel(location));
        label.append(input, text);
        wrapper.append(label);
      }

      return wrapper;
    }),
  );
}

function renderOwnedChips() {
  const chips = [...state.ownedMonsterIds]
    .map((id) => index.monstersById.get(id))
    .filter(Boolean)
    .sort((a, b) => a.Number - b.Number)
    .map((monster) => {
      const chip = div("chip");
      chip.append(span("", monsterLabel(monster, index)));
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.ownedId = String(monster.MonsterId);
      button.setAttribute("aria-label", `${monsterLabel(monster, index)}を削除`);
      button.textContent = "x";
      chip.append(button);
      return chip;
    });

  elements.ownedChips.replaceChildren(...chips);
}

function renderLeafPanel(root) {
  const leaves = collectLeaves(root);
  const grouped = groupLeaves(leaves);

  if (grouped.length === 0) {
    elements.leafPanel.replaceChildren(emptyState("葉がありません"));
    return;
  }

  const grid = div("leaf-grid");
  for (const item of grouped) {
    const leaf = div("leaf-item");
    leaf.append(span("", item.label));
    const badge = span("count-badge", item.count > 1 ? `x${item.count}` : acquisitionLabel(item.acquisition));
    leaf.append(badge);
    grid.append(leaf);
  }

  elements.leafPanel.replaceChildren(grid);
}

function renderTree(root) {
  elements.tree.replaceChildren(renderNode(root, true));
}

function renderNode(node, isRoot = false) {
  const details = document.createElement("details");
  details.className = "tree-node";
  details.open = isRoot || node.status !== "ready";

  const summary = document.createElement("summary");
  summary.className = `node-row ${node.status}`;
  summary.append(renderThumb(node), renderNodeText(node), renderPill(node));
  details.append(summary);

  if (node.children?.length) {
    const children = div("tree-children");
    for (const child of node.children) children.append(renderNode(child));
    details.append(children);
  }

  return details;
}

function renderThumb(node) {
  const wrapper = div("node-thumb");

  if (node.monster && isConcreteMonster(node.monster)) {
    const sprite = document.createElement("span");
    sprite.className = `dqm3 dqm3-${node.monster.Identifier}-thumb`;
    wrapper.append(sprite);
    return wrapper;
  }

  const symbol = div(`symbol-thumb ${familyClass(node)}`);
  symbol.textContent = node.type === "pair" ? "+" : "系";
  wrapper.append(symbol);
  return wrapper;
}

function renderNodeText(node) {
  const body = div("node-body");
  const title = div("node-title");
  const name = strong("", nodeTitle(node));
  title.append(name);

  const sub = nodeSubtitle(node);
  if (sub) title.append(span("", sub));

  body.append(title);

  const meta = nodeMeta(node);
  if (meta) body.append(div("node-meta", meta));

  const note = nodeNote(node);
  if (note) body.append(div("node-note", note));

  const alternatives = nodeAlternatives(node);
  if (alternatives) body.append(div("node-alt", alternatives));

  return body;
}

function renderPill(node) {
  return span(`node-pill ${node.status}`, acquisitionLabel(node.acquisition));
}

function nodeTitle(node) {
  if (node.type === "pair") return node.label;
  if (node.type === "requirement") return node.label;
  if (node.monster) return monsterLabel(node.monster, index);
  return "不明";
}

function nodeSubtitle(node) {
  if (!node.monster || !node.monster.JapaneseName || node.monster.JapaneseName === node.monster.Name) {
    return "";
  }
  return node.monster.Name;
}

function nodeMeta(node) {
  if (node.type === "pair") return "2体を配合して親枠を作成";
  if (node.monster) return monsterSubLabel(node.monster, index);
  return "";
}

function nodeNote(node) {
  if (node.type === "requirement" && node.directCandidateCount > 0) {
    const shown = (node.directCandidates ?? []).slice(0, 6);
    const labels = shown.map((candidate) => {
      const prefix = candidate.acquisition === "owned" ? "手持ち" : "スカウト";
      return `${candidate.label}(${prefix})`;
    });
    const remaining = node.directCandidateCount - shown.length;
    return `直接使える候補: ${labels.join("、")}${remaining > 0 ? `、他${remaining}件` : ""}`;
  }

  if (node.type === "requirement" && node.possibleCandidateCount > 0 && !node.children?.length) {
    const labels = (node.possibleCandidates ?? []).map((candidate) => candidate.label);
    const remaining = node.possibleCandidateCount - labels.length;
    return `候補: ${labels.join("、")}${remaining > 0 ? `、他${remaining}件` : ""}`;
  }

  if (node.acquisition === "scout") {
    const labels = (node.scoutLocations ?? [])
      .slice(0, 3)
      .map(locationDetailLabel);
    return labels.length ? labels.join(" / ") : "選択済みエリアでスカウト可能";
  }

  if (node.acquisition === "owned") return "手持ちから使用";
  if (node.reason) {
    const locations = (node.allLocations ?? []).slice(0, 3).map(locationDetailLabel);
    return locations.length ? `${node.reason} 候補: ${locations.join(" / ")}` : node.reason;
  }

  return "";
}

function nodeAlternatives(node) {
  if (!node.alternativeCount) return "";
  const labels = (node.alternatives ?? [])
    .slice(0, 4)
    .map((alt) => `${alt.label}(${alt.stats.syntheses}/${alt.stats.missing})`);
  return `他候補 ${node.alternativeCount}件${labels.length ? `: ${labels.join("、")}` : ""}`;
}

function acquisitionLabel(acquisition) {
  const labels = {
    owned: "手持ち",
    scout: "スカウト",
    synthesis: "配合",
    "four-body-synthesis": "4体配合",
    "synthesis-pair": "親作成",
    requirement: "条件",
    missing: "未到達",
    cycle: "回避",
  };
  return labels[acquisition] ?? "条件";
}

function familyClass(node) {
  const monster = node.monster ?? (node.requirementId ? index.monstersById.get(node.requirementId) : null);
  const family = monster ? index.familiesById.get(monster.FamilyId) : null;
  return family ? `family-${family.Identifier}` : "family-boss";
}

function collectLeaves(node, leaves = []) {
  if (!node.children?.length) {
    leaves.push(node);
    return leaves;
  }

  for (const child of node.children) collectLeaves(child, leaves);
  return leaves;
}

function groupLeaves(leaves) {
  const map = new Map();

  for (const leaf of leaves) {
    const key = `${leaf.acquisition}:${leaf.monsterId ?? leaf.label}`;
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
      continue;
    }

    map.set(key, {
      acquisition: leaf.acquisition,
      count: 1,
      label: leaf.monster ? monsterLabel(leaf.monster, index) : leaf.label,
      order: leaf.monster?.Number ?? 9999,
    });
  }

  return [...map.values()].sort((a, b) => {
    const statusOrder = statusRank(a.acquisition) - statusRank(b.acquisition);
    return statusOrder || a.order - b.order || a.label.localeCompare(b.label, "ja");
  });
}

function statusRank(acquisition) {
  if (acquisition === "missing" || acquisition === "cycle") return 0;
  if (acquisition === "scout") return 1;
  if (acquisition === "owned") return 2;
  return 3;
}

function groupLocations() {
  const buckets = [
    { key: "base", label: "人間界", locations: [] },
    { key: "lower", label: "初級", locations: [] },
    { key: "middle", label: "中級", locations: [] },
    { key: "upper", label: "上級", locations: [] },
    { key: "story", label: "その他", locations: [] },
  ];

  for (const location of [...index.locations].sort(compareLocations)) {
    if (isBaseLocation(location)) buckets[0].locations.push(location);
    else if (location.Identifier.includes("lower-echelon")) buckets[1].locations.push(location);
    else if (location.Identifier.includes("middle-echelon")) buckets[2].locations.push(location);
    else if (location.Identifier.includes("upper-echelon")) buckets[3].locations.push(location);
    else buckets[4].locations.push(location);
  }

  return buckets.filter((bucket) => bucket.locations.length);
}

function presetLocationIds(name) {
  if (!index && name !== "none") return new Set();
  const locations = index?.locations ?? [];

  if (name === "none") return new Set();
  if (name === "all") return new Set(locations.map((location) => location.LocationId));

  const ids = new Set();
  for (const location of locations) {
    if (isBaseLocation(location)) ids.add(location.LocationId);
    if (["lower", "middle", "upper"].includes(name) && location.Identifier.includes("lower-echelon")) {
      ids.add(location.LocationId);
    }
    if (["middle", "upper"].includes(name) && location.Identifier.includes("middle-echelon")) {
      ids.add(location.LocationId);
    }
    if (name === "upper" && location.Identifier.includes("upper-echelon")) {
      ids.add(location.LocationId);
    }
  }
  return ids;
}

function isBaseLocation(location) {
  return ["terrestria", "terrestria-forest", "the-watchtower"].includes(location.Identifier);
}

function compareLocations(a, b) {
  return locationLabel(a).localeCompare(locationLabel(b), "ja");
}

function normalize(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .trim();
}

function div(className = "", text = "") {
  const element = document.createElement("div");
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function span(className = "", text = "") {
  const element = document.createElement("span");
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function strong(className = "", text = "") {
  const element = document.createElement("strong");
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function h3(className = "", text = "") {
  const element = document.createElement("h3");
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function emptyState(text) {
  return div("empty-state", text);
}
