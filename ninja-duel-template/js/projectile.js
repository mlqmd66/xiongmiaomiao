(function (global) {
  const StreetArena = (global.StreetArena = global.StreetArena || {});

  /**
   * 2.5D 飞行道具（爆燃火弹、多段吸附霓虹气旋、扇形霓虹飞盘、机械猎犬冲锋）
   * 支持 X / Y / Z 位移、多段命中吸附、终点/命中二次大爆炸
   */
  class Projectile {
    constructor(owner, spec, energyGainOnHit, opts = {}) {
      this.owner = owner;
      this.spec = spec;
      this.energyGainOnHit = energyGainOnHit || 0;
      this.energyGroup = opts.energyGroup || { granted: false };
      this.facing = owner.facing;

      this.x = owner.x + owner.facing * spec.offsetX;
      this.y = owner.y;
      this.z = Math.max(0, owner.z);
      this.vx = owner.facing * spec.speedX;
      this.vy = opts.vy || 0;
      this.life = spec.life;
      this.maxLife = spec.life;
      this.alive = true;
      this.hitTargets = new Set();
      this.hitCounts = new Map();
      this.hitCooldowns = new Map();
      this.age = 0;
    }

    canHit(target) {
      if (this.spec.multiHitInterval) {
        const count = this.hitCounts.get(target) || 0;
        if (count >= (this.spec.maxHits || 3)) return false;
        const cd = this.hitCooldowns.get(target) || 0;
        return cd <= 0;
      }
      return !this.hitTargets.has(target);
    }

    markHit(target) {
      if (this.spec.multiHitInterval) {
        this.hitCounts.set(target, (this.hitCounts.get(target) || 0) + 1);
        this.hitCooldowns.set(target, this.spec.multiHitInterval);
      } else {
        this.hitTargets.add(target);
      }
    }

    update(dt, effects, game) {
      if (!this.alive) return;
      this.age += dt;
      this.life -= dt;
      this.x += this.vx * dt;
      this.y += this.vy * dt;

      for (const [t, cd] of this.hitCooldowns.entries()) {
        this.hitCooldowns.set(t, Math.max(0, cd - dt));
      }

      const arena = StreetArena.CONFIG.arena;
      if (this.y < arena.yMin) this.y = arena.yMin;
      if (this.y > arena.yMax) this.y = arena.yMax;

      // 轨迹粒子
      if (Math.random() < 0.65) {
        effects.particles.push({
          x: this.x - this.facing * 16 + (Math.random() - 0.5) * 14,
          y: this.y + (Math.random() - 0.5) * 10,
          z: this.z + 36 + (Math.random() - 0.5) * 22,
          vx: -this.vx * 0.2,
          vy: (Math.random() - 0.5) * 30,
          vz: 20 + Math.random() * 60,
          size: 4 + Math.random() * 6,
          color: Math.random() < 0.5 ? this.spec.color : this.spec.accentColor,
          life: 0.18 + Math.random() * 0.12,
          maxLife: 0.3,
          gravity: 100,
        });
      }

      if (
        this.life <= 0 ||
        this.x < arena.xMin - 60 ||
        this.x > arena.xMax + 60
      ) {
        this.explode(effects, game);
      }
    }

    getHitbox() {
      return {
        x1: this.x - this.spec.width * 0.5,
        x2: this.x + this.spec.width * 0.5,
        y: this.y,
        depthY: this.spec.depthY,
        minZ: this.z + this.spec.minZ,
        maxZ: this.z + this.spec.maxZ,
      };
    }

    explode(effects, game) {
      if (!this.alive) return;
      this.alive = false;

      if (this.spec.explodeOnEnd) {
        const ex = this.spec.explodeOnEnd;
        effects.spawnRing(this.x, this.y, this.z + 18, ex.width * 0.55, this.spec.color, 0.48, 0.34);
        effects.spawnRing(this.x, this.y, this.z + 36, ex.width * 0.38, this.spec.accentColor, 0.48, 0.26);
        effects.spawnHitSparks(this.x, this.y, this.z + 44, this.spec.accentColor, 26);
        effects.addShake(ex.shake || 10, 0.2);

        if (game && game.triggerProjectileExplosion) {
          game.triggerProjectileExplosion(this, ex);
        }
      } else {
        effects.spawnRing(this.x, this.y, this.z + 20, 72, this.spec.color, 0.5, 0.24);
        effects.spawnHitSparks(this.x, this.y, this.z + 40, this.spec.accentColor, 14);
      }
    }
  }

  StreetArena.Projectile = Projectile;
})(window);
