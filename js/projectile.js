(function (global) {
  const NinjaGame = (global.NinjaGame = global.NinjaGame || {});

  /**
   * 2.5D 飞行道具（火球、风刃龙卷等）
   * 拥有 X / Y / Z 坐标与 Y 轴纵深判定厚度
   */
  class Projectile {
    constructor(owner, spec, chakraGainOnHit) {
      this.owner = owner;
      this.spec = spec;
      this.chakraGainOnHit = chakraGainOnHit || 0;
      this.facing = owner.facing;

      this.x = owner.x + owner.facing * spec.offsetX;
      this.y = owner.y;
      this.z = Math.max(0, owner.z);
      this.vx = owner.facing * spec.speedX;
      this.life = spec.life;
      this.maxLife = spec.life;
      this.alive = true;
      this.hitTargets = new Set();
      this.age = 0;
    }

    update(dt, effects) {
      if (!this.alive) return;
      this.age += dt;
      this.life -= dt;
      this.x += this.vx * dt;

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

      const arena = NinjaGame.CONFIG.arena;
      if (
        this.life <= 0 ||
        this.x < arena.xMin - 60 ||
        this.x > arena.xMax + 60
      ) {
        this.explode(effects);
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

    explode(effects) {
      if (!this.alive) return;
      this.alive = false;
      effects.spawnRing(this.x, this.y, this.z + 20, 72, this.spec.color, 0.5, 0.24);
      effects.spawnHitSparks(this.x, this.y, this.z + 40, this.spec.accentColor, 14);
    }
  }

  NinjaGame.Projectile = Projectile;
})(window);
