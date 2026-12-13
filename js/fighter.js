(function (global) {
  const NinjaGame = (global.NinjaGame = global.NinjaGame || {});

  class Fighter {
    constructor(
      slot,
      charConfig,
      startX,
      startY,
      startFacing,
      scrollId = "lightning_strike",
      summonIds = ["gamakichi", "ninja_hounds", "blue_snake"]
    ) {
      this.slot = slot; // "p1" | "p2"
      this.config = charConfig;
      this.startX = startX;
      this.startY = startY;
      this.startFacing = startFacing;
      this.setLoadout(scrollId, summonIds);
      this.reset();
    }

    setLoadout(scrollId, summonIds) {
      const cfg = NinjaGame.CONFIG;
      this.scrollId = cfg.scrolls[scrollId] ? scrollId : "lightning_strike";
      this.scrollSpec = cfg.scrolls[this.scrollId];

      const defaultOrder = ["gamakichi", "ninja_hounds", "blue_snake"];
      const rawList = Array.isArray(summonIds)
        ? summonIds
        : typeof summonIds === "string"
        ? [summonIds]
        : defaultOrder;
      const validIds = rawList.filter((id) => !!cfg.summons[id]).slice(0, 3);
      for (const fallback of defaultOrder) {
        if (validIds.length >= 3) break;
        if (!validIds.includes(fallback)) validIds.push(fallback);
      }
      this.summonIds = validIds;
      this.summonQueue = validIds.map((id) => cfg.summons[id]);
      this.summonSpec = this.summonQueue[0];
    }

    getNextSummonSpec() {
      return this.summonQueue[this.summonIndex] || null;
    }

    reset() {
      const combat = NinjaGame.CONFIG.combat;
      this.x = this.startX;
      this.y = this.startY;
      this.z = 0;
      this.vx = 0;
      this.vy = 0;
      this.vz = 0;
      this.facing = this.startFacing; // 1 = 右, -1 = 左

      this.maxHp = this.config.maxHp;
      this.hp = this.maxHp;
      this.chakra = combat.initialChakra;

      this.skill1Cd = 0;
      this.skill2Cd = 0;
      this.subCd = 0;
      this.scrollCd = 0;
      this.summonCd = 0;
      this.summonIndex = 0;
      this.activeSummonSpec = null;
      this.summonCharges = this.summonQueue ? this.summonQueue.length : 3;

      this.state = "idle"; // idle | move | attack | skill1 | skill2 | ultimate | hitstun | airborne | knockdown | wakeup | dead
      this.stateTimer = 0;
      this.stateDuration = 0;

      // 普攻与技能内部状态
      this.comboStep = 0;
      this.activeAttackId = 0;
      this.currentHitTargets = new Set();
      this.skillFired = false;
      this.skillPhase2Done = false;
      this.skillHitSteps = new Set();
      this.vfxPlayed = false;
      this.ultTriggeredHits = new Set();
      this.afterimageTimer = 0;

      // 受击、保护与无敌/增益状态
      this.invulnTimer = 0;
      this.hitFlashTimer = 0;
      this.superArmorTimer = 0;
      this.speedBoostTimer = 0;
      this.comboDamageTaken = 0;
      this.isProtected = false; // 触发黄保护后落地强制无敌起身
      this.bounceCount = 0;

      // 进攻方连击数显示
      this.comboCount = 0;
      this.comboDisplayTimer = 0;

      // 动画辅助计数
      this.animTime = 0;
    }

    getHurtbox() {
      const hb = NinjaGame.CONFIG.combat.defaultHurtbox;
      const isDown = this.state === "knockdown" || this.state === "dead";
      return {
        x1: this.x - hb.halfWidth,
        x2: this.x + hb.halfWidth,
        y: this.y,
        depthY: hb.depthY,
        minZ: this.z,
        maxZ: this.z + (isDown ? 28 : hb.heightZ),
      };
    }

    /**
     * 角色实体碰撞体积（用于防穿模、物理阻挡）
     */
    getPushbox() {
      const combat = NinjaGame.CONFIG.combat;
      const isDown = this.state === "knockdown" || this.state === "dead";
      return {
        x1: this.x - combat.pushboxHalfWidth,
        x2: this.x + combat.pushboxHalfWidth,
        y: this.y,
        depthY: combat.pushboxHalfDepthY,
        minZ: this.z,
        maxZ: this.z + (isDown ? 26 : combat.pushboxHeightZ),
      };
    }

    isInvulnerable() {
      return (
        this.invulnTimer > 0 ||
        this.isProtected ||
        this.state === "ultimate" ||
        this.state === "wakeup" ||
        this.state === "dead"
      );
    }

    canSubstitute() {
      const subCost = NinjaGame.CONFIG.combat.subChakraCost || 1;
      return (
        this.subCd <= 0 &&
        this.chakra >= subCost &&
        (this.state === "hitstun" ||
          this.state === "airborne" ||
          this.state === "knockdown")
      );
    }

    gainChakra(amount) {
      const maxChakra = NinjaGame.CONFIG.combat.maxChakra;
      this.chakra = Math.min(maxChakra, this.chakra + amount);
    }

    registerComboHit() {
      this.comboCount += 1;
      this.comboDisplayTimer = NinjaGame.CONFIG.combat.comboTimeout;
    }

    /**
     * 每帧逻辑更新
     */
    update(dt, cmd, opponent, game) {
      this.animTime += dt;

      // 冷却与计时器递减
      if (this.skill1Cd > 0) this.skill1Cd = Math.max(0, this.skill1Cd - dt);
      if (this.skill2Cd > 0) this.skill2Cd = Math.max(0, this.skill2Cd - dt);
      if (this.subCd > 0) this.subCd = Math.max(0, this.subCd - dt);
      if (this.scrollCd > 0) this.scrollCd = Math.max(0, this.scrollCd - dt);
      if (this.summonCd > 0) this.summonCd = Math.max(0, this.summonCd - dt);
      if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
      if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
      if (this.superArmorTimer > 0) this.superArmorTimer = Math.max(0, this.superArmorTimer - dt);
      if (this.speedBoostTimer > 0) this.speedBoostTimer = Math.max(0, this.speedBoostTimer - dt);

      if (this.comboDisplayTimer > 0) {
        this.comboDisplayTimer -= dt;
        if (this.comboDisplayTimer <= 0) {
          this.comboCount = 0;
        }
      }

      // 训练场模式：自动回满奥义点与快速缩减CD
      if (game.mode === "training" && this.slot === "p1") {
        this.chakra = NinjaGame.CONFIG.combat.maxChakra;
        this.skill1Cd = Math.min(this.skill1Cd, 1.2);
        this.skill2Cd = Math.min(this.skill2Cd, 1.2);
        this.subCd = Math.min(this.subCd, 2.0);
        this.scrollCd = Math.min(this.scrollCd, 1.5);
        this.summonCd = Math.min(this.summonCd, 1.5);
        if (this.summonIndex >= this.summonQueue.length && this.state !== "summon") {
          this.summonIndex = 0;
          this.summonCharges = this.summonQueue.length;
        }
      }

      if (this.state === "dead") {
        this._updatePhysics(dt, game);
        return;
      }

      // 优先检查替身术（受击时按下替身脱身反打）
      if (cmd.sub && this.canSubstitute()) {
        this._performSubstitution(opponent, game);
        return;
      }

      this.stateTimer += dt;

      switch (this.state) {
        case "idle":
        case "move":
          this._updateFreeState(dt, cmd, opponent, game);
          break;
        case "attack":
          this._updateNormalAttack(dt, cmd, opponent, game);
          break;
        case "skill1":
          this._updateSkill(dt, this.config.skill1, "skill1", opponent, game);
          break;
        case "skill2":
          this._updateSkill(dt, this.config.skill2, "skill2", opponent, game);
          break;
        case "ultimate":
          this._updateUltimate(dt, opponent, game);
          break;
        case "scroll":
          this._updateSpecialCast(dt, this.scrollSpec, "scroll", opponent, game);
          break;
        case "summon":
          this._updateSpecialCast(dt, this.activeSummonSpec || this.summonQueue[0], "summon", opponent, game);
          break;
        case "hitstun":
          this._updateHitstun();
          break;
        case "airborne":
          this._updateAirborne();
          break;
        case "knockdown":
          this._updateKnockdown();
          break;
        case "wakeup":
          this._updateWakeup();
          break;
      }

      this._updatePhysics(dt, game);
    }

    _updateFreeState(dt, cmd, opponent, game) {
      // 技能与奥义输入判定（高优先级，完全按玩家摇杆/按键方向施放，不强制锁敌转向）
      if (cmd.ultimate && this.chakra >= this.config.ultimate.chakraCost) {
        cmd.consume("ultimate");
        this._startUltimate(opponent, game, cmd);
        return;
      }
      if (cmd.summon && this.summonCd <= 0 && this.summonCharges > 0) {
        cmd.consume("summon");
        this._startSpecialCast("summon", game, cmd);
        return;
      }
      if (cmd.scroll && this.scrollCd <= 0) {
        cmd.consume("scroll");
        this._startSpecialCast("scroll", game, cmd);
        return;
      }
      if (cmd.skill1 && this.skill1Cd <= 0) {
        cmd.consume("skill1");
        this._startSkill("skill1", opponent, game, cmd);
        return;
      }
      if (cmd.skill2 && this.skill2Cd <= 0) {
        cmd.consume("skill2");
        this._startSkill("skill2", opponent, game, cmd);
        return;
      }
      if (cmd.attack) {
        cmd.consume("attack");
        this._startNormalAttack(0, opponent, cmd);
        return;
      }

      // X / Y 轴自由移动
      let mx = cmd.moveX;
      let my = cmd.moveY;
      if (mx !== 0 && my !== 0) {
        mx *= 0.78;
        my *= 0.78;
      }

      const speedMul = this.speedBoostTimer > 0 ? 1.25 : 1.0;
      this.vx = mx * this.config.speedX * speedMul;
      this.vy = my * this.config.speedY * speedMul;

      if (mx !== 0) {
        this.facing = mx > 0 ? 1 : -1;
      }

      if (mx !== 0 || my !== 0) {
        this.state = "move";
      } else {
        this.state = "idle";
      }
    }

    _applyInputFacing(cmd) {
      if (cmd && Math.abs(cmd.moveX) > 0.15) {
        this.facing = cmd.moveX > 0 ? 1 : -1;
      }
    }

    _startNormalAttack(stepIndex, opponent, cmd) {
      const step = this.config.normalCombo[stepIndex];
      // 按玩家当前推的方向转向（不推方向则保持角色原本朝向，不强制锁定对手）
      this._applyInputFacing(cmd);
      this.state = "attack";
      this.comboStep = stepIndex;
      this.stateTimer = 0;
      this.stateDuration = step.duration;
      this.currentHitTargets.clear();
      this.vfxPlayed = false;
      this.vx = this.facing * step.moveX;
      this.vy = 0;
    }

    _updateNormalAttack(dt, cmd, opponent, game) {
      const step = this.config.normalCombo[this.comboStep];

      // 攻击判定帧开始时播放斩击弧光
      if (!this.vfxPlayed && this.stateTimer >= step.startup) {
        this.vfxPlayed = true;
        game.effects.spawnSlash(
          this.x + this.facing * 42,
          this.y,
          this.z + 52,
          this.facing,
          step.vfx.radius,
          step.vfx.color,
          step.vfx.type
        );
      }

      // 判定窗口：检测命中
      if (this.stateTimer >= step.startup && this.stateTimer <= step.activeEnd) {
        const hitbox = this._buildWorldHitbox(step.hitbox);
        game.checkMeleeHit(this, opponent, hitbox, {
          damage: step.damage,
          hitstun: step.hitstun,
          knockbackX: step.knockbackX,
          launchZ: step.launchZ,
          hitstop: step.hitstop,
          shake: step.shake,
          sweepGround: step.sweepGround,
          chakraGain: 0,
          sparkColor: step.vfx.color,
        });
      }

      // 可取消窗口：接下一段普攻，或者用技能/奥义取消普攻后摇（支持拉方向反向出招/拉扯）
      if (this.stateTimer >= step.cancelFrom) {
        if (cmd.ultimate && this.chakra >= this.config.ultimate.chakraCost) {
          cmd.consume("ultimate");
          this._startUltimate(opponent, game, cmd);
          return;
        }
        if (cmd.summon && this.summonCd <= 0 && this.summonCharges > 0) {
          cmd.consume("summon");
          this._startSpecialCast("summon", game, cmd);
          return;
        }
        if (cmd.scroll && this.scrollCd <= 0) {
          cmd.consume("scroll");
          this._startSpecialCast("scroll", game, cmd);
          return;
        }
        if (cmd.skill1 && this.skill1Cd <= 0) {
          cmd.consume("skill1");
          this._startSkill("skill1", opponent, game, cmd);
          return;
        }
        if (cmd.skill2 && this.skill2Cd <= 0) {
          cmd.consume("skill2");
          this._startSkill("skill2", opponent, game, cmd);
          return;
        }
        if (cmd.attack && this.comboStep < this.config.normalCombo.length - 1) {
          cmd.consume("attack");
          this._startNormalAttack(this.comboStep + 1, opponent, cmd);
          return;
        }
      }

      if (this.stateTimer >= this.stateDuration) {
        this.state = "idle";
        this.stateTimer = 0;
      }
    }

    _startSkill(skillKey, opponent, game, cmd) {
      const spec = this.config[skillKey];
      // 完全遵循玩家当前朝向或摇杆输入方向，不强制锁定敌人方向
      this._applyInputFacing(cmd);

      this.state = skillKey;
      this.stateTimer = 0;
      this.stateDuration = spec.duration;
      this.currentHitTargets.clear();
      this.skillFired = false;
      this.skillPhase2Done = false;
      this.skillHitSteps.clear();
      this.vfxPlayed = false;
      this.afterimageTimer = 0;
      this.vx = 0;
      this.vy = 0;

      if (spec.type === "lightning_charge") {
        this.superArmorTimer = Math.max(this.superArmorTimer, 0.36);
        game.effects.spawnRing(this.x, this.y, 18, 66, spec.vfx.color, 0.44, 0.24);
      } else if (spec.type === "shadow_blink") {
        this.invulnTimer = Math.max(this.invulnTimer, spec.blinkTime + 0.08);
        game.effects.spawnSmoke(this.x, this.y, 0, 14);
        game.effects.spawnRing(this.x, this.y, 14, 52, spec.vfx.color, 0.42, 0.22);
      } else if (spec.type === "leap_slam") {
        this.superArmorTimer = Math.max(this.superArmorTimer, spec.leapDuration + 0.14);
        game.effects.spawnRing(this.x, this.y, 8, 62, spec.vfx.color, 0.4, 0.22);
      }

      if (skillKey === "skill1") {
        this.skill1Cd = spec.cooldown;
      } else {
        this.skill2Cd = spec.cooldown;
      }

      game.effects.spawnFloatingText(
        this.x,
        this.y,
        this.z + 20,
        spec.shortName,
        this.config.colors.accent,
        0.95
      );
    }

    _updateSkill(dt, spec, skillKey, opponent, game) {
      if (spec.type === "dash_strike") {
        if (this.stateTimer >= spec.startup && this.stateTimer <= spec.activeEnd) {
          this.vx = this.facing * spec.dashSpeedX;
          this.afterimageTimer -= dt;
          if (this.afterimageTimer <= 0) {
            this.afterimageTimer = 0.04;
            game.effects.spawnAfterimage(this, spec.vfx.trailColor);
          }
          if (!this.vfxPlayed) {
            this.vfxPlayed = true;
            game.effects.spawnSlash(this.x + this.facing * 50, this.y, this.z + 48, this.facing, 85, spec.vfx.color, "heavySlash");
          }
          const hitbox = this._buildWorldHitbox(spec.hitbox);
          game.checkMeleeHit(this, opponent, hitbox, {
            damage: spec.damage,
            hitstun: spec.hitstun,
            knockbackX: spec.knockbackX,
            launchZ: spec.launchZ,
            hitstop: spec.hitstop,
            shake: spec.shake,
            sweepGround: spec.sweepGround,
            chakraGain: spec.chakraGainOnHit,
            sparkColor: spec.vfx.color,
          });
        } else {
          this.vx *= 0.8;
        }
      } else if (spec.type === "multi_dash") {
        // 苍岚一技能：居合·疾风二段斩（1段穿刺突进 + 2段终点反身大圆斩）
        if (this.stateTimer >= spec.startup && this.stateTimer <= spec.dashEnd) {
          this.vx = this.facing * spec.dashSpeedX;
          this.afterimageTimer -= dt;
          if (this.afterimageTimer <= 0) {
            this.afterimageTimer = 0.038;
            game.effects.spawnAfterimage(this, spec.vfx.trailColor);
          }
          if (!this.vfxPlayed) {
            this.vfxPlayed = true;
            game.effects.spawnSlash(this.x + this.facing * 46, this.y, this.z + 48, this.facing, 82, spec.vfx.color, "slash");
          }
          const hb1 = this._buildWorldHitbox(spec.hitbox1);
          const hit1 = game.checkMeleeHit(this, opponent, hb1, {
            damage: spec.damage1,
            hitstun: spec.hitstun,
            knockbackX: spec.knockbackX1,
            launchZ: spec.launchZ1,
            hitstop: 0.04,
            shake: 5,
            sweepGround: spec.sweepGround,
            chakraGain: this.skillHitSteps.has("chakra") ? 0 : spec.chakraGainOnHit,
            sparkColor: spec.vfx.color,
          });
          if (hit1) this.skillHitSteps.add("chakra");
        } else if (this.stateTimer >= spec.secondHitStart && this.stateTimer <= spec.secondHitEnd) {
          this.vx *= 0.72;
          if (!this.skillPhase2Done) {
            this.skillPhase2Done = true;
            this.currentHitTargets.clear();
            game.effects.spawnRing(this.x + this.facing * 24, this.y, this.z + 32, 86, spec.vfx.color, 0.45, 0.26);
            game.effects.spawnSlash(this.x + this.facing * 32, this.y, this.z + 52, -this.facing, 96, spec.vfx.trailColor, "heavySlash");
          }
          const hb2 = this._buildWorldHitbox(spec.hitbox2);
          const hit2 = game.checkMeleeHit(this, opponent, hb2, {
            damage: spec.damage2,
            hitstun: spec.hitstun,
            knockbackX: spec.knockbackX2,
            launchZ: spec.launchZ2,
            hitstop: spec.hitstop,
            shake: spec.shake,
            sweepGround: spec.sweepGround,
            chakraGain: this.skillHitSteps.has("chakra") ? 0 : spec.chakraGainOnHit,
            sparkColor: spec.vfx.trailColor,
          });
          if (hit2) this.skillHitSteps.add("chakra");
        } else {
          this.vx *= 0.75;
        }
      } else if (spec.type === "lightning_charge") {
        // 赤焰二技能：雷遁·雷切突袭（蓄电霸体 + 闪电突刺 + 命中追击落雷）
        if (this.stateTimer >= spec.startup && this.stateTimer <= spec.activeEnd) {
          this.vx = this.facing * spec.dashSpeedX;
          this.afterimageTimer -= dt;
          if (this.afterimageTimer <= 0) {
            this.afterimageTimer = 0.035;
            game.effects.spawnAfterimage(this, spec.vfx.color);
            game.effects.spawnHitSparks(this.x, this.y, this.z + 40, spec.vfx.trailColor, 4);
          }
          if (!this.vfxPlayed) {
            this.vfxPlayed = true;
            game.effects.spawnSlash(this.x + this.facing * 48, this.y, this.z + 48, this.facing, 88, spec.vfx.color, "heavySlash");
          }
          const hitbox = this._buildWorldHitbox(spec.hitbox);
          const landed = game.checkMeleeHit(this, opponent, hitbox, {
            damage: spec.damage,
            hitstun: spec.hitstun,
            knockbackX: spec.knockbackX,
            launchZ: spec.launchZ,
            hitstop: spec.hitstop,
            shake: spec.shake,
            sweepGround: spec.sweepGround,
            chakraGain: spec.chakraGainOnHit,
            sparkColor: spec.vfx.color,
          });
          if (landed) {
            game.effects.spawnLightningBolt(opponent.x, opponent.y, 0, spec.vfx.color);
          }
        } else {
          this.vx *= 0.75;
        }
      } else if (spec.type === "shadow_blink") {
        // 影牙一技能：影遁·瞬身背刺（化雾瞬移 + 现身双刃背刺）
        if (!this.skillFired && this.stateTimer >= spec.blinkTime) {
          this.skillFired = true;
          this.x += this.facing * spec.blinkDistX;
          this.clampToArena();
          game.effects.spawnSmoke(this.x, this.y, 0, 14);
          game.effects.spawnAfterimage(this, spec.vfx.color);
        }
        if (this.stateTimer >= spec.startup && this.stateTimer <= spec.activeEnd) {
          if (!this.vfxPlayed) {
            this.vfxPlayed = true;
            game.effects.spawnSlash(this.x + this.facing * 20, this.y, this.z + 52, this.facing, 86, spec.vfx.color, "heavySlash");
            game.effects.spawnSlash(this.x - this.facing * 12, this.y, this.z + 46, -this.facing, 76, spec.vfx.trailColor, "upperSlash");
          }
          const hitbox = this._buildWorldHitbox(spec.hitbox);
          game.checkMeleeHit(this, opponent, hitbox, {
            damage: spec.damage,
            hitstun: spec.hitstun,
            knockbackX: spec.knockbackX,
            launchZ: spec.launchZ,
            hitstop: spec.hitstop,
            shake: spec.shake,
            sweepGround: spec.sweepGround,
            chakraGain: spec.chakraGainOnHit,
            sparkColor: spec.vfx.color,
          });
        }
      } else if (spec.type === "fan_projectiles") {
        // 影牙二技能：暗器·三身位手里剑雨（3 枚 Y 轴扇形手里剑）
        if (!this.skillFired && this.stateTimer >= spec.fireTime) {
          this.skillFired = true;
          const sharedGroup = { granted: false };
          const vys = spec.fanVyList || [-150, 0, 150];
          for (const vy of vys) {
            const proj = new NinjaGame.Projectile(this, spec.projectile, spec.chakraGainOnHit, {
              vy,
              chakraGroup: sharedGroup,
            });
            game.projectiles.push(proj);
          }
          game.effects.spawnRing(this.x + this.facing * 36, this.y, this.z + 44, 48, spec.projectile.color, 0.55, 0.18);
        }
      } else if (spec.type === "leap_slam") {
        // 磐岳一技能：土遁·霸体裂地砸（腾空前跃 + 落地三连岩柱冲击波）
        if (this.stateTimer < spec.leapDuration) {
          const p = this.stateTimer / spec.leapDuration;
          this.vx = this.facing * spec.leapSpeedX;
          this.z = Math.sin(p * Math.PI) * spec.leapPeakZ;
          this.vz = 0;
          this.afterimageTimer -= dt;
          if (this.afterimageTimer <= 0) {
            this.afterimageTimer = 0.055;
            game.effects.spawnAfterimage(this, spec.vfx.color);
          }
        } else {
          this.z = 0;
          this.vz = 0;
          this.vx *= 0.7;
          for (let i = 0; i < spec.pillars.length; i++) {
            const pl = spec.pillars[i];
            if (!this.skillHitSteps.has(i) && this.stateTimer >= pl.time) {
              this.skillHitSteps.add(i);
              this.currentHitTargets.clear();
              const px = this.x + this.facing * pl.offsetX;
              game.effects.spawnRockPillar(px, this.y, spec.vfx.color);
              game.effects.addShake(spec.shake, 0.16);

              const hb = this._buildWorldHitbox({
                offsetX: pl.offsetX,
                width: pl.width,
                depthY: pl.depthY,
                minZ: -10,
                maxZ: 155,
              });
              const hit = game.checkMeleeHit(this, opponent, hb, {
                damage: pl.damage,
                hitstun: spec.hitstun,
                knockbackX: pl.knockbackX,
                launchZ: pl.launchZ,
                hitstop: spec.hitstop,
                shake: spec.shake,
                sweepGround: spec.sweepGround,
                chakraGain: this.skillHitSteps.has("chakra") ? 0 : spec.chakraGainOnHit,
                sparkColor: spec.vfx.color,
              });
              if (hit) this.skillHitSteps.add("chakra");
            }
          }
        }
      } else if (spec.type === "uppercut_rush") {
        // 磐岳二技能：刚拳·磐石升龙破（1段极速升龙挑飞 + 2段空中重劈砸地）
        if (this.stateTimer >= spec.hit1Start && this.stateTimer <= spec.hit1End) {
          this.vx = this.facing * spec.moveX1;
          if (!this.vfxPlayed) {
            this.vfxPlayed = true;
            game.effects.spawnSlash(this.x + this.facing * 42, this.y, this.z + 64, this.facing, 78, spec.vfx.color, "upperSlash");
            game.effects.spawnRing(this.x + this.facing * 40, this.y, 12, 64, spec.vfx.trailColor, 0.4, 0.22);
          }
          const hb1 = this._buildWorldHitbox(spec.hitbox1);
          const hit1 = game.checkMeleeHit(this, opponent, hb1, {
            damage: spec.damage1,
            hitstun: spec.hitstun,
            knockbackX: spec.knockbackX1,
            launchZ: spec.launchZ1,
            hitstop: 0.05,
            shake: 7,
            sweepGround: spec.sweepGround,
            chakraGain: this.skillHitSteps.has("chakra") ? 0 : spec.chakraGainOnHit,
            sparkColor: spec.vfx.color,
          });
          if (hit1) this.skillHitSteps.add("chakra");
        } else if (this.stateTimer >= spec.hit2Start && this.stateTimer <= spec.hit2End) {
          this.vx *= 0.72;
          if (!this.skillPhase2Done) {
            this.skillPhase2Done = true;
            this.currentHitTargets.clear();
            game.effects.spawnSlash(this.x + this.facing * 56, this.y, this.z + 78, this.facing, 102, spec.vfx.trailColor, "heavySlash");
            game.effects.spawnRing(this.x + this.facing * 68, this.y, 10, 92, spec.vfx.color, 0.42, 0.28);
            game.effects.addShake(spec.shake, 0.18);
          }
          const hb2 = this._buildWorldHitbox(spec.hitbox2);
          const hit2 = game.checkMeleeHit(this, opponent, hb2, {
            damage: spec.damage2,
            hitstun: spec.hitstun,
            knockbackX: spec.knockbackX2,
            launchZ: spec.launchZ2,
            hitstop: spec.hitstop,
            shake: spec.shake,
            sweepGround: spec.sweepGround,
            chakraGain: this.skillHitSteps.has("chakra") ? 0 : spec.chakraGainOnHit,
            sparkColor: spec.vfx.trailColor,
          });
          if (hit2) this.skillHitSteps.add("chakra");
        } else {
          this.vx *= 0.75;
        }
      } else if (spec.type === "projectile") {
        if (!this.skillFired && this.stateTimer >= spec.fireTime) {
          this.skillFired = true;
          const proj = new NinjaGame.Projectile(this, spec.projectile, spec.chakraGainOnHit);
          game.projectiles.push(proj);
          game.effects.spawnRing(this.x + this.facing * 38, this.y, this.z + 44, 46, spec.projectile.color, 0.55, 0.18);
        }
      } else if (spec.type === "aoe_burst") {
        if (this.stateTimer >= spec.startup && this.stateTimer <= spec.activeEnd) {
          if (!this.vfxPlayed) {
            this.vfxPlayed = true;
            game.effects.spawnRing(this.x, this.y, this.z + 18, spec.hitbox.width * 0.56, spec.vfx.color, 0.42, 0.32);
            game.effects.spawnHitSparks(this.x, this.y, this.z + 52, spec.vfx.trailColor, 20);
            game.effects.addShake(7, 0.16);
          }
          const hitbox = this._buildWorldHitbox(spec.hitbox);
          game.checkMeleeHit(this, opponent, hitbox, {
            damage: spec.damage,
            hitstun: spec.hitstun,
            knockbackX: spec.knockbackX,
            launchZ: spec.launchZ,
            hitstop: spec.hitstop,
            shake: spec.shake,
            sweepGround: spec.sweepGround,
            chakraGain: spec.chakraGainOnHit,
            sparkColor: spec.vfx.color,
          });
        }
      }

      if (this.stateTimer >= this.stateDuration) {
        this.state = "idle";
        this.stateTimer = 0;
        if (spec.type === "leap_slam") this.z = 0;
      }
    }

    _startUltimate(opponent, game, cmd) {
      const ult = this.config.ultimate;
      this.chakra = Math.max(0, this.chakra - ult.chakraCost);
      // 奥义同样不强制锁敌，完全跟随玩家当前朝向或方向输入
      this._applyInputFacing(cmd);
      this.state = "ultimate";
      this.stateTimer = 0;
      this.stateDuration = ult.duration;
      this.ultTriggeredHits.clear();
      this.vx = 0;
      this.vy = 0;

      game.triggerUltimateCutIn(this, ult);
    }

    _updateUltimate(dt, opponent, game) {
      const ult = this.config.ultimate;

      // 奥义演出残影与光环
      this.afterimageTimer -= dt;
      if (this.afterimageTimer <= 0 && this.stateTimer < ult.duration * 0.82) {
        this.afterimageTimer = 0.055;
        game.effects.spawnAfterimage(this, ult.color);
      }

      for (let i = 0; i < ult.hits.length; i++) {
        const hit = ult.hits[i];
        if (!this.ultTriggeredHits.has(i) && this.stateTimer >= hit.time) {
          this.ultTriggeredHits.add(i);
          this.currentHitTargets.clear();

          const cx = this.x + this.facing * hit.hitbox.offsetX;
          game.effects.spawnRing(
            cx,
            this.y,
            24,
            hit.hitbox.width * 0.55,
            hit.isFinisher ? ult.accentColor : ult.color,
            0.44,
            hit.isFinisher ? 0.42 : 0.25
          );
          game.effects.spawnSlash(
            cx + (Math.random() - 0.5) * 80,
            this.y,
            56 + (Math.random() - 0.5) * 30,
            i % 2 === 0 ? this.facing : -this.facing,
            hit.isFinisher ? 135 : 95,
            hit.isFinisher ? ult.accentColor : ult.color,
            "heavySlash"
          );
          game.effects.spawnHitSparks(cx, this.y, 52, ult.accentColor, hit.isFinisher ? 28 : 14);
          game.effects.addShake(hit.shake, hit.isFinisher ? 0.28 : 0.14);

          const hitbox = this._buildWorldHitbox(hit.hitbox);
          const landed = game.checkMeleeHit(this, opponent, hitbox, {
            damage: hit.damage,
            hitstun: hit.hitstun,
            knockbackX: hit.knockbackX,
            launchZ: hit.launchZ,
            hitstop: hit.hitstop,
            shake: hit.shake,
            sweepGround: hit.sweepGround,
            chakraGain: 0,
            sparkColor: ult.accentColor,
            ignoreProtection: !hit.isFinisher, // 奥义中途不提前触发保护脱落
          });

          // 轻微向奥义中心吸附（吸附后立即做边界钳制，防穿出墙外）
          if (landed && hit.pullTowardX) {
            const targetX = this.x + this.facing * hit.pullTowardX;
            opponent.x += (targetX - opponent.x) * 0.42;
            opponent.y += (this.y - opponent.y) * 0.35;
            opponent.clampToArena();
          }
        }
      }

      if (this.stateTimer >= this.stateDuration) {
        this.state = "idle";
        this.stateTimer = 0;
      }
    }

    _startSpecialCast(kind, game, cmd) {
      const spec = kind === "scroll" ? this.scrollSpec : this.getNextSummonSpec();
      if (!spec) return;
      this._applyInputFacing(cmd);

      this.state = kind;
      this.stateTimer = 0;
      this.stateDuration = spec.duration;
      this.currentHitTargets.clear();
      this.skillFired = false;
      this.vfxPlayed = false;
      this.vx = 0;
      this.vy = 0;

      if (kind === "scroll") {
        this.scrollCd = spec.cooldown;
        if (spec.type === "super_armor") {
          this.superArmorTimer = spec.buffDuration || 4.5;
          game.effects.spawnRing(this.x, this.y, 16, 78, "#f59e0b", 0.45, 0.32);
          game.effects.spawnHitSparks(this.x, this.y, 46, "#fef08a", 16);
          game.effects.spawnFloatingText(this.x, this.y, this.z + 28, "道具·护盾!", "#fde047", 1.15);
        } else {
          if (spec.speedBoostDuration) {
            this.speedBoostTimer = spec.speedBoostDuration;
          }
          game.effects.spawnFloatingText(this.x, this.y, this.z + 24, `道具·${spec.shortName}!`, spec.color, 1.05);
        }
      } else {
        const orderNum = this.summonIndex + 1;
        this.activeSummonSpec = spec;
        this.summonCd = spec.cooldown;
        this.summonIndex = Math.min(this.summonQueue.length, this.summonIndex + 1);
        this.summonCharges = Math.max(0, this.summonQueue.length - this.summonIndex);
        this.summonSpec = this.getNextSummonSpec() || spec;
        game.effects.spawnFloatingText(
          this.x,
          this.y,
          this.z + 26,
          `宠物${orderNum}·${spec.shortName}!`,
          spec.color,
          1.12
        );
      }
    }

    _updateSpecialCast(dt, spec, kind, opponent, game) {
      if (kind === "scroll" && spec.type === "super_armor") {
        if (this.stateTimer >= this.stateDuration) {
          this.state = "idle";
          this.stateTimer = 0;
        }
        return;
      }

      // 飞行道具型通灵（如忍犬群）
      if (spec.type === "projectile") {
        if (!this.skillFired && this.stateTimer >= spec.fireTime) {
          this.skillFired = true;
          game.effects.spawnSmoke(this.x + this.facing * 24, this.y, 0, 18);
          game.effects.spawnRing(this.x, this.y, 2, 85, "#f8fafc", 0.36, 0.32);
          const proj = new NinjaGame.Projectile(this, spec.projectile, 0);
          game.projectiles.push(proj);
        }
      } else if (this.stateTimer >= spec.startup && this.stateTimer <= spec.activeEnd) {
        if (!this.vfxPlayed) {
          this.vfxPlayed = true;
          if (kind === "scroll") {
            if (spec.type === "lightning") {
              game.effects.spawnLightningBolt(
                this.x + this.facing * spec.hitbox.offsetX,
                this.y,
                0,
                spec.color
              );
            } else {
              // 气旋周身旋风特效
              game.effects.spawnRing(this.x, this.y, 16, spec.hitbox.width * 0.54, spec.color, 0.42, 0.34);
              game.effects.spawnRing(this.x, this.y, 38, spec.hitbox.width * 0.44, "#e0f2fe", 0.42, 0.28);
              game.effects.spawnHitSparks(this.x, this.y, 44, "#e0f2fe", 18);
            }
            game.effects.addShake(spec.shake, 0.16);
          } else {
            game.effects.spawnSummonBeast(this.x, this.y, this.facing, spec.visual || "gamakichi");
            game.effects.addShake(spec.shake, 0.22);
          }
        }

        const hitbox = this._buildWorldHitbox(spec.hitbox);
        game.checkMeleeHit(this, opponent, hitbox, {
          damage: spec.damage,
          hitstun: spec.hitstun,
          knockbackX: spec.knockbackX,
          launchZ: spec.launchZ,
          hitstop: spec.hitstop,
          shake: spec.shake,
          sweepGround: spec.sweepGround,
          chakraGain: 0,
          sparkColor: spec.color,
        });
      }

      if (this.stateTimer >= this.stateDuration) {
        this.state = "idle";
        this.stateTimer = 0;
      }
    }

    _performSubstitution(opponent, game) {
      const combat = NinjaGame.CONFIG.combat;
      const arena = NinjaGame.CONFIG.arena;

      game.effects.spawnSubstitutionLog(this.x, this.y, this.z);

      // 闪现至对手身后（若靠近墙边则闪现至对手前方，避免穿墙卡边）
      let targetX = opponent.x - opponent.facing * combat.subTeleportOffsetX;
      if (targetX < arena.xMin + 12 || targetX > arena.xMax - 12) {
        targetX = opponent.x + opponent.facing * combat.subTeleportOffsetX;
      }

      this.x = targetX;
      this.y = opponent.y;
      this.z = 0;
      this.clampToArena();
      this.vx = 0;
      this.vy = 0;
      this.vz = 0;
      this.facing = opponent.x >= this.x ? 1 : -1;

      const subCost = combat.subChakraCost || 1;
      this.chakra = Math.max(0, this.chakra - subCost);
      this.state = "idle";
      this.stateTimer = 0;
      this.subCd = combat.subCooldown;
      this.invulnTimer = combat.subInvulnDuration;
      this.comboDamageTaken = 0;
      this.isProtected = false;
      this.bounceCount = 0;

      game.effects.spawnSmoke(this.x, this.y, 0, 12);
      game.effects.spawnFloatingText(this.x, this.y, 26, `替身术! -${subCost}豆`, "#6ee7b7", 1.15);
      if (game.audio && !game.onCover) {
        game.audio.playPoof();
      }
    }

    /**
     * 承受伤害与硬直/浮空判定
     */
    receiveHit(attacker, hitInfo, game) {
      if (this.isInvulnerable()) return false;
      if (this.state === "knockdown" && (!hitInfo.sweepGround || this.isProtected)) {
        return false;
      }

      // 扣血
      this.hp = Math.max(0, this.hp - hitInfo.damage);
      this.hitFlashTimer = 0.12;
      this.comboDamageTaken += hitInfo.damage;

      const hitDir = attacker.x <= this.x ? 1 : -1;
      this.facing = -hitDir;

      // 伤害飘字与火花
      game.effects.spawnHitSparks(
        this.x,
        this.y,
        this.z + 46,
        hitInfo.sparkColor || "#fef08a",
        12
      );
      game.effects.spawnFloatingText(
        this.x,
        this.y,
        this.z,
        `-${hitInfo.damage}`,
        hitInfo.damage >= 65 ? "#fb7185" : "#fef08a",
        hitInfo.damage >= 65 ? 1.25 : 1.0
      );

      // 击杀判定
      if (this.hp <= 0) {
        this.state = "dead";
        this.stateTimer = 0;
        this.vx = hitDir * 290;
        this.vz = Math.max(360, hitInfo.launchZ || 380);
        this.vy = 0;
        return true;
      }

      // 霸体状态（密卷·阴愈伤灭）：扣血但免疫硬直、击退与浮空
      if (this.superArmorTimer > 0) {
        return true;
      }

      // 连招黄保护判定（单套连招累计伤害达到最大血量的 60% 时触发，并立即半空无敌）
      const ratio = NinjaGame.CONFIG.combat.protectionHpRatio || 0.6;
      const threshold = Math.round(this.maxHp * ratio);
      if (!hitInfo.ignoreProtection && this.comboDamageTaken >= threshold && !this.isProtected) {
        this.isProtected = true;
        this.state = "airborne";
        this.stateTimer = 0;
        this.vx = hitDir * 280;
        this.vz = 320;
        this.vy = 0;
        game.effects.spawnFloatingText(this.x, this.y, this.z + 30, "黄保护!", "#fde047", 1.15);
        return true;
      }

      // 浮空 / 地面硬直判定
      if (this.z > 4 || hitInfo.launchZ > 0) {
        this.state = "airborne";
        this.stateTimer = 0;
        this.vx = hitDir * hitInfo.knockbackX;
        this.vy = 0;
        this.vz = Math.max(250, hitInfo.launchZ || 280);
      } else {
        this.state = "hitstun";
        this.stateTimer = 0;
        this.stateDuration = hitInfo.hitstun;
        this.vx = hitDir * hitInfo.knockbackX;
        this.vy = 0;
      }

      return true;
    }

    _updateHitstun() {
      if (this.stateTimer >= this.stateDuration) {
        this.state = "idle";
        this.stateTimer = 0;
        this.comboDamageTaken = 0;
        this.isProtected = false;
      }
    }

    _updateAirborne() {
      // 落地逻辑在 _updatePhysics 中处理
    }

    _updateKnockdown() {
      if (this.stateTimer >= NinjaGame.CONFIG.combat.wakeupDuration) {
        this.state = "wakeup";
        this.stateTimer = 0;
        this.stateDuration = 0.25;
        this.invulnTimer = NinjaGame.CONFIG.combat.wakeupInvulnDuration;
        this.comboDamageTaken = 0;
        this.isProtected = false;
        this.bounceCount = 0;
      }
    }

    _updateWakeup() {
      if (this.stateTimer >= this.stateDuration) {
        this.state = "idle";
        this.stateTimer = 0;
      }
    }

    _updatePhysics(dt, game) {
      const phys = NinjaGame.CONFIG.physics;
      const arena = NinjaGame.CONFIG.arena;

      // 水平与纵深位移
      this.x += this.vx * dt;
      this.y += this.vy * dt;

      const activeSkillSpec =
        this.state === "skill1"
          ? this.config.skill1
          : this.state === "skill2"
          ? this.config.skill2
          : null;
      const isControlledDash =
        activeSkillSpec &&
        (activeSkillSpec.type === "dash_strike" ||
          activeSkillSpec.type === "multi_dash" ||
          activeSkillSpec.type === "lightning_charge" ||
          activeSkillSpec.type === "leap_slam");
      if (this.state !== "move" && !isControlledDash) {
        const friction = this.z > 0 ? phys.airFriction : phys.groundFriction;
        const damp = Math.max(0, 1 - friction * dt);
        this.vx *= damp;
        this.vy *= damp;
      }

      // Z 轴重力与弹地（磐岳跃空砸地期间由抛物线自主控制 Z 高度）
      const isLeapArc =
        activeSkillSpec &&
        activeSkillSpec.type === "leap_slam" &&
        this.stateTimer < activeSkillSpec.leapDuration;
      if (!isLeapArc && (this.z > 0 || this.vz > 0)) {
        const gravityMul = this.isProtected ? 1.45 : 1.0;
        this.z += this.vz * dt;
        this.vz -= phys.gravity * gravityMul * dt;

        if (this.z <= 0) {
          this.z = 0;
          if (
            (this.state === "airborne" || this.state === "dead") &&
            Math.abs(this.vz) > phys.bounceVelocityThreshold &&
            this.bounceCount < 1
          ) {
            this.vz = Math.abs(this.vz) * phys.bounceDamping;
            this.bounceCount += 1;
            game.effects.spawnRing(this.x, this.y, 0, 42, "rgba(255,255,255,0.65)", 0.35, 0.2);
          } else {
            this.vz = 0;
            if (this.state === "airborne") {
              this.state = "knockdown";
              this.stateTimer = 0;
              if (this.isProtected) {
                this.invulnTimer = NinjaGame.CONFIG.combat.wakeupInvulnDuration;
              }
            }
          }
        }
      }

      // 场地 X / Y 边界限制（靠墙轻微反弹并严格钳制，防止卡出边界）
      if (this.x < arena.xMin) {
        this.x = arena.xMin;
        if (this.state === "airborne" && this.vx < -140) {
          this.vx = -this.vx * 0.45;
        } else if (this.vx < 0) {
          this.vx = 0;
        }
      } else if (this.x > arena.xMax) {
        this.x = arena.xMax;
        if (this.state === "airborne" && this.vx > 140) {
          this.vx = -this.vx * 0.45;
        } else if (this.vx > 0) {
          this.vx = 0;
        }
      }

      if (this.y < arena.yMin) {
        this.y = arena.yMin;
        if (this.vy < 0) this.vy = 0;
      } else if (this.y > arena.yMax) {
        this.y = arena.yMax;
        if (this.vy > 0) this.vy = 0;
      }
    }

    clampToArena() {
      const arena = NinjaGame.CONFIG.arena;
      if (this.x < arena.xMin) this.x = arena.xMin;
      if (this.x > arena.xMax) this.x = arena.xMax;
      if (this.y < arena.yMin) this.y = arena.yMin;
      if (this.y > arena.yMax) this.y = arena.yMax;
      if (this.z < 0) this.z = 0;
    }

    _buildWorldHitbox(localBox) {
      const centerX = this.x + this.facing * localBox.offsetX;
      return {
        x1: centerX - localBox.width * 0.5,
        x2: centerX + localBox.width * 0.5,
        y: this.y,
        depthY: localBox.depthY,
        minZ: this.z + localBox.minZ,
        maxZ: this.z + localBox.maxZ,
      };
    }

    /**
     * 获取当前激活中的判定框（用于 H 键调试可视化）
     */
    getDebugActiveHitbox() {
      if (this.state === "attack") {
        const step = this.config.normalCombo[this.comboStep];
        if (this.stateTimer >= step.startup && this.stateTimer <= step.activeEnd) {
          return this._buildWorldHitbox(step.hitbox);
        }
      } else if (this.state === "skill1" || this.state === "skill2") {
        const spec = this.config[this.state];
        if (
          spec.hitbox &&
          this.stateTimer >= spec.startup &&
          this.stateTimer <= spec.activeEnd
        ) {
          return this._buildWorldHitbox(spec.hitbox);
        }
      } else if (this.state === "scroll" || this.state === "summon") {
        const spec = this.state === "scroll" ? this.scrollSpec : this.activeSummonSpec;
        if (spec && spec.hitbox && this.stateTimer >= spec.startup && this.stateTimer <= spec.activeEnd) {
          return this._buildWorldHitbox(spec.hitbox);
        }
      }
      return null;
    }

    /**
     * 联机状态序列化（房主打包发送给客机）
     */
    toNetState() {
      return {
        x: Math.round(this.x * 10) / 10,
        y: Math.round(this.y * 10) / 10,
        z: Math.round(this.z * 10) / 10,
        f: this.facing,
        hp: Math.ceil(this.hp),
        ck: this.chakra,
        s1: Math.round(this.skill1Cd * 10) / 10,
        s2: Math.round(this.skill2Cd * 10) / 10,
        sb: Math.round(this.subCd * 10) / 10,
        sc: Math.round(this.scrollCd * 10) / 10,
        sm: Math.round(this.summonCd * 10) / 10,
        smi: this.summonIndex,
        smc: this.summonCharges,
        sa: Math.round(this.superArmorTimer * 10) / 10,
        st: this.state,
        stT: Math.round(this.stateTimer * 100) / 100,
        cs: this.comboStep,
        inv: Math.round(this.invulnTimer * 100) / 100,
        hf: Math.round(this.hitFlashTimer * 100) / 100,
        pr: this.isProtected ? 1 : 0,
        cc: this.comboCount,
      };
    }

    /**
     * 客机端平滑应用房主下发的状态快照
     */
    applyNetState(s) {
      if (!s) return;
      // 距离突变（如替身瞬移/重置）直接对齐，否则平滑插值减少网络抖动感
      const jumpDist = Math.hypot(s.x - this.x, s.y - this.y);
      if (jumpDist > 120) {
        this.x = s.x;
        this.y = s.y;
        this.z = s.z;
      } else {
        this.x += (s.x - this.x) * 0.62;
        this.y += (s.y - this.y) * 0.62;
        this.z += (s.z - this.z) * 0.65;
      }
      this.facing = s.f;
      this.hp = s.hp;
      this.chakra = s.ck;
      this.skill1Cd = s.s1;
      this.skill2Cd = s.s2;
      this.subCd = s.sb;
      this.scrollCd = s.sc || 0;
      this.summonCd = s.sm || 0;
      if (typeof s.smi === "number") this.summonIndex = s.smi;
      this.summonCharges = typeof s.smc === "number" ? s.smc : this.summonCharges;
      this.superArmorTimer = s.sa || 0;
      this.state = s.st;
      this.stateTimer = s.stT;
      this.comboStep = s.cs;
      this.invulnTimer = s.inv;
      this.hitFlashTimer = s.hf;
      this.isProtected = !!s.pr;
      this.comboCount = s.cc;
    }
  }

  NinjaGame.Fighter = Fighter;
})(window);
