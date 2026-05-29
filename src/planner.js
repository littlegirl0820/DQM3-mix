const ANY_RANK_ID = 10;
const INF = 1_000_000;

export function buildIndexes(data) {
  const monstersById = new Map(data.monsters.map((monster) => [monster.MonsterId, monster]));
  const ranksById = new Map(data.ranks.map((rank) => [rank.RankId, rank]));
  const familiesById = new Map(data.families.map((family) => [family.FamilyId, family]));
  const locationsById = new Map(data.locations.map((location) => [location.LocationId, location]));
  const seasonsById = new Map(data.seasons.map((season) => [season.SeasonId, season]));
  const weatherById = new Map(data.weather.map((weather) => [weather.WeatherId, weather]));
  const recipesByResultId = groupBy(data.syntheses, "MonsterResultId");
  const monsterLocationsByMonsterId = groupBy(data.monsterLocations, "MonsterId");
  const concreteMonsters = data.monsters
    .filter(isConcreteMonster)
    .sort((a, b) => a.Number - b.Number);
  const requirements = data.monsters.filter((monster) => !isConcreteMonster(monster));
  const candidateIdsByRequirementId = new Map();

  for (const requirement of requirements) {
    candidateIdsByRequirementId.set(
      requirement.MonsterId,
      concreteMonsters
        .filter((monster) => {
          const familyMatches = monster.FamilyId === requirement.FamilyId;
          const rankMatches =
            requirement.RankId === ANY_RANK_ID || monster.RankId === requirement.RankId;
          return familyMatches && rankMatches;
        })
        .map((monster) => monster.MonsterId),
    );
  }

  return {
    ...data,
    monstersById,
    ranksById,
    familiesById,
    locationsById,
    seasonsById,
    weatherById,
    recipesByResultId,
    monsterLocationsByMonsterId,
    concreteMonsters,
    requirements,
    candidateIdsByRequirementId,
  };
}

export function solvePlan(index, targetMonsterId, options = {}) {
  const selectedLocationIds = new Set(Array.from(options.selectedLocationIds ?? [], Number));
  const ownedMonsterIds = new Set(Array.from(options.ownedMonsterIds ?? [], Number));
  const includeMiniBosses = Boolean(options.includeMiniBosses);
  const resolveRequirements = options.resolveRequirements !== false;
  const scoutableMonsterIds = getScoutableMonsterIds(index, selectedLocationIds, includeMiniBosses);
  const memo = new Map();

  const ctx = {
    index,
    selectedLocationIds,
    ownedMonsterIds,
    includeMiniBosses,
    resolveRequirements,
    scoutableMonsterIds,
    memo,
  };

  const root = solveMonster(ctx, Number(targetMonsterId), new Set(), 0);
  return {
    root,
    targetMonsterId: Number(targetMonsterId),
    scoutableMonsterIds,
    selectedLocationIds,
    ownedMonsterIds,
    summary: root.stats,
  };
}

export function getScoutableMonsterIds(index, selectedLocationIds, includeMiniBosses = false) {
  const selected = new Set([...selectedLocationIds].map(Number));
  const ids = new Set();

  for (const entry of index.monsterLocations) {
    if (!selected.has(entry.LocationId)) continue;
    if (entry.IsMiniBoss && !includeMiniBosses) continue;
    ids.add(entry.MonsterId);
  }

  return ids;
}

export function getMonsterLocationDetails(index, monsterId, selectedLocationIds = null) {
  const selected = selectedLocationIds ? new Set([...selectedLocationIds].map(Number)) : null;
  const entries = index.monsterLocationsByMonsterId.get(monsterId) ?? [];

  return entries
    .filter((entry) => !selected || selected.has(entry.LocationId))
    .map((entry) => ({
      ...entry,
      location: index.locationsById.get(entry.LocationId),
      season: index.seasonsById.get(entry.SeasonId),
      weather: index.weatherById.get(entry.WeatherId),
    }))
    .sort((a, b) => {
      const locationA = locationLabel(a.location);
      const locationB = locationLabel(b.location);
      return locationA.localeCompare(locationB, "ja");
    });
}

