(function (global) {
  const NinjaGame = (global.NinjaGame = global.NinjaGame || {});

  /**
   * 战斗特效管理器：粒子、斩击弧光、冲击波、残影、替身木桩、伤害飘字、奥义特写
   */
  class EffectsManager {
    constructor() {
      this.particles = [];
      this.slashes = [];
      this.rings = [];
      this.floatingTexts = [];
      this.afterimages = [];
      this.logs = []; // 替身术留下的木桩
      this.bolts = []; // 密卷·雷电击落雷柱
      this.summons = []; // 通灵·兽实体特效
      this.pillars = []; // 土遁·裂地岩柱特效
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
        case "log": this.spawnSubstitutionLog(a[0], a[1], a[2]); break;
        case "slash": this.spawnSlash(a[0], a[1], a[2], a[3], a[4], a[5], a[6]); break;
        case "ring": this.spawnRing(a[0], a[1], a[2], a[3], a[4], a[5], a[6]); break;
        case "text": this.spawnFloatingText(a[0], a[1], a[2], a[3], a[4], a[5]); break;
        case "bolt": this.spawnLightningBolt(a[0], a[1], a[2], a[3]); break;
        case "summon": this.spawnSummonBeast(a[0], a[1], a[2], a[3]); break;
        case "pillar": this.spawnRockPillar(a[0], a[1], a[2]); break;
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

    clear() {
      this.particles = [];
      this.slashes = [];
      this.rings = [];
      this.floatingTexts = [];
      this.afterimages = [];
      this.logs = [];
      this.bolts = [];
      this.summons = [];
      this.pillars = [];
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
        case "log": this.spawnSubstitutionLog(a[0], a[1], a[2]); break;
        case "slash": this.spawnSlash(a[0], a[1], a[2], a[3], a[4], a[5], a[6]); break;
        case "ring": this.spawnRing(a[0], a[1], a[2], a[3], a[4], a[5], a[6]); break;
        case "text": this.spawnFloatingText(a[0], a[1], a[2], a[3], a[4], a[5]); break;
        case "bolt": this.spawnLightningBolt(a[0], a[1], a[2], a[3]); break;
        case "summon": this.spawnSummonBeast(a[0], a[1], a[2], a[3]); break;
        case "pillar": this.spawnRockPillar(a[0], a[1], a[2]); break;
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

    spawnHitSparks(x, y, z, color = "#fef08a", count = 12) {
      this._emit("sparks", [Math.round(x), Math.round(y), Math.round(z), color, count]);
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 120 + Math.random() * 260;
        this.particles.push({
          x,
          y,
          z,
          vx: Math.cos(angle) * speed,
          vy: (Math.random() - 0.5) * 80,
          vz: Math.sin(angle) * speed + 90,
          size: 3 + Math.random() * 4,
          color: i % 3 === 0 ? "#ffffff" : color,
          life: 0.22 + Math.random() * 0.18,
          maxLife: 0.4,
          gravity: 800,
        });
      }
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

    spawnSubstitutionLog(x, y, z) {
      this._emit("log", [Math.round(x), Math.round(y), Math.round(z)]);
      const prev = this.onEmit;
      this.onEmit = null;
      this.spawnSmoke(x, y, z, 18);
      this.onEmit = prev;
      this.logs.push({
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

    spawnAfterimage(fighter, color) {
      this.afterimages.push({
        x: fighter.x,
        y: fighter.y,
        z: fighter.z,
        facing: fighter.facing,
        color,
        life: 0.18,
        maxLife: 0.18,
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
      this.spawnRing(x, y, 4, 72, color, 0.4, 0.28);
      this.spawnHitSparks(x, y, z + 30, color, 18);
      this.onEmit = prev;
      this.bolts.push({
        x,
        y,
        color,
        life: 0.28,
        maxLife: 0.28,
      });
    }

    spawnSummonBeast(x, y, facing, visual = "gamakichi") {
      this._emit("summon", [Math.round(x), Math.round(y), facing, visual]);
      const prev = this.onEmit;
      this.onEmit = null;
      this.spawnSmoke(x, y, 0, 26);
      this.spawnRing(x, y, 2, 115, "#f8fafc", 0.36, 0.45);
      const fxColor =
        visual === "salamander"
          ? "#c084fc"
          : visual === "blue_snake"
          ? "#22d3ee"
          : "#38bdf8";
      this.spawnRing(x + facing * 115, y, 16, 120, fxColor, 0.46, 0.42);
      this.spawnHitSparks(x + facing * 120, y, 44, fxColor, 24);
      this.onEmit = prev;
      this.summons.push({
        x,
        y,
        facing,
        visual,
        life: 0.78,
        maxLife: 0.78,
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

      for (let i = this.logs.length - 1; i >= 0; i--) {
        const log = this.logs[i];
        log.life -= dt;
        if (log.life <= 0) {
          this.logs.splice(i, 1);
          continue;
        }
        log.z += log.vz * dt;
        log.vz -= 1200 * dt;
        if (log.z <= 0) {
          log.z = 0;
          log.vz = Math.abs(log.vz) > 120 ? -log.vz * 0.35 : 0;
          log.vRot *= 0.6;
        }
        log.rot += log.vRot * dt;
      }

      for (let i = this.bolts.length - 1; i >= 0; i--) {
        this.bolts[i].life -= dt;
        if (this.bolts[i].life <= 0) this.bolts.splice(i, 1);
      }

      for (let i = this.summons.length - 1; i >= 0; i--) {
        this.summons[i].life -= dt;
        if (this.summons[i].life <= 0) this.summons.splice(i, 1);
      }

      for (let i = this.pillars.length - 1; i >= 0; i--) {
        this.pillars[i].life -= dt;
        if (this.pillars[i].life <= 0) this.pillars.splice(i, 1);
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

  NinjaGame.EffectsManager = EffectsManager;
})(window);
