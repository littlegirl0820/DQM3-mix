import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { buildIndexes, monsterLabel, solvePlan } from "../src/planner.js";

const load = (name) => JSON.parse(fs.readFileSync(`data/raw/${name}.json`, "utf8"));

const index = buildIndexes({
  monsters: load("Monster"),
  syntheses: load("MonsterSynthesis"),
  monsterLocations: load("MonsterLocation"),
  locations: load("Location"),
  ranks: load("Rank"),
  families: load("Family"),
  seasons: load("Season"),
  weather: load("Weather"),
});

test("builds indexes for concrete monsters and recipes", () => {
  assert.equal(index.concreteMonsters.length, 526);
  assert.ok(index.recipesByResultId.size > 400);
  assert.ok(index.locationsById.size > 30);
});

test("stops at scoutable monsters", () => {
  const slime = index.concreteMonsters.find((monster) => monster.Name === "Slime");
  const terrestria = index.locations.find((location) => location.Identifier === "terrestria");

  const plan = solvePlan(index, slime.MonsterId, {
    selectedLocationIds: new Set([terrestria.LocationId]),
  });

  assert.equal(plan.root.status, "ready");
  assert.equal(plan.summary.syntheses, 0);
  assert.equal(plan.summary.scouts, 1);
});

test("finds a route from early scoutable monsters", () => {
  const angelSlime = index.concreteMonsters.find((monster) => monster.JapaneseName === "エンゼルスライム");
  const selectedLocationIds = index.locations
    .filter((location) => {
      return (
        ["terrestria", "terrestria-forest", "the-watchtower"].includes(location.Identifier) ||
        location.Identifier.includes("lower-echelon")
      );
    })
    .map((location) => location.LocationId);

  const plan = solvePlan(index, angelSlime.MonsterId, {
    selectedLocationIds,
  });

  assert.equal(monsterLabel(angelSlime, index), "エンゼルスライム");
  assert.equal(plan.root.status, "ready");
  assert.ok(plan.summary.syntheses > 0);
  assert.equal(plan.summary.missing, 0);
});

test("reports blockers when no progress is selected", () => {
  const angelSlime = index.concreteMonsters.find((monster) => monster.JapaneseName === "エンゼルスライム");

  const plan = solvePlan(index, angelSlime.MonsterId, {
    selectedLocationIds: [],
  });

  assert.equal(plan.root.status, "blocked");
  assert.ok(plan.summary.missing > 0);
});

test("does not stop plans because of an exploration depth setting", () => {
  const zoma = index.concreteMonsters.find((monster) => monster.JapaneseName === "ゾーマ");
  const selectedLocationIds = index.locations.map((location) => location.LocationId);

  const plan = solvePlan(index, zoma.MonsterId, {
    selectedLocationIds,
    includeMiniBosses: true,
  });

  assert.notEqual(plan.root.reason, "探索上限に達しました。");
});

test("uses scoutable monsters directly for family rank requirements", () => {
  const slimeFamilyG = index.monsters.find((monster) => monster.Name === "Slime Family (G)");
  const selectedLocationIds = index.locations
    .filter((location) => {
      return (
        ["terrestria", "terrestria-forest", "the-watchtower"].includes(location.Identifier) ||
        location.Identifier.includes("lower-echelon")
      );
    })
    .map((location) => location.LocationId);

  const plan = solvePlan(index, slimeFamilyG.MonsterId, {
    selectedLocationIds,
  });

  assert.equal(plan.root.status, "ready");
  assert.ok(plan.root.directCandidateCount >= 6);
  assert.equal(plan.root.children[0].acquisition, "scout");
  assert.equal(monsterLabel(plan.root.children[0].monster, index), "スライム");
});

test("prefers non-cyclic candidates for family rank requirements", () => {
  const materialFamilyB = index.monsters.find((monster) => monster.Name === "Material Family (B)");
  const selectedLocationIds = index.locations.map((location) => location.LocationId);

  const plan = solvePlan(index, materialFamilyB.MonsterId, {
    selectedLocationIds,
    includeMiniBosses: true,
  });

  assert.equal(plan.root.status, "ready");
  assert.equal(plan.root.stats.cycles, 0);
  assert.equal(plan.root.children[0].acquisition, "scout");
  assert.equal(monsterLabel(plan.root.children[0].monster, index), "ジェリーマン");
});

test("does not render cyclic fallback routes for unreachable requirements", () => {
  const materialFamilyB = index.monsters.find((monster) => monster.Name === "Material Family (B)");

  const plan = solvePlan(index, materialFamilyB.MonsterId, {
    selectedLocationIds: [],
  });

  assert.equal(plan.root.status, "blocked");
  assert.equal(plan.root.stats.cycles, 0);
  assert.equal(hasCycleNode(plan.root), false);
});

test("does not reuse cyclic intermediate results for True Dragonlord lower route", () => {
  const trueDragonlord = index.concreteMonsters.find((monster) => monster.JapaneseName === "竜王");
  const selectedLocationIds = index.locations
    .filter((location) => {
      return (
        ["terrestria", "terrestria-forest", "the-watchtower"].includes(location.Identifier) ||
        location.Identifier.includes("lower-echelon")
      );
    })
    .map((location) => location.LocationId);

  const plan = solvePlan(index, trueDragonlord.MonsterId, {
    selectedLocationIds,
  });

  assert.equal(plan.root.status, "ready");
  assert.equal(plan.root.stats.cycles, 0);
  assert.equal(plan.root.stats.missing, 0);
});

function hasCycleNode(node) {
  if (node.acquisition === "cycle") return true;
  return (node.children ?? []).some((child) => hasCycleNode(child));
}