export function isConcreteMonster(monster) {
  return monster?.Number !== null && monster?.Number !== undefined;
}

export function monsterLabel(monster, index) {
  if (!monster) return "不明";
  if (!isConcreteMonster(monster)) return requirementLabel(monster, index);
  return monster.JapaneseName || monster.Name;
}

export function monsterSearchLabel(monster, index) {
  if (!monster) return "";
  const primary = monsterLabel(monster, index);
  if (!monster.JapaneseName || monster.JapaneseName === monster.Name) return primary;
  return `${primary} / ${monster.Name}`;
}

export function monsterSubLabel(monster, index) {
  if (!monster) return "";
  const rank = index.ranksById.get(monster.RankId)?.Name ?? "";
  const family = index.familiesById.get(monster.FamilyId);
  const familyName = family?.JapaneseName || family?.Name || "";
  const number = isConcreteMonster(monster) ? `No.${String(monster.Number).padStart(3, "0")}` : "条件";
  return [number, rank ? `${rank}ランク` : "", familyName ? `${familyName}系` : ""]
    .filter(Boolean)
    .join(" / ");
}

export function requirementLabel(monster, index) {
  const family = index.familiesById.get(monster.FamilyId);
  const rank = index.ranksById.get(monster.RankId);
  const familyName = family?.JapaneseName || family?.Name || "不明";
  const rankName = rank?.Name === "Any" ? "任意ランク" : `${rank?.Name ?? "?"}ランク`;
  return `${familyName}系 ${rankName}`;
}

export function locationLabel(location) {
  if (!location) return "不明エリア";
  return location.JapaneseName || location.Name;
}

export function locationDetailLabel(detail) {
  const location = locationLabel(detail.location);
  const season = detail.season?.JapaneseName || detail.season?.Name;
  const weather =
    detail.weather?.Identifier === "precipitation"
      ? "雨/悪天候"
      : detail.weather?.Name || "";
  const flags = [season, weather, detail.IsMiniBoss ? "大型/ボス" : ""].filter(Boolean);
  return flags.length ? `${location} (${flags.join(", ")})` : location;
}

function solveMonster(ctx, monsterId, stack, depth) {
  const monster = ctx.index.monstersById.get(monsterId);
  const key = `monster:${monsterId}`;

  if (!monster) return missingNode("unknown", monsterId, "データに存在しないモンスターです。");
  if (stack.has(key)) return cycleNode(monster, ctx.index);
  if (ctx.memo.has(key)) {
    const cached = ctx.memo.get(key);
    if ((cached.stats?.cycles ?? 0) === 0) return clonePlan(cached);
  }

  const nextStack = new Set(stack);
  nextStack.add(key);

  let result;
  if (!isConcreteMonster(monster)) {
    result = solveRequirement(ctx, monster, nextStack, depth);
  } else if (ctx.ownedMonsterIds.has(monsterId)) {
    result = baseNode(ctx, monster, "owned");
  } else if (ctx.scoutableMonsterIds.has(monsterId)) {
    result = baseNode(ctx, monster, "scout");
  } else {
    const recipes = ctx.index.recipesByResultId.get(monsterId) ?? [];
    const candidates = preferNonCyclePlans(
      recipes.map((recipe) => solveRecipe(ctx, monster, recipe, nextStack, depth + 1)),
    ).sort(comparePlans);

    if (candidates.length > 0) {
      const [best, ...rest] = candidates;
      result = {
        ...best,
        alternatives: rest.slice(0, 12).map(summarizeAlternative),
        alternativeCount: rest.length,
      };
    } else {
      result = missingMonsterNode(ctx, monster, "未選択エリアにいるか、配合データがありません。");
    }
  }

  if ((result.stats?.cycles ?? 0) === 0) {
    ctx.memo.set(key, clonePlan(result));
  }
  return result;
}

