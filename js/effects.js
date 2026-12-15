(function (global) {
  const StreetArena = (global.StreetArena = global.StreetArena || {});

  /**
   * 战斗特效管理器：粒子、斩击弧光、冲击波、残影、脱身警示桶、伤害飘字、终极特写
   */
  class EffectsManager {
    constructor() {
      this.particles = [];
      this.slashes = [];
      this.rings = [];
      this.floatingTexts = [];
      this.afterimages = [];
      this.decoys = []; // 脱身留下的街头警示桶
      this.bolts = []; // 道具·电磁雷塔电击柱
      this.pets = []; // 宠物实体出场特效
      this.pillars = []; // 裂地碎岩柱特效
      this.impactFlashes = []; // 命中爆裂十字星与起手蓄力闪光
      this.groundCracks = []; // 赤焰碎地轰拳地面烈焰裂隙
      this.giantFists = []; // 赤焰大招二阶段巨型火拳特效
      this.crossYSlashes = []; // 磐岳爆体跨 Y 轴裂空斩特效
      this.itemFx = []; // 道具专属像素爆发特效（震荡气罐 / 护盾药剂）
      this.cutIn = null;
      this.shakeTimer = 0;
      this.shakeIntensity = 0;
      this.onEmit = null; // 联机房主端用于向客机同步关键特效
    }

    clear() {
      this.particles = [];
      this.slashes = [];
      this.rings = [];
      this.floatingTexts = [];
      this.afterimages = [];
      this.decoys = [];
      this.bolts = [];
      this.pets = [];
      this.pillars = [];
      this.impactFlashes = [];
      this.groundCracks = [];
      this.giantFists = [];
      this.crossYSlashes = [];
      this.itemFx = [];
      this.cutIn = null;
      this.shakeTimer = 0;
      this.shakeIntensity = 0;
      this.onEmit = null; // 联机房主端用于向客机同步关键特效
    }

    _emit(type, args) {
      if (this.onEmit) {
        this.onEmit({ t: type, a: args });
      }
    }

    replayEvent(ev) {
      if (!ev || !ev.t) return;
      const prev = this.onEmit;
      this.onEmit = null;
      const a = ev.a || [];
      switch (ev.t) {
        case "shake": this.addShake(a[0], a[1]); break;
        case "sparks": this.spawnHitSparks(a[0], a[1], a[2], a[3], a[4]); break;
        case "smoke": this.spawnSmoke(a[0], a[1], a[2], a[3]); break;
        case "decoy": this.spawnEscapeDecoy(a[0], a[1], a[2]); break;
        case "slash": this.spawnSlash(a[0], a[1], a[2], a[3], a[4], a[5], a[6]); break;
        case "ring": this.spawnRing(a[0], a[1], a[2], a[3], a[4], a[5], a[6]); break;
        case "text": this.spawnFloatingText(a[0], a[1], a[2], a[3], a[4], a[5]); break;
        case "bolt": this.spawnLightningBolt(a[0], a[1], a[2], a[3]); break;
        case "pet": this.spawnPetAttack(a[0], a[1], a[2], a[3]); break;
        case "pillar": this.spawnRockPillar(a[0], a[1], a[2]); break;
        case "impact": this.spawnImpactFlash(a[0], a[1], a[2], a[3], a[4]); break;
        case "crack": this.spawnGroundCrack(a[0], a[1], !!a[2]); break;
        case "giantFist": this.spawnGiantFist(a[0], a[1], a[2], a[3], !!a[4]); break;
        case "crossYSlash": this.spawnCrossYSlash(a[0], a[1], a[2], a[3]); break;
        case "itemFx": this.spawnItemFx(a[0], a[1], a[2], a[3], a[4]); break;
        case "clone":
          this.spawnAfterimage(
            { x: a[0], y: a[1], z: a[2], facing: a[3] },
            a[4],
            { cloneSlash: true, fromX: a[5], fromY: a[6], weaponAngle: a[7], life: a[8] || 0.28 }
          );
          break;
        case "cutIn":
          this.cutIn = {
            fighterName: a[0],
            badge: a[1],
            title: a[2],
            color: a[3],
            side: a[4],
            timer: a[5],
            duration: a[5],
          };
          break;
      }
      this.onEmit = prev;
    }

    addShake(intensity, duration = 0.14) {
      this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
      this.shakeTimer = Math.max(this.shakeTimer, duration);
      this._emit("shake", [intensity, duration]);
    }

    spawnHitSparks(x, y, z, color = "#fef08a", count = 12, dirX = 0) {
      this._emit("sparks", [Math.round(x), Math.round(y), Math.round(z), color, count]);
      for (let i = 0; i < count; i++) {
        const angle =
          dirX !== 0 && i < count * 0.65
            ? (dirX > 0 ? 0 : Math.PI) + (Math.random() - 0.5) * 1.15
            : Math.random() * Math.PI * 2;
        const speed = 150 + Math.random() * 290;
        this.particles.push({
          x,
          y,
          z,
          vx: Math.cos(angle) * speed,
          vy: (Math.random() - 0.5) * 80,
          vz: Math.sin(angle) * speed + 95,
          size: 3 + Math.random() * 4.5,
          color: i % 3 === 0 ? "#ffffff" : color,
          life: 0.2 + Math.random() * 0.18,
          maxLife: 0.38,
          gravity: 860,
        });
      }
    }

    spawnImpactFlash(x, y, z, color = "#fef08a", heavy = false) {
      this._emit("impact", [Math.round(x), Math.round(y), Math.round(z), color, heavy ? 1 : 0]);
      this.impactFlashes.push({
        x,
        y,
        z,
        color,
        radius: heavy ? 46 : 28,
        heavy: !!heavy,
        rot: Math.random() * Math.PI,
        life: heavy ? 0.16 : 0.11,
        maxLife: heavy ? 0.16 : 0.11,
      });
    }

    spawnSmoke(x, y, z, count = 16) {
      this._emit("smoke", [Math.round(x), Math.round(y), Math.round(z), count]);
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 40 + Math.random() * 140;
        this.particles.push({
          x: x + (Math.random() - 0.5) * 24,
          y: y + (Math.random() - 0.5) * 16,
          z: z + 20 + Math.random() * 40,
          vx: Math.cos(angle) * speed,
          vy: (Math.random() - 0.5) * 40,
          vz: 40 + Math.random() * 100,
          size: 12 + Math.random() * 16,
          color: "#e2e8f0",
          life: 0.35 + Math.random() * 0.25,
          maxLife: 0.6,
          gravity: -60,
          isSmoke: true,
        });
      }
    }

    spawnEscapeDecoy(x, y, z) {
      this._emit("decoy", [Math.round(x), Math.round(y), Math.round(z)]);
      const prev = this.onEmit;
      this.onEmit = null;
      this.spawnSmoke(x, y, z, 18);
      this.onEmit = prev;
      this.decoys.push({
        x,
        y,
        z: Math.max(10, z + 20),
        vz: 140,
        rot: (Math.random() - 0.5) * 0.6,
        vRot: (Math.random() - 0.5) * 8,
        life: 0.85,
        maxLife: 0.85,
      });
    }

    spawnSlash(x, y, z, facing, radius, color, style = "slash") {
      this._emit("slash", [Math.round(x), Math.round(y), Math.round(z), facing, radius, color, style]);
      this.slashes.push({
        x,
        y,
        z,
        facing,
        radius,
        color,
        style,
        life: 0.18,
        maxLife: 0.18,
      });
    }

    spawnRing(x, y, z, maxRadius, color, depthRatio = 0.42, life = 0.28) {
      this._emit("ring", [Math.round(x), Math.round(y), Math.round(z), Math.round(maxRadius), color, depthRatio, life]);
      this.rings.push({
        x,
        y,
        z,
        radius: 14,
        maxRadius,
        color,
        depthRatio,
        life,
        maxLife: life,
      });
    }

    spawnAfterimage(fighter, color, opts = null) {
      const life = (opts && opts.life) || 0.18;
      const cloneSlash = !!(opts && opts.cloneSlash);
      if (cloneSlash) {
        this._emit("clone", [
          Math.round(fighter.x),
          Math.round(fighter.y),
          Math.round(fighter.z || 0),
          fighter.facing,
          color,
          Math.round(opts.fromX != null ? opts.fromX : fighter.x),
          Math.round(opts.fromY != null ? opts.fromY : fighter.y),
          opts.weaponAngle || 0,
          life,
        ]);
      }
      const stepPose =
        fighter.state === "attack" && fighter.config && fighter.config.normalCombo && !fighter.activeFollowUpAttack
          ? (fighter.config.normalCombo[fighter.comboStep] && fighter.config.normalCombo[fighter.comboStep].animPose) || null
          : null;
      this.afterimages.push({
        x: fighter.x,
        y: fighter.y,
        z: fighter.z || 0,
        facing: fighter.facing,
        color,
        charId: (fighter.config && fighter.config.id) || (cloneSlash ? "wind_blade" : null),
        state: fighter.state || null,
        animPose: stepPose,
        cloneSlash,
        fromX: opts && opts.fromX != null ? opts.fromX : fighter.x,
        fromY: opts && opts.fromY != null ? opts.fromY : fighter.y,
        weaponAngle: (opts && opts.weaponAngle) || 0,
        life,
        maxLife: life,
      });
    }

    spawnFloatingText(x, y, z, text, color = "#fef08a", scale = 1) {
      this._emit("text", [Math.round(x), Math.round(y), Math.round(z), text, color, scale]);
      this.floatingTexts.push({
        x: x + (Math.random() - 0.5) * 26,
        y,
        z: z + 82,
        text,
        color,
        scale,
        vz: 95,
        life: 0.72,
        maxLife: 0.72,
      });
    }

    spawnLightningBolt(x, y, z = 0, color = "#fde047") {
      this._emit("bolt", [Math.round(x), Math.round(y), Math.round(z), color]);
      const prev = this.onEmit;
      this.onEmit = null;
      this.spawnRing(x, y, 4, 92, color, 0.42, 0.34);
      this.spawnRing(x, y, 16, 62, "#38bdf8", 0.42, 0.26);
      this.spawnHitSparks(x, y, z + 36, color, 24);
      this.spawnGroundCrack(x, y, false);
      this.onEmit = prev;
      this.bolts.push({
        x,
        y,
        color,
        life: 0.44,
        maxLife: 0.44,
      });
    }

    spawnItemFx(style, x, y, facing = 1, color = "#38bdf8") {
      this._emit("itemFx", [style, Math.round(x), Math.round(y), facing, color]);
      this.itemFx.push({
        style,
        x,
        y,
        facing,
        color,
        life: style === "air_canister" ? 0.48 : 0.52,
        maxLife: style === "air_canister" ? 0.48 : 0.52,
      });
    }

    spawnPetAttack(x, y, facing, visual = "street_frog") {
      this._emit("pet", [Math.round(x), Math.round(y), facing, visual]);
      const prev = this.onEmit;
      this.onEmit = null;
      this.spawnSmoke(x, y, 0, 26);
      this.spawnRing(x, y, 2, 118, "#ffe99e", 0.36, 0.48);
      const fxColor =
        visual === "toxic_lizard"
          ? "#c084fc"
          : visual === "neon_python"
          ? "#22d3ee"
          : "#38bdf8";
      this.spawnRing(x + facing * 125, y, 18, 134, fxColor, 0.46, 0.44);
      this.spawnHitSparks(x + facing * 128, y, 48, fxColor, 28, facing);
      if (visual === "neon_python") {
        this.spawnGroundCrack(x + facing * 55, y, false);
        this.spawnGroundCrack(x + facing * 155, y, true);
      }
      this.onEmit = prev;
      this.pets.push({
        x,
        y,
        facing,
        visual,
        life: 0.9,
        maxLife: 0.9,
      });
    }

    spawnRockPillar(x, y, color = "#4ade80") {
      this._emit("pillar", [Math.round(x), Math.round(y), color]);
      const prev = this.onEmit;
      this.onEmit = null;
      this.spawnRing(x, y, 4, 68, color, 0.38, 0.3);
      this.spawnHitSparks(x, y, 36, "#fef08a", 14);
      this.onEmit = prev;
      this.pillars.push({
        x,
        y,
        color,
        life: 0.42,
        maxLife: 0.42,
      });
    }

    spawnGroundCrack(x, y, enhanced = false) {
      this._emit("crack", [Math.round(x), Math.round(y), enhanced ? 1 : 0]);
      this.groundCracks.push({
        x,
        y,
        enhanced: !!enhanced,
        life: enhanced ? 1.1 : 0.85,
        maxLife: enhanced ? 1.1 : 0.85,
      });
    }

    spawnGiantFist(x, y, z, facing, enhanced = false) {
      this._emit("giantFist", [Math.round(x), Math.round(y), Math.round(z), facing, enhanced ? 1 : 0]);
      this.giantFists.push({
        x,
        y,
        z,
        facing,
        enhanced: !!enhanced,
        life: enhanced ? 0.56 : 0.48,
        maxLife: enhanced ? 0.56 : 0.48,
      });
    }

    spawnCrossYSlash(x, facing, color = "#4ade80", accentColor = "#fef08a") {
      this._emit("crossYSlash", [Math.round(x), facing, color, accentColor]);
      this.crossYSlashes.push({
        x,
        facing,
        color,
        accentColor,
        life: 0.38,
        maxLife: 0.38,
      });
    }

    triggerCutIn(fighter, title, color, duration) {
      this._emit("cutIn", [fighter.config.name, fighter.config.badge, title, color, fighter.slot, duration]);
      this.cutIn = {
        fighterName: fighter.config.name,
        badge: fighter.config.badge,
        title,
        color,
        side: fighter.slot,
        timer: duration,
        duration,
      };
    }

    update(dt) {
      if (this.shakeTimer > 0) {
        this.shakeTimer = Math.max(0, this.shakeTimer - dt);
        if (this.shakeTimer === 0) this.shakeIntensity = 0;
      }

      if (this.cutIn) {
        this.cutIn.timer -= dt;
        if (this.cutIn.timer <= 0) {
          this.cutIn = null;
        }
      }

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          this.particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z = Math.max(0, p.z + p.vz * dt);
        p.vz -= p.gravity * dt;
      }

      for (let i = this.slashes.length - 1; i >= 0; i--) {
        const s = this.slashes[i];
        s.life -= dt;
        if (s.life <= 0) this.slashes.splice(i, 1);
      }

      for (let i = this.rings.length - 1; i >= 0; i--) {
        const r = this.rings[i];
        r.life -= dt;
        if (r.life <= 0) {
          this.rings.splice(i, 1);
          continue;
        }
        const progress = 1 - r.life / r.maxLife;
        r.radius = 16 + (r.maxRadius - 16) * progress;
      }

      for (let i = this.afterimages.length - 1; i >= 0; i--) {
        const a = this.afterimages[i];
        a.life -= dt;
        if (a.life <= 0) this.afterimages.splice(i, 1);
      }

      for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
        const t = this.floatingTexts[i];
        t.life -= dt;
        if (t.life <= 0) {
          this.floatingTexts.splice(i, 1);
          continue;
        }
        t.z += t.vz * dt;
        t.vz *= 0.92;
      }

      for (let i = this.decoys.length - 1; i >= 0; i--) {
        const decoy = this.decoys[i];
        decoy.life -= dt;
        if (decoy.life <= 0) {
          this.decoys.splice(i, 1);
          continue;
        }
        decoy.z += decoy.vz * dt;
        decoy.vz -= 1200 * dt;
        if (decoy.z <= 0) {
          decoy.z = 0;
          decoy.vz = Math.abs(decoy.vz) > 120 ? -decoy.vz * 0.35 : 0;
          decoy.vRot *= 0.6;
        }
        decoy.rot += decoy.vRot * dt;
      }

      for (let i = this.bolts.length - 1; i >= 0; i--) {
        this.bolts[i].life -= dt;
        if (this.bolts[i].life <= 0) this.bolts.splice(i, 1);
      }

      for (let i = this.pets.length - 1; i >= 0; i--) {
        this.pets[i].life -= dt;
        if (this.pets[i].life <= 0) this.pets.splice(i, 1);
      }

      for (let i = this.pillars.length - 1; i >= 0; i--) {
        this.pillars[i].life -= dt;
        if (this.pillars[i].life <= 0) this.pillars.splice(i, 1);
      }

      for (let i = this.impactFlashes.length - 1; i >= 0; i--) {
        this.impactFlashes[i].life -= dt;
        if (this.impactFlashes[i].life <= 0) this.impactFlashes.splice(i, 1);
      }

      for (let i = this.groundCracks.length - 1; i >= 0; i--) {
        this.groundCracks[i].life -= dt;
        if (this.groundCracks[i].life <= 0) this.groundCracks.splice(i, 1);
      }

      for (let i = this.giantFists.length - 1; i >= 0; i--) {
        this.giantFists[i].life -= dt;
        if (this.giantFists[i].life <= 0) this.giantFists.splice(i, 1);
      }

      for (let i = this.crossYSlashes.length - 1; i >= 0; i--) {
        this.crossYSlashes[i].life -= dt;
        if (this.crossYSlashes[i].life <= 0) this.crossYSlashes.splice(i, 1);
      }

      for (let i = this.itemFx.length - 1; i >= 0; i--) {
        this.itemFx[i].life -= dt;
        if (this.itemFx[i].life <= 0) this.itemFx.splice(i, 1);
      }
    }

    getShakeOffset() {
      if (this.shakeTimer <= 0 || this.shakeIntensity <= 0) {
        return { x: 0, y: 0 };
      }
      return {
        x: (Math.random() - 0.5) * 2 * this.shakeIntensity,
        y: (Math.random() - 0.5) * 2 * this.shakeIntensity,
      };
    }
  }

  StreetArena.EffectsManager = EffectsManager;
})(window);
