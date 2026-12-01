(() => {
  "use strict";

  const SIZE = 96;
  const TILE_W = 36;
  const TILE_H = 20;
  const BLOCK_H = 8;
  const SAVE_KEY = "vallee-sauvage-save-v1";
  const SLOT_TYPES = ["dirt", "stone", "wood", "leaves", "torch", "flower"];
  const ITEMS = {
    dirt: { label: "Terre", glyph: "🟫", color: "#846044" },
    stone: { label: "Pierre", glyph: "🪨", color: "#88908b" },
    wood: { label: "Bois", glyph: "🪵", color: "#9b7047" },
    leaves: { label: "Feuilles", glyph: "🌿", color: "#659a50" },
    torch: { label: "Torche", glyph: "🔥", color: "#daa15c" },
    flower: { label: "Fleur", glyph: "🌼", color: "#c5a85c" },
    apple: { label: "Pomme", glyph: "🍎", color: "#cb6656" },
    pickaxe: { label: "Pioche", glyph: "⛏️", color: "#a9b5b0" }
  };
  const MOB_TYPES = {
    sheep: { label: "Mouton", glyph: "🐑", peaceful: true },
    rabbit: { label: "Lapin", glyph: "🐇", peaceful: true },
    fox: { label: "Renard", glyph: "🦊", peaceful: true },
    zombie: { label: "Ombre", glyph: "🧟", peaceful: false }
  };

  const canvas = document.querySelector("#world");
  const ctx = canvas.getContext("2d");
  const mini = document.querySelector("#minimap");
  const miniCtx = mini.getContext("2d");
  const wrap = document.querySelector("#canvas-wrap");
  const ui = {
    seed: document.querySelector("#seed-label"),
    position: document.querySelector("#position-label"),
    health: document.querySelector("#health-value"),
    healthMeter: document.querySelector("#health-meter"),
    energy: document.querySelector("#energy-value"),
    energyMeter: document.querySelector("#energy-meter"),
    inventory: document.querySelector("#inventory-list"),
    inventoryCount: document.querySelector("#inventory-count"),
    hotbar: document.querySelector("#hotbar"),
    biome: document.querySelector("#biome-label"),
    biomeIcon: document.querySelector("#biome-icon"),
    time: document.querySelector("#time-label"),
    mobs: document.querySelector("#mob-list"),
    mobCount: document.querySelector("#mob-count"),
    exploreProgress: document.querySelector("#explore-progress"),
    exploreMeter: document.querySelector("#explore-meter"),
    placedProgress: document.querySelector("#placed-progress"),
    placedMeter: document.querySelector("#placed-meter"),
    quest: document.querySelector("#quest-label"),
    prompt: document.querySelector("#interaction-prompt"),
    message: document.querySelector("#center-message"),
    paused: document.querySelector("#paused-overlay"),
    toast: document.querySelector("#toast"),
    backdrop: document.querySelector("#modal-backdrop"),
    modalTitle: document.querySelector("#modal-title"),
    modalEyebrow: document.querySelector("#modal-eyebrow"),
    modalContent: document.querySelector("#modal-content")
  };

  let seed = randomSeed();
  let random = seededRandom(seed);
  let world = [];
  let player = { x: 48, y: 48, health: 100, energy: 100, facing: 1 };
  let inventory = { dirt: 10, stone: 5, wood: 6, leaves: 0, torch: 3, flower: 0, apple: 3, pickaxe: 0 };
  let mobs = [];
  let selectedSlot = 0;
  let started = false;
  let paused = false;
  let soundOn = false;
  let placedCount = 0;
  let dayMinutes = 8 * 60;
  let explored = new Set();
  let lastFrame = 0;
  let lastUiUpdate = 0;
  let lastAutoSave = 0;
  let toastTimer = 0;
  let audioContext;
  let minimapBase;
  const keys = new Set();
  let pointer = { x: -1, y: -1 };

  function randomSeed() {
    return Math.floor(Math.random() * 2_000_000_000) + 1;
  }

  function seededRandom(initial) {
    let value = initial >>> 0;
    return () => {
      value += 0x6d2b79f5;
      let n = value;
      n = Math.imul(n ^ (n >>> 15), n | 1);
      n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
      return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash(x, y, salt = 0) {
    let n = Math.imul(x ^ (seed + salt), 0x45d9f3b);
    n = Math.imul(n ^ y, 0x45d9f3b);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967295;
  }

  function smoothNoise(x, y, scale, salt) {
    const gx = x / scale;
    const gy = y / scale;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const fx = gx - ix;
    const fy = gy - iy;
    const easeX = fx * fx * (3 - 2 * fx);
    const easeY = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy, salt);
    const b = hash(ix + 1, iy, salt);
    const c = hash(ix, iy + 1, salt);
    const d = hash(ix + 1, iy + 1, salt);
    const top = a + (b - a) * easeX;
    const bottom = c + (d - c) * easeX;
    return top + (bottom - top) * easeY;
  }

  function terrainAt(x, y) {
    const broad = smoothNoise(x, y, 19, 17);
    const detail = smoothNoise(x, y, 7, 31);
    const ridge = Math.abs(smoothNoise(x, y, 13, 61) - 0.5) * 2;
    const height = Math.max(0, Math.min(5, Math.floor(broad * 4 + detail * 1.5 + ridge * 0.55 - 1)));
    const biomeNoise = smoothNoise(x, y, 31, 123);
    let biome = "meadow";
    if (biomeNoise > 0.69 && (x + y) % 4 !== 0) biome = "forest";
    else if (biomeNoise < 0.16 && x > 47) biome = "snow";
    else if (y < 13 && x > 54) biome = "desert";
    const channel = Math.abs(y - (42 + Math.sin(x / 8) * 9 + Math.cos(x / 15) * 4));
    const isWater = (height < 1 && channel > 3) || (channel < 1.5 && x > 4 && x < 91);
    const surface = isWater ? "water" :
      biome === "snow" ? "snow" : biome === "desert" ? "sand" :
        biome === "forest" ? "forest" : height > 3 ? "rock" : "grass";
    return { height, biome, surface };
  }

  function generateWorld() {
    random = seededRandom(seed);
    world = new Array(SIZE * SIZE);
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const terrain = terrainAt(x, y);
        const layers = terrain.surface === "water"
          ? [{ type: "sand" }, { type: "water" }]
          : [{ type: "stone" }, { type: terrain.surface === "grass" || terrain.surface === "forest" ? "dirt" : terrain.surface }, { type: terrain.surface }];
        const treeChance = terrain.biome === "forest" ? 0.16 : terrain.biome === "meadow" ? 0.025 : 0;
        const featureRoll = random();
        let feature = null;
        if (terrain.surface !== "water" && terrain.surface !== "rock") {
          if (featureRoll < treeChance && !(Math.abs(x - 48) < 4 && Math.abs(y - 48) < 4)) {
            feature = { type: "tree", health: 3 };
          } else if (featureRoll < treeChance + 0.045) {
            feature = { type: random() > 0.6 ? "flower" : "rock" };
          }
        }
        world[y * SIZE + x] = {
          ...terrain,
          layers,
          feature,
          baseLayerCount: layers.length,
          baseFeature: feature ? { ...feature } : null,
          placed: false
        };
      }
    }
    mobs = [];
    const spawns = [
      ["sheep", 13], ["rabbit", 12], ["fox", 5], ["zombie", 4]
    ];
    for (const [type, count] of spawns) {
      for (let i = 0; i < count; i += 1) {
        let x = 0;
        let y = 0;
        for (let attempt = 0; attempt < 120; attempt += 1) {
          x = 5 + Math.floor(random() * (SIZE - 10));
          y = 5 + Math.floor(random() * (SIZE - 10));
          const tile = getTile(x, y);
          if (tile && tile.surface !== "water" && !tile.feature && Math.abs(x - 48) + Math.abs(y - 48) > 8) break;
        }
        mobs.push({ id: `${type}-${i}`, type, x, y, targetX: x, targetY: y, cooldown: random() * 3, hp: 2 });
      }
    }
    drawMinimapBase();
    explored = new Set();
    document.querySelector("#seed-label").textContent = `Graine ${seed} · Vallée 96 × 96`;
  }

  function getTile(x, y) {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return null;
    return world[y * SIZE + x];
  }

  function topType(tile) {
    return tile?.layers[tile.layers.length - 1]?.type || tile?.surface || "grass";
  }

  function topLevel(tile) {
    return (tile?.height || 0) * 0.55 + (tile?.layers.length || 0) * 0.23;
  }

  function resizeCanvas() {
    const rect = wrap.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(rect.width * ratio));
    canvas.height = Math.max(1, Math.floor(rect.height * ratio));
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    render();
  }

  function project(x, y, z, width, height) {
    const px = width / 2 + (x - player.x - (y - player.y)) * TILE_W / 2;
    const py = height * 0.51 + (x - player.x + y - player.y) * TILE_H / 2 - z * BLOCK_H;
    return [px, py];
  }

  function polygon(points, color, stroke = null) {
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i][0], points[i][1]);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
  }

  function groundColor(type, x, y) {
    const variation = hash(x, y, 511) * 13 - 6;
    const colors = {
      grass: ["#6eab5d", "#73ae60", "#68a855"],
      forest: ["#508b4d", "#5a9653", "#4d8748"],
      dirt: ["#98734e", "#8d6948", "#a17b51"],
      stone: ["#858e85", "#78847e", "#91988e"],
      rock: ["#777f76", "#6e7770", "#858c81"],
      sand: ["#d0bc83", "#c5b277", "#d7c58d"],
      snow: ["#d4dfd4", "#c8d7ce", "#e0e7dc"],
      water: ["#579fa1", "#519697", "#63a9a7"],
      wood: ["#987047", "#8a613c", "#a47d4f"],
      leaves: ["#50864b", "#5b9353", "#477c43"],
      torch: ["#c18a48", "#aa7640", "#d09b53"],
      flower: ["#75a95d", "#6ea456", "#7bb163"]
    };
    const selected = colors[type] || colors.grass;
    const index = Math.floor((variation + 6) / 5);
    return selected[Math.min(selected.length - 1, index)];
  }

  function drawTile(x, y, tile, width, height) {
    const [sx, sy] = project(x, y, topLevel(tile), width, height);
    const hw = TILE_W / 2;
    const hh = TILE_H / 2;
    const top = [[sx, sy - hh], [sx + hw, sy], [sx, sy + hh], [sx - hw, sy]];
    const type = topType(tile);
    const depth = Math.min(5, tile.layers.length) * BLOCK_H + tile.height * 2.4;
    const sides = type === "water" ? 4 : depth;
    polygon([[sx - hw, sy], [sx, sy + hh], [sx, sy + hh + sides], [sx - hw, sy + sides]], type === "water" ? "#438487" : groundColor(type, x, y));
    polygon([[sx + hw, sy], [sx, sy + hh], [sx, sy + hh + sides], [sx + hw, sy + sides]], type === "water" ? "#38777b" : groundColor(type, x + 1, y + 3));
    polygon(top, groundColor(type, x, y), type === "water" ? "#9de0ce55" : "#263d2740");
    if (type === "water") {
      const ripple = hash(x, y, 77);
      if (ripple > 0.8) {
        ctx.strokeStyle = "#dbfff059";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sx - 5, sy - 1);
        ctx.lineTo(sx + 4, sy + 1);
        ctx.stroke();
      }
    }
    if (tile.feature) drawFeature(tile.feature, sx, sy - hh, x, y);
    if (tile.placed) {
      drawPlacedBlock(topType(tile), sx, sy - hh, x, y);
    }
  }

  function drawFeature(feature, sx, sy, x, y) {
    if (feature.type === "tree") {
      ctx.fillStyle = "#765238";
      ctx.fillRect(sx - 3, sy - 24, 6, 25);
      polygon([[sx, sy - 49], [sx + 17, sy - 34], [sx + 11, sy - 23], [sx - 13, sy - 23], [sx - 18, sy - 35]], "#396e42");
      polygon([[sx, sy - 61], [sx + 13, sy - 48], [sx + 11, sy - 37], [sx - 12, sy - 37], [sx - 14, sy - 49]], "#4d8750");
      polygon([[sx, sy - 70], [sx + 8, sy - 57], [sx - 8, sy - 57]], "#629b58");
      ctx.fillStyle = "#83b369";
      ctx.fillRect(sx - 8, sy - 46, 4, 3);
      ctx.fillRect(sx + 5, sy - 57, 4, 3);
    } else if (feature.type === "flower") {
      ctx.strokeStyle = "#477a40";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx, sy - 9);
      ctx.stroke();
      ctx.fillStyle = hash(x, y, 3) > 0.5 ? "#f5d875" : "#e4dbe3";
      ctx.beginPath();
      ctx.arc(sx, sy - 10, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (feature.type === "rock") {
      polygon([[sx - 7, sy], [sx - 5, sy - 8], [sx + 2, sy - 11], [sx + 8, sy - 5], [sx + 6, sy]], "#89918b");
      polygon([[sx - 4, sy - 7], [sx + 2, sy - 10], [sx + 1, sy - 4]], "#b3b8a9");
    }
  }

  function drawPlacedBlock(type, sx, sy, x, y) {
    const hw = TILE_W / 3;
    const hh = TILE_H / 3;
    const h = BLOCK_H * 1.2;
    const top = [[sx, sy - hh], [sx + hw, sy], [sx, sy + hh], [sx - hw, sy]];
    polygon([[sx - hw, sy], [sx, sy + hh], [sx, sy + hh + h], [sx - hw, sy + h]], groundColor(type, x, y));
    polygon([[sx + hw, sy], [sx, sy + hh], [sx, sy + hh + h], [sx + hw, sy + h]], groundColor(type, x + 5, y + 2));
    polygon(top, groundColor(type, x + 2, y + 2), "#ffffff30");
    if (type === "torch") {
      ctx.fillStyle = "#714a2d";
      ctx.fillRect(sx - 1, sy - 12, 3, 10);
      ctx.fillStyle = "#ffda79";
      ctx.beginPath();
      ctx.arc(sx, sy - 14, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ff9348";
      ctx.beginPath();
      ctx.arc(sx, sy - 15, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawMob(mob, width, height) {
    const tile = getTile(Math.round(mob.x), Math.round(mob.y));
    const [sx, sy] = project(mob.x, mob.y, topLevel(tile) + 0.12, width, height);
    ctx.fillStyle = "#26322655";
    ctx.beginPath();
    ctx.ellipse(sx, sy + 2, 9, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = "19px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(MOB_TYPES[mob.type].glyph, sx, sy);
  }

  function drawPlayer(width, height) {
    const tile = getTile(Math.round(player.x), Math.round(player.y));
    const [sx, sy] = project(player.x, player.y, topLevel(tile) + 0.12, width, height);
    ctx.fillStyle = "#26322670";
    ctx.beginPath();
    ctx.ellipse(sx, sy + 1, 9, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    polygon([[sx - 5, sy - 16], [sx, sy - 19], [sx + 6, sy - 16], [sx + 5, sy - 7], [sx, sy - 3], [sx - 5, sy - 7]], "#53785a");
    ctx.fillStyle = "#e7c495";
    ctx.beginPath();
    ctx.arc(sx, sy - 22, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#5b4636";
    ctx.fillRect(sx - 4, sy - 26, 8, 3);
    ctx.fillStyle = "#f4ead7";
    ctx.beginPath();
    ctx.arc(sx + player.facing * 2, sy - 22, 1, 0, Math.PI * 2);
    ctx.fill();
  }

  function nightFactor() {
    const hour = dayMinutes / 60;
    if (hour < 5 || hour > 20) return 0.54;
    if (hour < 7) return 0.54 + (7 - hour) * 0.18;
    if (hour > 18) return 0.54 + (hour - 18) * 0.18;
    return 0;
  }

  function render() {
    if (!world.length) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.width / ratio;
    const height = canvas.height / ratio;
    if (!width || !height) return;
    ctx.clearRect(0, 0, width, height);
    const hour = dayMinutes / 60;
    const night = nightFactor();
    const sky = hour > 18 || hour < 6 ? "#546a74" : "#8fc6bd";
    const meadow = ctx.createLinearGradient(0, 0, 0, height);
    meadow.addColorStop(0, sky);
    meadow.addColorStop(1, "#a9c98e");
    ctx.fillStyle = meadow;
    ctx.fillRect(0, 0, width, height);
    const range = Math.ceil((width / TILE_W + height / TILE_H) * 0.75) + 3;
    const minX = Math.max(0, Math.floor(player.x - range));
    const maxX = Math.min(SIZE - 1, Math.ceil(player.x + range));
    const minY = Math.max(0, Math.floor(player.y - range));
    const maxY = Math.min(SIZE - 1, Math.ceil(player.y + range));
    const tiles = [];
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const [sx, sy] = project(x, y, topLevel(getTile(x, y)), width, height);
        if (sx < -TILE_W || sx > width + TILE_W || sy < -85 || sy > height + 40) continue;
        tiles.push({ x, y, tile: getTile(x, y), order: x + y });
      }
    }
    tiles.sort((a, b) => a.order - b.order || a.x - b.x);
    for (const item of tiles) drawTile(item.x, item.y, item.tile, width, height);
    const actors = mobs.map(mob => ({ kind: "mob", item: mob, order: mob.x + mob.y }))
      .concat([{ kind: "player", item: player, order: player.x + player.y }])
      .sort((a, b) => a.order - b.order);
    for (const actor of actors) {
      if (actor.kind === "player") drawPlayer(width, height);
      else drawMob(actor.item, width, height);
    }
    if (night > 0) {
      ctx.fillStyle = `rgba(18, 30, 48, ${night * 0.47})`;
      ctx.fillRect(0, 0, width, height);
      for (const mob of mobs) {
        if (mob.type !== "zombie") continue;
        const [sx, sy] = project(mob.x, mob.y, topLevel(getTile(Math.round(mob.x), Math.round(mob.y))) + 0.12, width, height);
        const light = ctx.createRadialGradient(sx, sy - 9, 1, sx, sy - 9, 48);
        light.addColorStop(0, "rgba(224, 120, 83, .23)");
        light.addColorStop(1, "rgba(224, 120, 83, 0)");
        ctx.fillStyle = light;
        ctx.fillRect(sx - 48, sy - 57, 96, 96);
      }
    }
    drawHover(width, height);
    drawMinimap();
  }

  function drawHover(width, height) {
    if (pointer.x < 0 || !started) return;
    const tile = pickTile(pointer.x, pointer.y, width, height);
    if (!tile) return;
    const target = getTile(tile.x, tile.y);
    if (!target) return;
    const [sx, sy] = project(tile.x, tile.y, topLevel(target), width, height);
    const hw = TILE_W / 2;
    const hh = TILE_H / 2;
    polygon([[sx, sy - hh], [sx + hw, sy], [sx, sy + hh], [sx - hw, sy]], "#ffffff17", "#eff8dcaa");
  }

  function drawMinimap() {
    const w = mini.width;
    const h = mini.height;
    const scale = w / SIZE;
    if (minimapBase) miniCtx.drawImage(minimapBase, 0, 0, w, h);
    else miniCtx.clearRect(0, 0, w, h);
    miniCtx.fillStyle = "#f2dc85";
    miniCtx.beginPath();
    miniCtx.arc(player.x * scale, player.y * scale, 2.8, 0, Math.PI * 2);
    miniCtx.fill();
    miniCtx.strokeStyle = "#fff6bf";
    miniCtx.lineWidth = 1;
    miniCtx.beginPath();
    miniCtx.arc(player.x * scale, player.y * scale, 5, 0, Math.PI * 2);
    miniCtx.stroke();
  }

  function drawMinimapBase() {
    minimapBase = document.createElement("canvas");
    minimapBase.width = mini.width;
    minimapBase.height = mini.height;
    const baseCtx = minimapBase.getContext("2d");
    const scale = mini.width / SIZE;
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const tile = getTile(x, y);
        const colors = { water: "#579c9b", grass: "#76aa5d", forest: "#467b47", snow: "#cbd8cf", sand: "#ceb87b", rock: "#777f76" };
        baseCtx.fillStyle = colors[tile.surface] || "#76aa5d";
        baseCtx.fillRect(x * scale, y * scale, Math.ceil(scale), Math.ceil(scale));
      }
    }
  }

  function pickTile(screenX, screenY, width, height) {
    const dx = (screenX - width / 2) / (TILE_W / 2);
    const dy = (screenY - height * 0.51) / (TILE_H / 2);
    const approximateX = player.x + (dx + dy) / 2;
    const approximateY = player.y + (dy - dx) / 2;
    let best = null;
    let bestScore = Infinity;
    for (let y = Math.floor(approximateY) - 3; y <= Math.floor(approximateY) + 3; y += 1) {
      for (let x = Math.floor(approximateX) - 3; x <= Math.floor(approximateX) + 3; x += 1) {
        const tile = getTile(x, y);
        if (!tile) continue;
        const [sx, sy] = project(x, y, topLevel(tile), width, height);
        const distance = Math.abs(screenX - sx) / (TILE_W / 2) + Math.abs(screenY - sy) / (TILE_H / 2);
        if (distance < bestScore && distance <= 1.4) {
          best = { x, y };
          bestScore = distance;
        }
      }
    }
    return best;
  }

  function accessibleTile(x, y, range = 4) {
    if (!getTile(x, y)) return false;
    const distance = Math.abs(x - player.x) + Math.abs(y - player.y);
    if (distance > range) {
      showToast("C'est un peu loin… approche-toi.");
      return false;
    }
    return true;
  }

  function mineAt(x, y) {
    if (!started || paused || !accessibleTile(x, y)) return;
    const tile = getTile(x, y);
    if (tile.feature?.type === "tree") {
      tile.feature.health -= inventory.pickaxe ? 2 : 1;
      player.energy = Math.max(0, player.energy - 3);
      if (tile.feature.health <= 0) {
        tile.feature = null;
        inventory.wood += 3;
        inventory.leaves += 2;
        showToast("Arbre récolté : +3 bois, +2 feuilles");
      } else {
        showToast(`Tu récoltes le bois… (${tile.feature.health} coups restants)`);
      }
      sound("wood");
      updateUi();
      return;
    }
    if (tile.feature?.type === "flower") {
      tile.feature = null;
      inventory.flower += 1;
      showToast("Une jolie fleur rejoint ton sac.");
      sound("collect");
      updateUi();
      return;
    }
    if (tile.feature?.type === "rock") {
      tile.feature = null;
      inventory.stone += 1;
      showToast("Pierre récoltée : +1");
      sound("collect");
      updateUi();
      return;
    }
    if (topType(tile) === "water") {
      showToast("L'eau ne se mine pas. Trouve un autre endroit !");
      return;
    }
    if (tile.layers.length <= 1) {
      showToast("Il y a encore de la roche en dessous.");
      return;
    }
    const removed = tile.layers.pop();
    if (removed.type === "stone" || removed.type === "rock") inventory.stone += inventory.pickaxe ? 2 : 1;
    else if (removed.type === "wood") inventory.wood += 1;
    else if (removed.type === "leaves") inventory.leaves += 1;
    else inventory.dirt += 1;
    player.energy = Math.max(0, player.energy - 2);
    showToast(`+1 ${ITEMS[removed.type]?.label || "terre"}`);
    sound("mine");
    updateUi();
  }

  function placeAt(x, y) {
    if (!started || paused || !accessibleTile(x, y, 3)) return;
    const tile = getTile(x, y);
    const block = SLOT_TYPES[selectedSlot];
    if (tile.feature?.type === "tree") {
      showToast("Il faut d'abord dégager cet emplacement.");
      return;
    }
    if (tile.surface === "water") {
      showToast("Tu ne peux pas construire sur l'eau.");
      return;
    }
    if (Math.abs(x - player.x) + Math.abs(y - player.y) < 1.15) {
      showToast("Laisse un peu de place autour de toi.");
      return;
    }
    if (inventory[block] < 1) {
      showToast(`Tu n'as plus de ${ITEMS[block].label.toLowerCase()}. Récolte-en d'abord.`);
      return;
    }
    tile.layers.push({ type: block });
    tile.placed = true;
    inventory[block] -= 1;
    placedCount += 1;
    player.energy = Math.max(0, player.energy - 1);
    showToast(`${ITEMS[block].label} posé avec soin.`);
    sound("place");
    updateUi();
  }

  function movePlayer(dx, dy) {
    if (!started || paused) return;
    const nx = Math.max(1, Math.min(SIZE - 2, player.x + dx));
    const ny = Math.max(1, Math.min(SIZE - 2, player.y + dy));
    const tile = getTile(Math.round(nx), Math.round(ny));
    if (!tile || tile.surface === "water" || (tile.feature?.type === "tree" && tile.feature.health > 0)) return;
    player.x = nx;
    player.y = ny;
    if (dx) player.facing = Math.sign(dx);
    for (let y = Math.round(ny) - 3; y <= Math.round(ny) + 3; y += 1) {
      for (let x = Math.round(nx) - 3; x <= Math.round(nx) + 3; x += 1) {
        explored.add(`${x},${y}`);
      }
    }
  }

  function interact() {
    if (!started || paused) return;
    const nearby = mobs
      .filter(mob => MOB_TYPES[mob.type].peaceful && Math.abs(mob.x - player.x) + Math.abs(mob.y - player.y) < 3)
      .sort((a, b) => Math.abs(a.x - player.x) + Math.abs(a.y - player.y) - Math.abs(b.x - player.x) - Math.abs(b.y - player.y))[0];
    if (!nearby) {
      showToast("Aucun animal à proximité. Explore les alentours !");
      return;
    }
    if (nearby.type === "sheep") {
      inventory.leaves += 1;
      showToast("Le mouton te salue : il t'offre une feuille. 🐑");
    } else if (nearby.type === "rabbit") {
      inventory.apple += 1;
      showToast("Le lapin a trouvé une pomme pour toi ! 🐇");
    } else {
      inventory.wood += 1;
      showToast("Le renard partage une branche. 🦊");
    }
    sound("collect");
    updateUi();
  }

  function attack() {
    if (!started || paused) return;
    const target = mobs.find(mob => mob.type === "zombie" &&
      Math.abs(mob.x - player.x) + Math.abs(mob.y - player.y) < 3);
    if (!target) {
      showToast("Aucune ombre assez proche.");
      return;
    }
    target.hp -= inventory.pickaxe ? 2 : 1;
    if (target.hp <= 0) {
      mobs = mobs.filter(mob => mob !== target);
      inventory.stone += 1;
      showToast("Ombre dissipée. +1 pierre");
    } else {
      showToast("Tu repousses une ombre. Elle revient à la charge !");
    }
    sound("mine");
    updateUi();
  }

  function craft(recipe) {
    const recipes = {
      torch: { costs: { wood: 2, stone: 1 }, output: { torch: 4 }, label: "4 torches" },
      pickaxe: { costs: { wood: 2, stone: 3 }, output: { pickaxe: 1 }, label: "une pioche" },
      apple: { costs: { flower: 2, apple: 0 }, output: { apple: 2 }, label: "2 pommes" }
    };
    const item = recipes[recipe];
    if (!item || Object.entries(item.costs).some(([resource, amount]) => inventory[resource] < amount)) {
      showToast("Il te manque des matériaux pour cette recette.");
      return;
    }
    for (const [resource, amount] of Object.entries(item.costs)) inventory[resource] -= amount;
    for (const [resource, amount] of Object.entries(item.output)) inventory[resource] += amount;
    showToast(`Fabriqué : ${item.label} !`);
    sound("collect");
    updateUi();
    openCraftModal();
  }

  function selectedItem() {
    return SLOT_TYPES[selectedSlot];
  }

  function updateUi() {
    ui.position.textContent = `Coordonnées : ${Math.round(player.x)}, ${Math.round(player.y)}`;
    ui.health.textContent = `${Math.round(player.health)}%`;
    ui.healthMeter.style.width = `${player.health}%`;
    ui.energy.textContent = `${Math.round(player.energy)}%`;
    ui.energyMeter.style.width = `${player.energy}%`;
    const total = Object.values(inventory).reduce((sum, amount) => sum + amount, 0);
    ui.inventoryCount.textContent = `${total} objets`;
    ui.inventory.innerHTML = Object.entries(inventory)
      .filter(([, amount]) => amount > 0)
      .map(([type, amount]) => `<div class="inventory-item"><span class="item-icon" style="color:${ITEMS[type].color}">${ITEMS[type].glyph}</span><strong>${ITEMS[type].label}</strong><small>× ${amount}</small></div>`)
      .join("") || '<div class="inventory-item"><small>Ton sac est vide.</small></div>';
    ui.hotbar.innerHTML = SLOT_TYPES.map((type, index) =>
      `<button class="hotbar-slot ${index === selectedSlot ? "selected" : ""}" data-slot="${index}" aria-label="${index + 1} ${ITEMS[type].label}, ${inventory[type]} disponibles"><span class="slot-key">${index + 1}</span><span class="slot-glyph">${ITEMS[type].glyph}</span><span class="slot-count">${inventory[type]}</span></button>`
    ).join("");
    const currentHour = Math.floor(dayMinutes / 60) % 24;
    const currentMinute = Math.floor(dayMinutes % 60);
    const day = Math.floor(dayMinutes / 1440) + 1;
    const period = currentHour >= 19 || currentHour < 6;
    ui.time.textContent = `Jour ${day} · ${String(currentHour).padStart(2, "0")}:${String(currentMinute).padStart(2, "0")}`;
    ui.biome.textContent = ({ meadow: "Prairie lumineuse", forest: "Forêt murmurante", snow: "Hauts sommets", desert: "Dunes dorées" })[getTile(Math.round(player.x), Math.round(player.y))?.biome] || "Prairie lumineuse";
    ui.biomeIcon.textContent = ({ meadow: "🌿", forest: "🌲", snow: "❄️", desert: "🏜️" })[getTile(Math.round(player.x), Math.round(player.y))?.biome] || "🌿";
    document.querySelector("#weather-label").textContent = period ? "Nuit étoilée" : "Doux et ensoleillé";
    document.querySelector(".weather-icon").textContent = period ? "☾" : "☀";
    document.querySelector(".weather-degree").textContent = period ? "12°" : "22°";
    ui.mobCount.textContent = mobs.length;
    ui.mobs.innerHTML = mobs.slice(0, 4).map(mob => {
      const type = MOB_TYPES[mob.type];
      const distance = Math.round(Math.abs(mob.x - player.x) + Math.abs(mob.y - player.y));
      return `<div class="mob-row"><span class="mob-face">${type.glyph}</span><div><strong>${type.label}</strong><small>${distance < 7 ? "Tout près" : `${distance} pas d'ici`}</small></div><i class="mob-status ${type.peaceful ? "" : "danger"}"></i></div>`;
    }).join("") || '<div class="mob-row"><small>La vallée est calme pour le moment.</small></div>';
    ui.exploreProgress.textContent = `${explored.size} tuiles découvertes · vallée 96 × 96`;
    ui.exploreMeter.style.width = `${Math.min(100, explored.size / (SIZE * SIZE) * 100)}%`;
    ui.placedProgress.textContent = `${placedCount} blocs posés`;
    ui.placedMeter.style.width = `${Math.min(100, placedCount * 5)}%`;
    ui.quest.textContent = placedCount > 0 ? `Tu as posé ${placedCount} bloc${placedCount > 1 ? "s" : ""}. Continue à bâtir !` : "Explore, récolte et donne vie à ton refuge.";
    const nearAnimal = mobs.some(mob => MOB_TYPES[mob.type].peaceful && Math.abs(mob.x - player.x) + Math.abs(mob.y - player.y) < 3);
    ui.prompt.classList.toggle("hidden", !started || paused || !nearAnimal);
  }

  function showToast(message) {
    ui.toast.textContent = message;
    ui.toast.classList.add("visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => ui.toast.classList.remove("visible"), 1900);
  }

  function sound(kind) {
    if (!soundOn) return;
    try {
      audioContext ||= new AudioContext();
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = kind === "mine" ? 180 : kind === "wood" ? 250 : kind === "place" ? 520 : 680;
      gain.gain.setValueAtTime(0.055, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + 0.09);
      oscillator.connect(gain).connect(audioContext.destination);
      oscillator.start();
      oscillator.stop(audioContext.currentTime + 0.09);
    } catch (error) {
      console.warn("Audio is unavailable in this browser.", error);
    }
  }

  function tileIsSafe(x, y) {
    const tile = getTile(Math.round(x), Math.round(y));
    return tile && tile.surface !== "water" && tile.feature?.type !== "tree";
  }

  function update(delta) {
    if (!started || paused) return;
    const step = Math.min(delta, 0.05);
    let dx = 0;
    let dy = 0;
    if (keys.has("w") || keys.has("arrowup")) dy -= step * 3.5;
    if (keys.has("s") || keys.has("arrowdown")) dy += step * 3.5;
    if (keys.has("a") || keys.has("arrowleft")) dx -= step * 3.5;
    if (keys.has("d") || keys.has("arrowright")) dx += step * 3.5;
    if (dx && dy) { dx *= 0.707; dy *= 0.707; }
    if (dx || dy) {
      const nx = Math.max(1, Math.min(SIZE - 2, player.x + dx));
      const ny = Math.max(1, Math.min(SIZE - 2, player.y + dy));
      if (tileIsSafe(nx, player.y)) player.x = nx;
      if (tileIsSafe(player.x, ny)) player.y = ny;
      if (dx) player.facing = Math.sign(dx);
      player.energy = Math.max(0, player.energy - step * 0.5);
      for (let oy = -2; oy <= 2; oy += 1) {
        for (let ox = -2; ox <= 2; ox += 1) explored.add(`${Math.round(player.x) + ox},${Math.round(player.y) + oy}`);
      }
    } else {
      player.energy = Math.min(100, player.energy + step * 0.8);
    }
    dayMinutes = (dayMinutes + step * 3.2) % 1440;
    const night = nightFactor() > 0.38;
    for (const mob of mobs) {
      mob.cooldown -= step;
      const dxToPlayer = player.x - mob.x;
      const dyToPlayer = player.y - mob.y;
      const distance = Math.abs(dxToPlayer) + Math.abs(dyToPlayer);
      if (mob.type === "zombie" && night && distance < 13) {
        const speed = step * 0.65;
        const nx = mob.x + Math.sign(dxToPlayer) * speed;
        const ny = mob.y + Math.sign(dyToPlayer) * speed;
        if (tileIsSafe(nx, ny)) { mob.x = nx; mob.y = ny; }
        if (distance < 1.5 && mob.cooldown <= 0) {
          player.health = Math.max(0, player.health - 8);
          mob.cooldown = 2.1;
          showToast("Une ombre t'a touché ! Fuis ou appuie sur Espace pour riposter.");
          if (player.health === 0) {
            player.health = 60;
            player.x = 48;
            player.y = 48;
            showToast("Tu reprends ton souffle près du camp. Vitalité : 60 %.");
          }
        }
      } else if (mob.cooldown <= 0) {
        mob.cooldown = 1.5 + random() * 3;
        if (random() < 0.45) {
          mob.targetX = Math.max(1, Math.min(SIZE - 2, mob.x + random() * 8 - 4));
          mob.targetY = Math.max(1, Math.min(SIZE - 2, mob.y + random() * 8 - 4));
        }
      } else if (mob.type !== "zombie" && distance > 2.5) {
        const stepMob = step * 0.19;
        const nx = mob.x + Math.sign(mob.targetX - mob.x) * stepMob;
        const ny = mob.y + Math.sign(mob.targetY - mob.y) * stepMob;
        if (tileIsSafe(nx, ny)) { mob.x = nx; mob.y = ny; }
      }
    }
  }

  function gameLoop(timestamp) {
    const delta = lastFrame ? (timestamp - lastFrame) / 1000 : 0;
    lastFrame = timestamp;
    update(delta);
    render();
    if (timestamp - lastUiUpdate > 300) {
      updateUi();
      lastUiUpdate = timestamp;
    }
    if (started && timestamp - lastAutoSave > 10000) {
      saveToBrowser();
      lastAutoSave = timestamp;
    }
    requestAnimationFrame(gameLoop);
  }

  function saveData() {
    const changes = {};
    for (let index = 0; index < world.length; index += 1) {
      const tile = world[index];
      if (tile.placed || tile.layers.length !== tile.baseLayerCount ||
        JSON.stringify(tile.feature) !== JSON.stringify(tile.baseFeature)) {
        changes[index] = {
          layers: tile.layers,
          feature: tile.feature,
          placed: tile.placed
        };
      }
    }
    return {
      format: "vallee-sauvage-save",
      version: 1,
      savedAt: new Date().toISOString(),
      world: { seed, size: SIZE, dayMinutes, changes },
      player: { ...player },
      inventory: { ...inventory },
      mobs: mobs.map(mob => ({ ...mob })),
      placedCount,
      explored: Array.from(explored)
    };
  }

  function saveToBrowser() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(saveData()));
    } catch (error) {
      console.warn("Could not save this world to browser storage.", error);
    }
  }

  function applySave(data) {
    if (!data || data.format !== "vallee-sauvage-save" || data.version !== 1 ||
      !Number.isInteger(data.world?.seed) || data.world?.size !== SIZE ||
      !data.player || !data.inventory || !Array.isArray(data.mobs)) {
      throw new Error("Ce fichier n'est pas une sauvegarde Vallée Sauvage valide.");
    }
    if (!Number.isFinite(data.player.x) || !Number.isFinite(data.player.y) ||
      Math.abs(data.player.x) >= SIZE || Math.abs(data.player.y) >= SIZE ||
      !Number.isFinite(data.player.health) || !Number.isFinite(data.player.energy)) {
      throw new Error("Les coordonnées ou les statistiques du personnage sont invalides.");
    }
    seed = data.world.seed;
    generateWorld();
    if (data.world.changes && typeof data.world.changes === "object") {
      for (const [key, change] of Object.entries(data.world.changes)) {
        const index = Number(key);
        if (!Number.isInteger(index) || index < 0 || index >= world.length ||
          !Array.isArray(change?.layers) || change.layers.length > 30 ||
          change.layers.some(layer => !ITEMS[layer?.type] && !["grass", "snow", "sand", "water", "rock"].includes(layer?.type))) continue;
        world[index].layers = change.layers.map(layer => ({ type: layer.type }));
        world[index].feature = change.feature && ["tree", "flower", "rock"].includes(change.feature.type)
          ? { type: change.feature.type, health: Math.max(1, Math.min(3, Number(change.feature.health) || 3)) }
          : null;
        world[index].placed = Boolean(change.placed);
      }
    }
    player = {
      x: Math.max(1, Math.min(SIZE - 2, data.player.x)),
      y: Math.max(1, Math.min(SIZE - 2, data.player.y)),
      health: Math.max(1, Math.min(100, data.player.health)),
      energy: Math.max(0, Math.min(100, data.player.energy)),
      facing: data.player.facing === -1 ? -1 : 1
    };
    for (const item of Object.keys(ITEMS)) {
      const amount = Number(data.inventory[item]);
      inventory[item] = Number.isFinite(amount) ? Math.max(0, Math.min(99999, Math.floor(amount))) : 0;
    }
    mobs = data.mobs.slice(0, 120).filter(mob => MOB_TYPES[mob.type] &&
      Number.isFinite(mob.x) && Number.isFinite(mob.y) &&
      mob.x >= 0 && mob.x < SIZE && mob.y >= 0 && mob.y < SIZE)
      .map((mob, index) => ({
        id: `${mob.type}-${index}`,
        type: mob.type,
        x: mob.x,
        y: mob.y,
        targetX: Number.isFinite(mob.targetX) ? mob.targetX : mob.x,
        targetY: Number.isFinite(mob.targetY) ? mob.targetY : mob.y,
        cooldown: Math.max(0, Math.min(20, Number(mob.cooldown) || 0)),
        hp: Math.max(1, Math.min(10, Number(mob.hp) || 2))
      }));
    dayMinutes = Number.isFinite(data.world.dayMinutes) ? (data.world.dayMinutes % 1440 + 1440) % 1440 : 480;
    placedCount = Number.isFinite(data.placedCount) ? Math.max(0, data.placedCount) : 0;
    explored = new Set(Array.isArray(data.explored) ? data.explored.filter(value => typeof value === "string").slice(0, 8000) : []);
    started = true;
    paused = false;
    ui.message.classList.add("hidden");
    ui.paused.classList.add("hidden");
    updateUi();
    saveToBrowser();
    showToast("Ton monde a bien été chargé. Bon retour dans la vallée !");
  }

  function download(name, content, type = "application/json") {
    const blob = new Blob([content], { type });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  function openModal(title, eyebrow, html) {
    ui.modalTitle.textContent = title;
    ui.modalEyebrow.textContent = eyebrow;
    ui.modalContent.innerHTML = html;
    ui.backdrop.classList.remove("hidden");
  }

  function closeModal() {
    ui.backdrop.classList.add("hidden");
  }

  function openSaveModal() {
    const saved = Boolean(localStorage.getItem(SAVE_KEY));
    openModal("Sauvegarder ton monde", "UNE AVENTURE À GARDER", `
      <p class="modal-copy">Ton aventure est sauvegardée automatiquement dans ce navigateur. Exporte aussi un fichier JSON pour la garder ailleurs ou la transférer sur un autre appareil.</p>
      <div class="modal-card"><strong>Monde actuel · graine ${seed}</strong><p>Vallée ${SIZE} × ${SIZE} · ${Object.values(inventory).reduce((a,b)=>a+b,0)} objets · ${placedCount} blocs posés</p></div>
      <div class="modal-buttons"><button class="action-button" id="export-save">↓ Exporter la sauvegarde JSON</button><button class="action-button secondary" id="import-save">↑ Importer un fichier JSON</button><button class="action-button secondary" id="save-now">✓ Enregistrer maintenant</button></div>
      <p class="modal-copy" style="margin-top:13px">${saved ? "Une sauvegarde automatique existe dans ce navigateur." : "Aucune sauvegarde locale pour le moment."} Le fichier exporté contient ta graine, les changements de terrain, ton inventaire, ta position et les rencontres.</p>
    `);
    document.querySelector("#export-save").addEventListener("click", () => {
      download(`vallee-sauvage-${seed}.json`, JSON.stringify(saveData(), null, 2));
      showToast("Sauvegarde JSON exportée !");
    });
    document.querySelector("#import-save").addEventListener("click", () => document.querySelector("#import-file").click());
    document.querySelector("#save-now").addEventListener("click", () => {
      saveToBrowser();
      showToast("Monde sauvegardé dans ce navigateur.");
      openSaveModal();
    });
  }

  function openCraftModal() {
    const recipes = [
      { id: "torch", title: "Torches ×4", description: "2 bois + 1 pierre · éclaire la nuit", costs: ["2 🪵", "1 🪨"] },
      { id: "pickaxe", title: "Pioche", description: "2 bois + 3 pierres · repousse les ombres", costs: ["2 🪵", "3 🪨"] },
      { id: "apple", title: "Pommes ×2", description: "2 fleurs · un petit encas pour la route", costs: ["2 🌼"] }
    ];
    openModal("Fabriquer", "L'ATELIER DU VOYAGEUR", `
      <p class="modal-copy">Associe les ressources récoltées pour fabriquer quelques outils et objets utiles.</p>
      ${recipes.map(recipe => `<div class="recipe-row"><div><strong>${recipe.title}</strong><small>${recipe.description}<br>Matériaux : ${recipe.costs.join(" · ")}</small></div><button class="action-button craft-button" data-recipe="${recipe.id}">Fabriquer</button></div>`).join("")}
      <div class="modal-card"><strong>Dans ton sac</strong><p>🪵 ${inventory.wood} bois · 🪨 ${inventory.stone} pierres · 🌼 ${inventory.flower} fleurs · 🔥 ${inventory.torch} torches · ⛏️ ${inventory.pickaxe} pioches</p></div>
    `);
    document.querySelectorAll(".craft-button").forEach(button => {
      const costs = { torch: [inventory.wood >= 2 && inventory.stone >= 1], pickaxe: [inventory.wood >= 2 && inventory.stone >= 3], apple: [inventory.flower >= 2] };
      button.disabled = !costs[button.dataset.recipe][0];
      button.addEventListener("click", () => craft(button.dataset.recipe));
    });
  }

  const javaTemplate = `package com.example.vallee;

import net.fabricmc.api.ModInitializer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public class ValleeMod implements ModInitializer {
    public static final String MOD_ID = "vallee_mod";
    public static final Logger LOGGER = LoggerFactory.getLogger(MOD_ID);

    @Override
    public void onInitialize() {
        LOGGER.info("Mon mod Vallée Sauvage est chargé !");
        // Ajoute ici tes blocs, objets et recettes Fabric.
    }
}`;

  function openModsModal() {
    const savedCode = localStorage.getItem("vallee-java-mod-code") || javaTemplate;
    openModal("Atelier de mods Java", "TON IDÉE, TON MOD", `
      <p class="modal-copy">Écris le point de départ de ton mod Fabric, personnalise son identifiant et exporte les fichiers source. Tu peux modifier le code directement ici.</p>
      <div class="note"><strong>À savoir :</strong> GitHub Pages exécute le jeu dans le navigateur et ne peut pas lancer de code Java. Ces fichiers sont un point de départ pour un projet Fabric Java 1.21.1 séparé : il faudra les compiler avec le kit de développement Fabric.</div>
      <label class="form-label" for="mod-name">Identifiant du mod (minuscules, chiffres et _)</label>
      <input class="text-input" id="mod-name" maxlength="32" value="vallee_mod" spellcheck="false">
      <label class="form-label" for="java-code">ValleeMod.java</label>
      <textarea class="code-editor" id="java-code" spellcheck="false"></textarea>
      <div class="modal-buttons"><button class="action-button" id="download-java">↓ Télécharger les fichiers Java</button><button class="action-button secondary" id="reset-java">Réinitialiser le modèle</button></div>
      <p class="modal-copy" style="margin-top:12px">Le téléchargement inclut la classe Java modifiable et <code>fabric.mod.json</code>. Ajoute Fabric Loader et le SDK Fabric à ton propre projet pour compiler ton mod.</p>
    `);
    const editor = document.querySelector("#java-code");
    const nameInput = document.querySelector("#mod-name");
    editor.value = savedCode;
    editor.addEventListener("input", () => localStorage.setItem("vallee-java-mod-code", editor.value));
    nameInput.addEventListener("input", () => {
      nameInput.value = nameInput.value.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 32);
    });
    document.querySelector("#reset-java").addEventListener("click", () => {
      editor.value = javaTemplate;
      localStorage.setItem("vallee-java-mod-code", javaTemplate);
      showToast("Modèle Java réinitialisé.");
    });
    document.querySelector("#download-java").addEventListener("click", () => {
      const modId = nameInput.value || "vallee_mod";
      const source = editor.value.replaceAll("vallee_mod", modId);
      const className = "ValleeMod";
      const manifest = {
        schemaVersion: 1,
        id: modId,
        version: "1.0.0",
        name: modId.replaceAll("_", " "),
        description: "Mon premier mod créé dans l'Atelier de la Vallée Sauvage.",
        environment: "*",
        entrypoints: { main: [`com.example.vallee.${className}`] },
        depends: { fabricloader: ">=0.16.0", minecraft: "~1.21.1", java: ">=21", "fabric-api": "*" }
      };
      download("ValleeMod.java", source, "text/x-java-source;charset=utf-8");
      download("fabric.mod.json", JSON.stringify(manifest, null, 2));
      showToast("Sources du mod Java téléchargées.");
    });
  }

  function openHelpModal() {
    openModal("Comment jouer", "LE PETIT GUIDE DU VOYAGEUR", `
      <p class="modal-copy">Une vallée en voxels, des rencontres et de quoi construire ton premier refuge. Explore librement : ta progression se sauvegarde dans ton navigateur.</p>
      <div class="help-grid">
        <div class="help-cell"><strong>⌨️ Se déplacer</strong><small>WASD ou flèches directionnelles pour explorer.</small></div>
        <div class="help-cell"><strong>⛏️ Récolter</strong><small>Clic gauche sur une tuile proche, ou E. Coupe les arbres en plusieurs coups.</small></div>
        <div class="help-cell"><strong>▦ Construire</strong><small>Choisis un bloc avec 1–6, puis clic droit ou Q sur une tuile voisine.</small></div>
        <div class="help-cell"><strong>🐑 Rencontrer</strong><small>Approche un animal paisible et appuie sur F pour obtenir une ressource.</small></div>
        <div class="help-cell"><strong>⚔ Se défendre</strong><small>La nuit, les ombres rôdent. Espace les repousse si elles s'approchent.</small></div>
        <div class="help-cell"><strong>✨ Fabriquer</strong><small>Ouvre l'atelier pour fabriquer des torches, une pioche et des en-cas. Appuie sur R pour manger une pomme.</small></div>
      </div>
      <div class="note">Ta sauvegarde est automatique dans ce navigateur. Le panneau Sauvegarde permet de l'exporter en JSON pour la garder ailleurs.</div>
    `);
  }

  function togglePause(force) {
    if (!started) return;
    paused = typeof force === "boolean" ? force : !paused;
    ui.paused.classList.toggle("hidden", !paused);
    ui.prompt.classList.add("hidden");
    if (!paused) canvas.focus();
  }

  function startGame() {
    if (started) return;
    started = true;
    paused = false;
    ui.message.classList.add("hidden");
    canvas.focus();
    for (let oy = -4; oy <= 4; oy += 1) {
      for (let ox = -4; ox <= 4; ox += 1) explored.add(`${48 + ox},${48 + oy}`);
    }
    updateUi();
    saveToBrowser();
    showToast("Bienvenue dans la vallée. Elle est à toi !");
  }

  canvas.addEventListener("pointermove", event => {
    const rect = canvas.getBoundingClientRect();
    pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  });
  canvas.addEventListener("pointerleave", () => { pointer = { x: -1, y: -1 }; });
  canvas.addEventListener("contextmenu", event => event.preventDefault());
  canvas.addEventListener("pointerdown", event => {
    if (!started || paused) return;
    const rect = canvas.getBoundingClientRect();
    const tile = pickTile(event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height);
    if (!tile) return;
    if (event.button === 2) placeAt(tile.x, tile.y);
    else mineAt(tile.x, tile.y);
  });
  ui.hotbar.addEventListener("click", event => {
    const slot = event.target.closest("[data-slot]");
    if (!slot) return;
    selectedSlot = Number(slot.dataset.slot);
    updateUi();
  });
  window.addEventListener("keydown", event => {
    const key = event.key.toLowerCase();
    if (key === "escape") {
      if (!ui.backdrop.classList.contains("hidden")) closeModal();
      else togglePause();
      return;
    }
    if (!started || paused || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement) return;
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) event.preventDefault();
    if (/^[1-6]$/.test(key)) { selectedSlot = Number(key) - 1; updateUi(); }
    if (key === "e") mineAt(Math.round(player.x + player.facing), Math.round(player.y));
    if (key === "q") placeAt(Math.round(player.x + player.facing), Math.round(player.y));
    if (key === "f") interact();
    if (key === " ") attack();
    if (key === "r" && inventory.apple > 0) {
      inventory.apple -= 1;
      player.health = Math.min(100, player.health + 16);
      player.energy = Math.min(100, player.energy + 30);
      showToast("Une pomme pour reprendre des forces ! 🍎");
      sound("collect");
      updateUi();
    }
    keys.add(key);
  });
  window.addEventListener("keyup", event => keys.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => keys.clear());
  document.querySelector("#start-button").addEventListener("click", startGame);
  document.querySelector("#pause-button").addEventListener("click", () => togglePause());
  document.querySelector("#resume-button").addEventListener("click", () => togglePause(false));
  document.querySelector("#save-open").addEventListener("click", openSaveModal);
  document.querySelector("#craft-open").addEventListener("click", openCraftModal);
  document.querySelector("#mods-open").addEventListener("click", openModsModal);
  document.querySelector("#help-open").addEventListener("click", openHelpModal);
  document.querySelector("#modal-close").addEventListener("click", closeModal);
  ui.backdrop.addEventListener("click", event => { if (event.target === ui.backdrop) closeModal(); });
  document.querySelector("#sound-button").addEventListener("click", event => {
    soundOn = !soundOn;
    event.currentTarget.textContent = soundOn ? "♫" : "♪";
    event.currentTarget.setAttribute("aria-label", soundOn ? "Couper les sons" : "Activer les sons");
    showToast(soundOn ? "Sons activés." : "Sons coupés.");
    if (soundOn) sound("collect");
  });
  document.querySelector("#import-file").addEventListener("change", async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      applySave(data);
      closeModal();
    } catch (error) {
      console.error("Save import failed:", error);
      let message = error instanceof SyntaxError ? "Ce fichier JSON ne peut pas être lu." : error.message;
      const errorNode = document.createElement("p");
      errorNode.className = "error-text";
      errorNode.textContent = message || "Impossible d'importer cette sauvegarde.";
      ui.modalContent.append(errorNode);
    }
    event.target.value = "";
  });
  window.addEventListener("resize", resizeCanvas);
  window.addEventListener("beforeunload", saveToBrowser);

  generateWorld();
  try {
    const localSave = localStorage.getItem(SAVE_KEY);
    if (localSave) {
      const data = JSON.parse(localSave);
      applySave(data);
      ui.message.classList.add("hidden");
      showToast("Bon retour ! Ta dernière sauvegarde est chargée.");
    } else {
      updateUi();
    }
  } catch (error) {
    console.warn("The automatic save could not be loaded.", error);
    updateUi();
  }
  resizeCanvas();
  requestAnimationFrame(gameLoop);
})();