function solveRequirement(ctx, requirement, stack, depth) {
  const candidateIds = ctx.index.candidateIdsByRequirementId.get(requirement.MonsterId) ?? [];
  const directCandidateIds = candidateIds
    .filter((candidateId) => {
      return ctx.ownedMonsterIds.has(candidateId) || ctx.scoutableMonsterIds.has(candidateId);
    })
    .sort((a, b) => compareDirectCandidates(ctx, a, b));
  const directCandidates = directCandidateIds.map((candidateId) => summarizeDirectCandidate(ctx, candidateId));

  if (!ctx.resolveRequirements) {
    return {
      type: "requirement",
      requirementId: requirement.MonsterId,
      label: requirementLabel(requirement, ctx.index),
      status: "unresolved",
      acquisition: "requirement",
      directCandidates,
      directCandidateCount: directCandidates.length,
      children: [],
      stats: makeStats({ unresolved: 1, leaves: 1, nodes: 1 }),
    };
  }

  const rawCandidatePlans = (directCandidateIds.length > 0 ? directCandidateIds : candidateIds).map(
    (candidateId) => solveMonster(ctx, candidateId, stack, depth + 1),
  );
  const nonCycleCandidatePlans = rawCandidatePlans.filter((plan) => (plan.stats?.cycles ?? 0) === 0);
  const candidatePlans = nonCycleCandidatePlans.sort(comparePlans);

  if (rawCandidatePlans.length > 0 && candidatePlans.length === 0) {
    return {
      type: "requirement",
      requirementId: requirement.MonsterId,
      label: requirementLabel(requirement, ctx.index),
      status: "blocked",
      acquisition: "requirement",
      reason: "現在の進捗ではこの条件を満たす候補まで到達できません。",
      directCandidates,
      directCandidateCount: directCandidates.length,
      possibleCandidates: summarizeRequirementCandidates(ctx, candidateIds),
      possibleCandidateCount: candidateIds.length,
      children: [],
      stats: makeStats({ missing: 1, leaves: 1, nodes: 1 }),
    };
  }

  if (candidatePlans.length === 0) {
    return {
      type: "requirement",
      requirementId: requirement.MonsterId,
      label: requirementLabel(requirement, ctx.index),
      status: "blocked",
      acquisition: "requirement",
      reason: "この条件に合うモンスターがデータ内にありません。",
      directCandidates,
      directCandidateCount: directCandidates.length,
      possibleCandidates: summarizeRequirementCandidates(ctx, candidateIds),
      possibleCandidateCount: candidateIds.length,
      children: [],
      stats: makeStats({ missing: 1, leaves: 1, nodes: 1 }),
    };
  }

  const [best, ...rest] = candidatePlans;
  const stats = makeStats({
    ...best.stats,
    nodes: best.stats.nodes + 1,
    depth: best.stats.depth + 1,
  });

  return {
    type: "requirement",
    requirementId: requirement.MonsterId,
    label: requirementLabel(requirement, ctx.index),
    status: statusFromStats(stats),
    acquisition: "requirement",
    children: [best],
    selectedCandidateId: best.monsterId,
    directCandidates,
    directCandidateCount: directCandidates.length,
    alternatives: rest.slice(0, 10).map(summarizeAlternative),
    alternativeCount: rest.length,
    stats,
  };
}

function solveRecipe(ctx, monster, recipe, stack, depth) {
  const hasGrandparents = Boolean(
    recipe.MonsterGrandParent1AId ||
      recipe.MonsterGrandParent1BId ||
      recipe.MonsterGrandParent2AId ||
      recipe.MonsterGrandParent2BId,
  );

  if (hasGrandparents) {
    const pairA = solvePair(ctx, "親A", [
      recipe.MonsterGrandParent1AId,
      recipe.MonsterGrandParent1BId,
    ], stack, depth + 1);
    const pairB = solvePair(ctx, "親B", [
      recipe.MonsterGrandParent2AId,
      recipe.MonsterGrandParent2BId,
    ], stack, depth + 1);
    const stats = withExtraSynthesis(mergeStats([pairA.stats, pairB.stats]), 1);

    return {
      type: "monster",
      monsterId: monster.MonsterId,
      monster,
      status: statusFromStats(stats),
      acquisition: "four-body-synthesis",
      recipeId: recipe.MonsterSynthesisId,
      recipeKind: "4体配合",
      children: [pairA, pairB],
      stats: makeStats({ ...stats, nodes: stats.nodes + 1, depth: stats.depth + 1 }),
    };
  }

  const childIds = [recipe.MonsterParent1Id, recipe.MonsterParent2Id].filter(Boolean);
  const children = childIds.map((childId) => solveMonster(ctx, childId, stack, depth + 1));
  const stats = withExtraSynthesis(mergeStats(children.map((child) => child.stats)), 1);

  return {
    type: "monster",
    monsterId: monster.MonsterId,
    monster,
    status: statusFromStats(stats),
    acquisition: "synthesis",
    recipeId: recipe.MonsterSynthesisId,
    recipeKind: "配合",
    children,
    stats: makeStats({ ...stats, nodes: stats.nodes + 1, depth: stats.depth + 1 }),
  };
}

function solvePair(ctx, label, monsterIds, stack, depth) {
  const children = monsterIds.filter(Boolean).map((monsterId) => solveMonster(ctx, monsterId, stack, depth + 1));
  const stats = withExtraSynthesis(mergeStats(children.map((child) => child.stats)), 1);

  return {
    type: "pair",
    label,
    status: statusFromStats(stats),
    acquisition: "synthesis-pair",
    children,
    stats: makeStats({ ...stats, nodes: stats.nodes + 1, depth: stats.depth + 1 }),
  };
}

function baseNode(ctx, monster, acquisition) {
  const owned = acquisition === "owned";
  const scoutLocations = getMonsterLocationDetails(
    ctx.index,
    monster.MonsterId,
    ctx.selectedLocationIds,
  ).filter((entry) => ctx.includeMiniBosses || !entry.IsMiniBoss);

  return {
    type: "monster",
    monsterId: monster.MonsterId,
    monster,
    status: "ready",
    acquisition,
    children: [],
    scoutLocations,
    stats: makeStats({
      scouts: owned ? 0 : 1,
      owned: owned ? 1 : 0,
      leaves: 1,
      nodes: 1,
    }),
  };
}

function missingMonsterNode(ctx, monster, reason) {
  const allLocations = getMonsterLocationDetails(ctx.index, monster.MonsterId);
  return {
    type: "monster",
    monsterId: monster.MonsterId,
    monster,
    status: "blocked",
    acquisition: "missing",
    reason,
    children: [],
    allLocations,
    stats: makeStats({ missing: 1, leaves: 1, nodes: 1 }),
  };
}

function missingNode(type, id, reason) {
  return {
    type,
    monsterId: id,
    status: "blocked",
    acquisition: "missing",
    reason,
    children: [],
    stats: makeStats({ missing: 1, leaves: 1, nodes: 1 }),
  };
}

function cycleNode(monster, index) {
  return {
    type: "monster",
    monsterId: monster.MonsterId,
    monster,
    status: "blocked",
    acquisition: "cycle",
    reason: `${monsterLabel(monster, index)} は同じ条件に戻るため除外しました。`,
    children: [],
    stats: makeStats({ cycles: 1, missing: 1, leaves: 1, nodes: 1 }),
  };
}

function summarizeAlternative(plan) {
  return {
    monsterId: plan.monsterId,
    label: plan.monster ? plan.monster.JapaneseName || plan.monster.Name : plan.label,
    status: plan.status,
    acquisition: plan.acquisition,
    recipeKind: plan.recipeKind,
    stats: plan.stats,
  };
}

function summarizeDirectCandidate(ctx, candidateId) {
  const monster = ctx.index.monstersById.get(candidateId);
  const scoutLocations = getMonsterLocationDetails(
    ctx.index,
    candidateId,
    ctx.selectedLocationIds,
  ).filter((entry) => ctx.includeMiniBosses || !entry.IsMiniBoss);
  const acquisition = ctx.ownedMonsterIds.has(candidateId) ? "owned" : "scout";

  return {
    monsterId: candidateId,
    label: monsterLabel(monster, ctx.index),
    acquisition,
    scoutLocations: scoutLocations.slice(0, 3),
  };
}

function summarizeRequirementCandidates(ctx, candidateIds) {
  return candidateIds.slice(0, 8).map((candidateId) => {
    const monster = ctx.index.monstersById.get(candidateId);
    return {
      monsterId: candidateId,
      label: monsterLabel(monster, ctx.index),
    };
  });
}

function groupBy(items, key) {
  const map = new Map();
  for (const item of items) {
    const value = item[key];
    if (!map.has(value)) map.set(value, []);
    map.get(value).push(item);
  }
  return map;
}

function makeStats(overrides = {}) {
  return {
    cycles: 0,
    missing: 0,
    unresolved: 0,
    syntheses: 0,
    scouts: 0,
    owned: 0,
    leaves: 0,
    nodes: 0,
    depth: 0,
    ...overrides,
  };
}

function mergeStats(statsList) {
  const merged = makeStats();
  for (const stats of statsList) {
    merged.cycles += stats.cycles;
    merged.missing += stats.missing;
    merged.unresolved += stats.unresolved;
    merged.syntheses += stats.syntheses;
    merged.scouts += stats.scouts;
    merged.owned += stats.owned;
    merged.leaves += stats.leaves;
    merged.nodes += stats.nodes;
    merged.depth = Math.max(merged.depth, stats.depth);
  }
  return merged;
}

function withExtraSynthesis(stats, syntheses) {
  return makeStats({
    ...stats,
    syntheses: stats.syntheses + syntheses,
  });
}

function statusFromStats(stats) {
  if (stats.cycles > 0) return "blocked";
  if (stats.missing > 0) return "blocked";
  if (stats.unresolved > 0) return "unresolved";
  return "ready";
}

function comparePlans(a, b) {
  const aStats = a.stats ?? makeStats({ missing: INF });
  const bStats = b.stats ?? makeStats({ missing: INF });
  const fields = ["cycles", "missing", "unresolved", "syntheses", "scouts", "leaves", "depth", "nodes"];

  for (const field of fields) {
    const diff = (aStats[field] ?? 0) - (bStats[field] ?? 0);
    if (diff !== 0) return diff;
  }

  const aNumber = a.monster?.Number ?? INF;
  const bNumber = b.monster?.Number ?? INF;
  return aNumber - bNumber;
}

function preferNonCyclePlans(plans) {
  const nonCyclePlans = plans.filter((plan) => (plan.stats?.cycles ?? 0) === 0);
  return nonCyclePlans.length > 0 ? nonCyclePlans : plans;
}

function compareDirectCandidates(ctx, a, b) {
  const aOwned = ctx.ownedMonsterIds.has(a) ? 0 : 1;
  const bOwned = ctx.ownedMonsterIds.has(b) ? 0 : 1;
  if (aOwned !== bOwned) return aOwned - bOwned;

  const aMonster = ctx.index.monstersById.get(a);
  const bMonster = ctx.index.monstersById.get(b);
  return (aMonster?.Number ?? INF) - (bMonster?.Number ?? INF);
}

function clonePlan(plan) {
  return structuredClone(plan);
}
