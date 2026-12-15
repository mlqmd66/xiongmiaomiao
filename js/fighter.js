(function (global) {
  const StreetArena = (global.StreetArena = global.StreetArena || {});

  class Fighter {
    constructor(
      slot,
      charConfig,
      startX,
      startY,
      startFacing,
      itemId = "emp_tower",
      petIds = ["street_frog", "cyber_hounds", "neon_python"]
    ) {
      this.slot = slot; // "p1" | "p2"
      this.config = charConfig;
      this.startX = startX;
      this.startY = startY;
      this.startFacing = startFacing;
      this.setLoadout(itemId, petIds);
      this.reset();
    }

    setLoadout(itemId, petIds) {
      const cfg = StreetArena.CONFIG;
      this.itemId = cfg.items[itemId] ? itemId : "emp_tower";
      this.itemSpec = cfg.items[this.itemId];

      const defaultOrder = ["street_frog", "cyber_hounds", "neon_python"];
      const rawList = Array.isArray(petIds)
        ? petIds
        : typeof petIds === "string"
        ? [petIds]
        : defaultOrder;
      const validIds = rawList.filter((id) => !!cfg.pets[id]).slice(0, 3);
      for (const fallback of defaultOrder) {
        if (validIds.length >= 3) break;
        if (!validIds.includes(fallback)) validIds.push(fallback);
      }
      this.petIds = validIds;
      this.petQueue = validIds.map((id) => cfg.pets[id]);
      this.petSpec = this.petQueue[0];
    }

    getNextPetSpec() {
      return this.petQueue[this.petIndex] || null;
    }

    reset() {
      const combat = StreetArena.CONFIG.combat;
      this.x = this.startX;
      this.y = this.startY;
      this.z = 0;
      this.vx = 0;
      this.vy = 0;
      this.vz = 0;
      this.facing = this.startFacing; // 1 = 右, -1 = 左

      this.maxHp = this.config.maxHp;
      this.hp = this.maxHp;
      this.energy = combat.initialEnergy;

      this.skill1Cd = 0;
      this.skill2Cd = 0;
      this.escapeCd = 0;
      this.itemCd = 0;
      this.petCd = 0;
      this.petIndex = 0;
      this.activePetSpec = null;
      this.petCharges = this.petQueue ? this.petQueue.length : 3;

      this.state = "idle"; // idle | move | attack | skill1 | skill2 | ultimate | item | pet | hitstun | airborne | knockdown | wakeup | dead
      this.stateTimer = 0;
      this.stateDuration = 0;

      // 普攻与技能内部状态
      this.comboStep = 0;
      this.nextComboStep = 0;
      this.comboChainTimer = 0; // 普攻结束后 0.3 秒内再按普攻可延续下一段，超时重置为 1A
      this.activeAttackId = 0;
      this.currentHitTargets = new Set();
      this.skillFired = false;
      this.skillPhase2Done = false;
      this.skillHitSteps = new Set();
      this.vfxPlayed = false;
      this.ultTriggeredHits = new Set();
      this.afterimageTimer = 0;

      // 一技能派生强化窗口（如苍岚：滑步后 1 秒内普攻突进斩 / 联动加速二技能）
      this.skill1EnhanceTimer = 0;
      this.skill1EnhanceMax = 1.0;
      this.dashDirX = this.startFacing;
      this.dashDirY = 0;
      this.activeFollowUpAttack = null;
      this.activeBackSlash = null;
      this.comboChainTimer = 0;
      this.nextComboStep = 0;
      this.skill1Enhanced = false;
      this.counterTriggered = false;
      this.skill2Enhanced = false;
      this.skill2BurstActive = false;

      // 赤焰 5 秒燃焰强化状态 & 破霸抓取 / 两阶段大招状态
      this.flameBuffTimer = 0;
      this.flameBuffMax = 5.0;
      this.flameParticleTimer = 0;
      this.grabSuccess = false;
      this.grabTime = 0;
      this.grabTarget = null;
      this.grabPunchSteps = new Set();
      this.ultEnhanced = false;
      this.ultGrabbed = false;
      this.ultStage = 0;

      // 影牙专属影标印记：技能或普攻飞行物命中后挂标，按普攻瞬移至背后斩击（算普通攻击）
      this.shadowMarkTimer = 0;
      this.shadowMarkMax = 1.8;
      this.markedByShadowTimer = 0;
      this.activeBackSlash = null;

      // 磐岳一技能：原地招架防御反击 + 5 秒爆体真身模式（跨 Y 轴大剑斩击 3 次）
      this.counterTriggered = false;
      this.burstModeTimer = 0;
      this.burstModeMax = 5.0;
      this.burstParticleTimer = 0;
      this.burstSkill2Charges = 0;
      this.burstSkill2Used = false;
      this.burstSkill2EnergyGranted = false;
      this.skill2BurstActive = false;

      // 受击、保护与无敌/增益状态
      this.invulnTimer = 0;
      this.hitFlashTimer = 0;
      this.hitShakeTimer = 0;
      this.landSquashTimer = 0;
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
      const hb = StreetArena.CONFIG.combat.defaultHurtbox;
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
     * 角色实体碰撞体积参数
     */
    getPushbox() {
      const combat = StreetArena.CONFIG.combat;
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
      const inOmniDash =
        this.state === "skill1" &&
        this.config.skill1 &&
        this.config.skill1.type === "omni_dash_stance" &&
        this.stateTimer <= (this.config.skill1.dashEnd || 0.17);
      return (
        this.invulnTimer > 0 ||
        this.isProtected ||
        inOmniDash ||
        this.state === "ultimate" ||
        this.state === "wakeup" ||
        this.state === "dead"
      );
    }

    canEscape() {
      const escapeCost = StreetArena.CONFIG.combat.escapeEnergyCost || 1;
      return (
        this.escapeCd <= 0 &&
        this.energy >= escapeCost &&
        (this.state === "hitstun" ||
          this.state === "airborne" ||
          this.state === "knockdown")
      );
    }

    gainEnergy(amount) {
      const maxEnergy = StreetArena.CONFIG.combat.maxEnergy;
      this.energy = Math.min(maxEnergy, this.energy + amount);
    }

    registerComboHit() {
      this.comboCount += 1;
      this.comboDisplayTimer = StreetArena.CONFIG.combat.comboTimeout;
    }

    /**
     * 影牙专属：仅技能或普攻飞行物命中对手时挂上紫色影标，开启普攻背后瞬移斩窗口
     */
    applyShadowMark(target, game) {
      if (!this.config.shadowBackSlash || !target || target.state === "dead") return;
      const dur = this.config.shadowMarkDuration || 1.8;
      this.shadowMarkTimer = dur;
      this.shadowMarkMax = dur;
      target.markedByShadowTimer = dur;
      if (game && game.effects) {
        game.effects.spawnRing(target.x, target.y, target.z + 44, 58, "#c084fc", 0.52, 0.28);
        game.effects.spawnFloatingText(target.x, target.y, target.z + 32, "影标!", "#e879f9", 0.96);
      }
    }

    /**
     * 每帧逻辑更新
     */
    update(dt, cmd, opponent, game) {
      this.animTime += dt;

      // 冷却与计时器递减
      if (this.skill1Cd > 0) this.skill1Cd = Math.max(0, this.skill1Cd - dt);
      if (this.skill2Cd > 0) this.skill2Cd = Math.max(0, this.skill2Cd - dt);
      if (this.escapeCd > 0) this.escapeCd = Math.max(0, this.escapeCd - dt);
      if (this.itemCd > 0) this.itemCd = Math.max(0, this.itemCd - dt);
      if (this.petCd > 0) this.petCd = Math.max(0, this.petCd - dt);
      if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
      if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
      if (this.hitShakeTimer > 0) this.hitShakeTimer = Math.max(0, this.hitShakeTimer - dt);
      if (this.landSquashTimer > 0) this.landSquashTimer = Math.max(0, this.landSquashTimer - dt);
      if (this.superArmorTimer > 0) this.superArmorTimer = Math.max(0, this.superArmorTimer - dt);
      if (this.speedBoostTimer > 0) this.speedBoostTimer = Math.max(0, this.speedBoostTimer - dt);
      if (this.skill1EnhanceTimer > 0 && this.state !== "skill1") {
        this.skill1EnhanceTimer = Math.max(0, this.skill1EnhanceTimer - dt);
      }
      if (this.comboChainTimer > 0 && this.state !== "attack") {
        this.comboChainTimer = Math.max(0, this.comboChainTimer - dt);
        if (this.comboChainTimer <= 0) {
          this.nextComboStep = 0;
        }
      }
      if (this.shadowMarkTimer > 0) {
        this.shadowMarkTimer = Math.max(0, this.shadowMarkTimer - dt);
      }
      if (this.markedByShadowTimer > 0) {
        this.markedByShadowTimer = Math.max(0, this.markedByShadowTimer - dt);
      }
      if (this.flameBuffTimer > 0) {
        this.flameBuffTimer = Math.max(0, this.flameBuffTimer - dt);
        // 燃焰强化期间：拳头与全身持续冒出上升像素火焰火花
        this.flameParticleTimer -= dt;
        if (this.flameParticleTimer <= 0 && game && game.effects) {
          this.flameParticleTimer = 0.045;
          const colors = ["#ff4500", "#f97316", "#facc15", "#fff8d6"];
          for (let k = 0; k < 2; k++) {
            game.effects.particles.push({
              x: this.x + (Math.random() - 0.5) * 30 + (k === 0 ? this.facing * 14 : 0),
              y: this.y + (Math.random() - 0.5) * 10,
              z: this.z + 24 + Math.random() * 52,
              vx: (Math.random() - 0.5) * 35,
              vy: (Math.random() - 0.5) * 12,
              vz: 110 + Math.random() * 90,
              size: 3 + Math.random() * 3.5,
              color: colors[Math.floor(Math.random() * colors.length)],
              life: 0.22 + Math.random() * 0.14,
              maxLife: 0.36,
              gravity: -80,
            });
          }
        }
      }
      if (this.burstModeTimer > 0) {
        this.burstModeTimer = Math.max(0, this.burstModeTimer - dt);
        // 磐岳爆体真身期间：全身持续冒出金绿色上升光粒
        this.burstParticleTimer -= dt;
        if (this.burstParticleTimer <= 0 && game && game.effects) {
          this.burstParticleTimer = 0.045;
          const colors = ["#4ade80", "#facc15", "#fef08a", "#86efac"];
          for (let k = 0; k < 2; k++) {
            game.effects.particles.push({
              x: this.x + (Math.random() - 0.5) * 44,
              y: this.y + (Math.random() - 0.5) * 14,
              z: this.z + 10 + Math.random() * 84,
              vx: (Math.random() - 0.5) * 32,
              vy: (Math.random() - 0.5) * 10,
              vz: 120 + Math.random() * 100,
              size: 3 + Math.random() * 4,
              color: colors[Math.floor(Math.random() * colors.length)],
              life: 0.24 + Math.random() * 0.16,
              maxLife: 0.4,
              gravity: -90,
            });
          }
        }
        // 5 秒爆体结束：清空剩余跨 Y 轴次数，若已使用过则进入常规二技能冷却
        if (this.burstModeTimer <= 0) {
          if (this.burstSkill2Used && this.config.skill2) {
            this.skill2Cd = Math.max(this.skill2Cd, this.config.skill2.cooldown);
          }
          this.burstSkill2Charges = 0;
          this.burstSkill2Used = false;
          this.burstSkill2EnergyGranted = false;
        }
      }

      if (this.comboDisplayTimer > 0) {
        this.comboDisplayTimer -= dt;
        if (this.comboDisplayTimer <= 0) {
          this.comboCount = 0;
        }
      }

      // 训练场模式：自动回满能量豆与快速缩减CD
      if (game.mode === "training" && this.slot === "p1") {
        this.energy = StreetArena.CONFIG.combat.maxEnergy;
        this.skill1Cd = Math.min(this.skill1Cd, 1.2);
        this.skill2Cd = Math.min(this.skill2Cd, 1.2);
        this.escapeCd = Math.min(this.escapeCd, 2.0);
        this.itemCd = Math.min(this.itemCd, 1.5);
        this.petCd = Math.min(this.petCd, 1.5);
        if (this.petIndex >= this.petQueue.length && this.state !== "pet") {
          this.petIndex = 0;
          this.petCharges = this.petQueue.length;
        }
      }

      if (this.state === "dead") {
        this._updatePhysics(dt, game);
        return;
      }

      // 优先检查脱身（受击时消耗 1 颗能量豆瞬间脱身反打）
      if (cmd.escape && this.canEscape()) {
        this._performEscape(opponent, game);
        return;
      }

      // 燃焰强化期间普攻动作提速 28%（更干脆凶猛）
      const stateDt = this.state === "attack" && this.flameBuffTimer > 0 ? dt * 1.28 : dt;
      this.stateTimer += stateDt;

      switch (this.state) {
        case "idle":
        case "move":
          this._updateFreeState(dt, cmd, opponent, game);
          break;
        case "attack":
          this._updateNormalAttack(dt, cmd, opponent, game);
          break;
        case "skill1":
          this._updateSkill(dt, this.config.skill1, "skill1", opponent, game, cmd);
          break;
        case "skill2":
          this._updateSkill(dt, this.config.skill2, "skill2", opponent, game, cmd);
          break;
        case "ultimate":
          this._updateUltimate(dt, opponent, game);
          break;
        case "item":
          this._updateSpecialCast(dt, this.itemSpec, "item", opponent, game);
          break;
        case "pet":
          this._updateSpecialCast(dt, this.activePetSpec || this.petQueue[0], "pet", opponent, game);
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
      // 技能与终极大招输入判定（高优先级，完全按玩家摇杆/按键方向施放，不强制锁敌转向）
      if (cmd.ultimate && this.energy >= this.config.ultimate.energyCost) {
        cmd.consume("ultimate");
        this._startUltimate(opponent, game, cmd);
        return;
      }
      if (cmd.pet && this.petCd <= 0 && this.petCharges > 0) {
        cmd.consume("pet");
        this._startSpecialCast("pet", game, cmd);
        return;
      }
      if (cmd.item && this.itemCd <= 0) {
        cmd.consume("item");
        this._startSpecialCast("item", game, cmd);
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
        const startStep = this.comboChainTimer > 0 ? this.nextComboStep : 0;
        this.comboChainTimer = 0;
        this.nextComboStep = 0;
        this._startNormalAttack(startStep, opponent, cmd, game);
        return;
      }

      // X / Y 轴自由移动
      let mx = cmd.moveX;
      let my = cmd.moveY;
      if (mx !== 0 && my !== 0) {
        mx *= 0.78;
        my *= 0.78;
      }

      const speedMul =
        (this.speedBoostTimer > 0 ? 1.25 : 1.0) *
        (this.flameBuffTimer > 0 ? 1.2 : 1.0);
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

    _startNormalAttack(stepIndex, opponent, cmd, game) {
      // 1. 影牙专属：技能或普攻飞行物命中挂上影标后，按下普攻直接瞬移到对手背后斩击（算普通攻击！）
      if (
        this.shadowMarkTimer > 0 &&
        this.config.shadowBackSlash &&
        opponent &&
        opponent.state !== "dead"
      ) {
        const bs = this.config.shadowBackSlash;
        const oldX = this.x;
        const oldY = this.y;
        const arena = StreetArena.CONFIG.arena;

        this.shadowMarkTimer = 0;
        opponent.markedByShadowTimer = 0;
        this.activeFollowUpAttack = null;
        this.activeBackSlash = bs;

        // 瞬移至对手正背后并朝向对手（严格钳制在场地边界内，不穿墙不卡边）
        const behindOffset = -opponent.facing * 54;
        let destX = opponent.x + behindOffset;
        if (destX < arena.xMin || destX > arena.xMax) {
          destX = Math.max(arena.xMin, Math.min(arena.xMax, opponent.x - opponent.facing * 24));
        }
        this.x = destX;
        this.y = opponent.y;
        this.z = Math.min(opponent.z, 24);
        this.clampToArena();
        this.facing = opponent.x >= this.x ? 1 : -1;
        if (Math.abs(opponent.x - this.x) < 4) {
          this.facing = opponent.facing;
        }

        // 算作普通攻击（state = "attack"，斩击后保留当前连段进度，可顺畅续接下一段普攻或技能）
        this.state = "attack";
        this.comboStep = Math.max(0, Math.min(stepIndex - 1, this.config.normalCombo.length - 2));
        this.stateTimer = 0;
        this.stateDuration = bs.duration;
        this.currentHitTargets.clear();
        this.vfxPlayed = false;
        this.afterimageTimer = 0;
        this.vx = this.facing * bs.moveX;
        this.vy = 0;

        if (game) {
          game.effects.spawnSmoke(oldX, oldY, 0, 12);
          game.effects.spawnSmoke(this.x, this.y, this.z, 12);
          game.effects.spawnAfterimage(
            { x: this.x, y: this.y, z: this.z, facing: this.facing },
            bs.vfx.color,
            { cloneSlash: true, fromX: oldX, fromY: oldY, weaponAngle: 0.25, life: 0.26 }
          );
          game.effects.spawnRing(this.x, this.y, this.z + 24, 64, bs.vfx.color, 0.45, 0.24);
          game.effects.spawnFloatingText(this.x, this.y, this.z + 26, bs.name + "!", "#f3e8ff", 1.0);
          if (game.audio && !game.onCover) {
            game.audio.playSwing(true);
          }
        }
        return;
      }

      // 2. 若处于一技能强化高亮窗口内（例如苍岚疾风步后 1 秒），点击普攻直接触发向人物方向突进斩！
      const followUp =
        stepIndex === 0 &&
        this.skill1EnhanceTimer > 0 &&
        this.config.skill1 &&
        this.config.skill1.followUpAttack
          ? this.config.skill1.followUpAttack
          : null;

      // 按玩家当前推的方向转向（不推方向则保持角色原本朝向，不强制锁定对手）
      this._applyInputFacing(cmd);
      this.state = "attack";
      this.comboStep = stepIndex;
      this.stateTimer = 0;
      this.currentHitTargets.clear();
      this.vfxPlayed = false;
      this.swingAudioPlayed = false;
      this.afterimageTimer = 0;
      this.vy = 0;

      if (followUp) {
        this.skill1EnhanceTimer = 0;
        this.activeBackSlash = null;
        this.activeFollowUpAttack = followUp;
        this.stateDuration = followUp.duration;
        this.vx = this.facing * followUp.dashSpeedX;
        if (game) {
          game.effects.spawnRing(this.x, this.y, 12, 68, followUp.vfx.color, 0.44, 0.22);
          game.effects.spawnAfterimage(this, followUp.vfx.color);
          game.effects.spawnFloatingText(
            this.x,
            this.y,
            this.z + 28,
            followUp.name + "!",
            followUp.vfx.accentColor || "#fff8e6",
            1.02
          );
          if (game.audio && !game.onCover) {
            game.audio.playSwing(true);
          }
        }
        return;
      }

      this.activeFollowUpAttack = null;
      this.activeBackSlash = null;
      const step = this.config.normalCombo[stepIndex];
      this.stateDuration = step.duration;
      // 前摇先小步蓄劲，真正挥出到达命中前再爆发位移（更有“引拍 -> 挥出 -> 出伤”过程）
      this.vx = this.facing * (step.slideSpeedX ? step.moveX * 0.45 : step.moveX * 0.55);

      // 角色差异化普攻特效：短暂霸体（如磐岳 3A）/ 瞬影切入（如影牙 4A）
      if (game && step.armorDuration) {
        this.superArmorTimer = Math.max(this.superArmorTimer, step.armorDuration);
        game.effects.spawnRing(this.x, this.y, 14, 62, "#f59e0b", 0.42, 0.24);
      }
      if (game && step.blinkX) {
        game.effects.spawnSmoke(this.x, this.y, 0, 10);
        game.effects.spawnAfterimage(this, this.config.colors.primary);
        this.x += this.facing * step.blinkX;
        this.clampToArena();
        game.effects.spawnSmoke(this.x, this.y, 0, 10);
      }
    }

    _updateNormalAttack(dt, cmd, opponent, game) {
      const step = this.activeBackSlash || this.activeFollowUpAttack || this.config.normalCombo[this.comboStep];
      const isFollowUp = !!this.activeFollowUpAttack;
      const isBackSlash = !!this.activeBackSlash;

      // 一技能派生「疾风突斩」：2帧低身蓄势 -> 高速突进劈斩 -> 末尾急刹定势
      if (isFollowUp) {
        const dashStart = step.dashStart || 0;
        if (this.stateTimer < dashStart) {
          this.vx *= 0.35;
        } else if (this.stateTimer <= (step.dashEnd || 0.19)) {
          this.vx = this.facing * step.dashSpeedX;
          this.afterimageTimer -= dt;
          if (this.afterimageTimer <= 0) {
            this.afterimageTimer = 0.032;
            game.effects.spawnAfterimage(this, step.vfx.color);
          }
        } else {
          this.vx *= 0.45;
        }
      } else if (step.slideSpeedX) {
        // 滑铲普攻（如苍岚 4A）：前摇下蹲起势 -> 滑出过程 -> 命中对手或接近贴身时立即收势防穿身
        const relX = opponent ? (opponent.x - this.x) * this.facing : 999;
        const nearFront = opponent && Math.abs(opponent.y - this.y) < 48 && relX > -10 && relX < 44;
        if (this.currentHitTargets.size > 0) {
          this.vx *= 0.42;
        } else if (this.stateTimer >= 0.035 && this.stateTimer <= (step.slideEnd || 0.185)) {
          this.vx = nearFront ? this.facing * Math.min(step.slideSpeedX * 0.28, 120) : this.facing * step.slideSpeedX;
        } else if (this.stateTimer > (step.slideEnd || 0.185)) {
          this.vx *= 0.52;
        }
      }

      // 挥出过程（蓄力到一半开始发力前冲 + 播放破风音效，紧接着才到 startup 命中出伤）
      if (!isFollowUp && !isBackSlash && !this.swingAudioPlayed && this.stateTimer >= step.startup * 0.52) {
        this.swingAudioPlayed = true;
        if (!step.slideSpeedX && step.moveX) {
          // 贴脸连段防穿身：对手已在正前方 46px 内时大幅抑制前冲，避免穿过对手导致最后一 A 错位
          const relX = opponent ? (opponent.x - this.x) * this.facing : 999;
          const tooClose = opponent && Math.abs(opponent.y - this.y) < 48 && relX > -16 && relX < 46;
          this.vx = this.facing * (tooClose ? Math.min(step.moveX, 45) : step.moveX);
        }
        if (game && game.audio && !game.onCover) {
          const swingTier =
            typeof step.hitTier === "number"
              ? step.hitTier
              : this.comboStep >= this.config.normalCombo.length - 1 || step.damage >= 24
              ? 2
              : this.comboStep >= 1
              ? 1
              : 0;
          game.audio.playSwing(swingTier);
        }
      }

      // 攻击判定帧开始时播放斩击弧光 + 差异化冲击环 / 派生小飞行道具
      const isBurstSword = this.burstModeTimer > 0 && !isFollowUp && !isBackSlash;
      if (!this.vfxPlayed && this.stateTimer >= step.startup) {
        this.vfxPlayed = true;
        game.effects.spawnSlash(
          this.x + this.facing * (isFollowUp ? 56 : isBurstSword ? 68 : 42),
          this.y,
          this.z + 52,
          this.facing,
          isBurstSword ? Math.round(step.vfx.radius * 1.45) : step.vfx.radius,
          isBurstSword ? "#fef08a" : step.vfx.color,
          isBurstSword ? "heavySlash" : step.vfx.type
        );
        if (isBurstSword) {
          game.effects.spawnSlash(
            this.x + this.facing * 52,
            this.y,
            this.z + 48,
            this.facing,
            Math.round(step.vfx.radius * 1.2),
            "#4ade80",
            "slash"
          );
        }
        if (isFollowUp || isBackSlash) {
          game.effects.spawnSlash(
            this.x + this.facing * (isBackSlash ? 24 : 44),
            this.y,
            this.z + 48,
            isBackSlash ? -this.facing : this.facing,
            step.vfx.radius * 0.78,
            step.vfx.accentColor || "#fff8e6",
            isBackSlash ? "upperSlash" : "slash"
          );
        }
        if (step.ringVfx) {
          game.effects.spawnRing(
            this.x + this.facing * 32,
            this.y,
            10,
            step.ringVfx.radius,
            step.ringVfx.color,
            0.42,
            0.28
          );
          if (step.armorDuration) {
            game.effects.addShake(step.shake * 0.5, 0.14);
          }
        }
        if (step.projectile) {
          const proj = new StreetArena.Projectile(this, step.projectile, 0);
          game.projectiles.push(proj);
        }
      }

      // 滑步/瞬袭普攻段生成速度残影
      if (!isFollowUp && step.afterimage && this.stateTimer >= step.startup && this.stateTimer <= step.activeEnd) {
        this.afterimageTimer -= dt;
        if (this.afterimageTimer <= 0) {
          this.afterimageTimer = 0.045;
          game.effects.spawnAfterimage(this, this.config.colors.primary);
        }
      }

      // 判定窗口：检测命中（所有普攻显式按攻击者朝向击退，杜绝贴身或穿身把对手反打到身后）
      if (this.stateTimer >= step.startup && this.stateTimer <= step.activeEnd) {
        const hitbox = this._buildWorldHitbox(this._getNormalAttackHitbox(step));
        const landed = game.checkMeleeHit(this, opponent, hitbox, {
          damage: step.damage,
          hitstun: step.hitstun,
          knockbackX: step.knockbackX,
          launchZ: step.launchZ,
          hitstop: step.hitstop,
          shake: step.shake,
          hitTier: step.hitTier,
          hitDir: this.facing,
          sweepGround: step.sweepGround,
          energyGain: isFollowUp ? step.energyGainOnHit || 0 : 0,
          sparkColor: isBurstSword ? "#fef08a" : step.vfx.color,
        });
        // 墙角防穿身经典格斗机制（Corner Pushback）：对手已贴墙时，普攻命中反推攻击者微撤，避免重击撞墙反越过头顶
        if (landed && opponent) {
          const arena = StreetArena.CONFIG.arena;
          const pinnedAtWall =
            (this.facing > 0 && opponent.x >= arena.xMax - 42) ||
            (this.facing < 0 && opponent.x <= arena.xMin + 42);
          if (pinnedAtWall) {
            this.vx = -this.facing * Math.min(340, Math.max(185, (step.knockbackX || 140) * 0.92));
          }
          // 终结段（如 5A）若在极近身命中，把对手轻校回正前方打击点再向前击飞，确保视觉与方向 100% 稳定
          if (step.keepInFront) {
            const relX = (opponent.x - this.x) * this.facing;
            if (relX < 44) {
              opponent.x = this.x + this.facing * 44;
              opponent.clampToArena();
            }
          }
        }
      }

      // 可取消窗口：接下一段普攻，或者用技能/大招取消普攻后摇（支持拉方向反向出招/拉扯）
      if (this.stateTimer >= step.cancelFrom) {
        if (cmd.ultimate && this.energy >= this.config.ultimate.energyCost) {
          cmd.consume("ultimate");
          this.activeFollowUpAttack = null;
          this._startUltimate(opponent, game, cmd);
          return;
        }
        if (cmd.pet && this.petCd <= 0 && this.petCharges > 0) {
          cmd.consume("pet");
          this.activeFollowUpAttack = null;
          this._startSpecialCast("pet", game, cmd);
          return;
        }
        if (cmd.item && this.itemCd <= 0) {
          cmd.consume("item");
          this.activeFollowUpAttack = null;
          this._startSpecialCast("item", game, cmd);
          return;
        }
        if (cmd.skill1 && this.skill1Cd <= 0) {
          cmd.consume("skill1");
          this.activeFollowUpAttack = null;
          this._startSkill("skill1", opponent, game, cmd);
          return;
        }
        if (cmd.skill2 && this.skill2Cd <= 0) {
          cmd.consume("skill2");
          this.activeFollowUpAttack = null;
          this._startSkill("skill2", opponent, game, cmd);
          return;
        }
        if (cmd.attack && (this.comboStep < this.config.normalCombo.length - 1 || this.shadowMarkTimer > 0)) {
          cmd.consume("attack");
          this.activeFollowUpAttack = null;
          this.activeBackSlash = null;
          this._startNormalAttack(this.comboStep + 1, opponent, cmd, game);
          return;
        }
      }

      if (this.stateTimer >= this.stateDuration) {
        const wasSpecialAttack = !!(this.activeFollowUpAttack || this.activeBackSlash);
        const hasNextStep = !wasSpecialAttack && this.comboStep < this.config.normalCombo.length - 1;
        this.activeFollowUpAttack = null;
        this.activeBackSlash = null;
        if (hasNextStep) {
          this.nextComboStep = this.comboStep + 1;
          this.comboChainTimer = 0.3;
        } else {
          this.nextComboStep = 0;
          this.comboChainTimer = 0;
        }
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
      this.comboChainTimer = 0;
      this.nextComboStep = 0;
      this.activeFollowUpAttack = null;
      this.activeBackSlash = null;
      this.currentHitTargets.clear();
      this.skillFired = false;
      this.skillPhase2Done = false;
      this.skillHitSteps.clear();
      this.vfxPlayed = false;
      this.afterimageTimer = 0;
      this.vx = 0;
      this.vy = 0;

      // 检查是否触发「一技能高亮窗口 → 联动强化二技能」「燃焰 5 秒强化 → 一技能提速加强」或「磐岳爆体真身 → 3 次跨 Y 轴斩击」
      let isLinkedSkill2 = false;
      let isFlameSkill1 = false;
      let isBurstSkill2 = false;
      if (skillKey === "skill2" && this.burstModeTimer > 0 && this.burstSkill2Charges > 0 && spec.burstSlash) {
        isBurstSkill2 = true;
        this.skill2BurstActive = true;
        this.skill2Enhanced = false;
        this.burstSkill2Charges -= 1;
        this.burstSkill2Used = true;
        this.stateDuration = spec.burstSlash.duration;
        // 按当前摇杆/方向键位移（Y 轴位移 1 个身位约 52px，到达后沿 X 轴直线重斩）
        const mx = cmd ? cmd.moveX : 0;
        const my = cmd ? cmd.moveY : 0;
        const mag = Math.hypot(mx, my);
        if (mag > 0.12) {
          this.dashDirX = Math.abs(mx) > 0.12 ? Math.max(-1, Math.min(1, mx * 1.42)) : 0;
          this.dashDirY = Math.abs(my) > 0.12 ? Math.max(-1, Math.min(1, my * 1.42)) : 0;
          if (Math.abs(mx) > 0.12) {
            this.facing = mx > 0 ? 1 : -1;
          }
        } else {
          this.dashDirX = this.facing;
          this.dashDirY = 0;
        }
        game.effects.spawnRing(this.x, this.y, 18, 92, "#fef08a", 0.46, 0.26);
        game.effects.spawnRing(this.x, this.y, 34, 68, "#4ade80", 0.44, 0.22);
        game.effects.spawnAfterimage(this, "#fef08a");
      } else if (skillKey === "skill2" && this.skill1EnhanceTimer > 0 && spec.enhancedProjectile) {
        isLinkedSkill2 = true;
        this.skill2Enhanced = true;
        this.skill2BurstActive = false;
        this.skill1EnhanceTimer = 0;
        this.stateDuration = spec.enhancedDuration || spec.duration;
        game.effects.spawnRing(this.x, this.y, 16, 76, "#ffe99e", 0.46, 0.26);
        game.effects.spawnRing(this.x, this.y, 26, 56, "#38bdf8", 0.44, 0.22);
      } else if (skillKey === "skill2") {
        this.skill2Enhanced = false;
        this.skill2BurstActive = false;
      }
      if (skillKey === "skill1" && spec.type === "ground_shatter_punch" && this.flameBuffTimer > 0) {
        isFlameSkill1 = true;
        this.skill1Enhanced = true;
        this.stateDuration = spec.enhancedDuration || spec.duration;
        game.effects.spawnRing(this.x, this.y, 14, 72, "#facc15", 0.44, 0.22);
      } else if (skillKey === "skill1") {
        this.skill1Enhanced = false;
      }

      if (spec.type === "counter_stance") {
        this.counterTriggered = false;
        this.vx = 0;
        this.vy = 0;
        game.effects.spawnRing(this.x, this.y, 16, 72, spec.vfx.color, 0.44, 0.28);
      } else if (spec.type === "greatblade_dash") {
        if (!isBurstSkill2) {
          // 磐岳二技能：凭空幻化巨型能量大刀，准备高速突进斩击
          this.dashDirY = cmd ? Math.max(-1, Math.min(1, cmd.moveY || 0)) : 0;
          game.effects.spawnRing(this.x + this.facing * 12, this.y, 44, 68, spec.vfx.trailColor, 0.44, 0.24);
          game.effects.spawnHitSparks(this.x + this.facing * 18, this.y, 56, spec.vfx.color, 12, this.facing);
        }
      } else if (spec.type === "grab_flame_combo") {
        this.grabSuccess = false;
        this.grabTime = 0;
        this.grabTarget = null;
        this.grabPunchSteps.clear();
      } else if (spec.type === "omni_dash_stance") {
        // 苍岚一技能：向任意输入方向位移一小段，并开启 1 秒普攻突斩/强化二技能高亮窗口
        const mx = cmd ? cmd.moveX : 0;
        const my = cmd ? cmd.moveY : 0;
        const mag = Math.hypot(mx, my);
        if (mag > 0.12) {
          this.dashDirX = mx / mag;
          this.dashDirY = my / mag;
          if (Math.abs(mx) > 0.12) {
            this.facing = mx > 0 ? 1 : -1;
          }
        } else {
          this.dashDirX = this.facing;
          this.dashDirY = 0;
        }
        this.skill1EnhanceTimer = spec.buffDuration || 1.0;
        this.skill1EnhanceMax = this.skill1EnhanceTimer;
        game.effects.spawnRing(this.x, this.y, 8, 56, spec.vfx.color, 0.36, 0.22);
        game.effects.spawnAfterimage(this, spec.vfx.trailColor);
      } else if (spec.type === "lightning_charge") {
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
      } else if (isBurstSkill2) {
        this.skill2Cd = this.burstSkill2Charges > 0 ? 0.08 : spec.cooldown;
      } else {
        this.skill2Cd = spec.cooldown;
      }

      // 技能前摇起手蓄力闪光 + 音效反馈（让起手更清晰有力量感）
      const fxColor =
        isBurstSkill2 || isLinkedSkill2 || isFlameSkill1
          ? "#ffe99e"
          : (spec.vfx && spec.vfx.color) || (spec.projectile && spec.projectile.color) || this.config.colors.primary;
      game.effects.spawnImpactFlash(this.x + this.facing * 14, this.y, this.z + 52, fxColor, isBurstSkill2 || isLinkedSkill2 || isFlameSkill1);
      if (game.audio && !game.onCover) {
        game.audio.playSkillCast();
      }

      const burstLabel = isBurstSkill2
        ? (this.burstSkill2Charges > 0 ? `跨Y瞬斩! (余${this.burstSkill2Charges})` : "跨Y瞬斩·终!")
        : null;
      game.effects.spawnFloatingText(
        this.x,
        this.y,
        this.z + 20,
        burstLabel || (isLinkedSkill2 ? "疾风联动·极速气旋!" : isFlameSkill1 ? "燃焰强化·炎狱碎地!" : spec.shortName),
        isBurstSkill2 || isLinkedSkill2 || isFlameSkill1 ? "#ffe99e" : this.config.colors.accent,
        isBurstSkill2 || isLinkedSkill2 || isFlameSkill1 ? 1.08 : 0.95
      );
    }

    _updateSkill(dt, spec, skillKey, opponent, game, cmd) {
      if (spec.type === "counter_stance") {
        // 磐岳一技能：原地招架防御 1 秒，期间受到攻击立刻触发前方超大区域霸体反击！
        this.vx = 0;
        this.vy = 0;
        if (!this.counterTriggered) {
          // 招架期间按普攻可立刻结束招架并转为普通攻击
          if (cmd && cmd.attack && this.stateTimer >= 0.05) {
            cmd.consume("attack");
            this.counterTriggered = false;
            this._startNormalAttack(0, opponent, cmd, game);
            return;
          }
          this.afterimageTimer -= dt;
          if (this.afterimageTimer <= 0) {
            this.afterimageTimer = 0.45;
            game.effects.spawnRing(this.x, this.y, 20, 62, spec.vfx.color, 0.42, 0.24);
          }
        } else {
          const arena = StreetArena.CONFIG.arena;
          if (!this.vfxPlayed && this.stateTimer >= spec.counterStartup) {
            this.vfxPlayed = true;
            const offsets = spec.counterPillarOffsets || [75, 165, 255];
            for (const ox of offsets) {
              const px = Math.max(arena.xMin, Math.min(arena.xMax, this.x + this.facing * ox));
              game.effects.spawnGroundCrack(px, this.y, true);
              game.effects.spawnRockPillar(px, this.y, spec.vfx.color);
            }
            const cx = Math.max(arena.xMin, Math.min(arena.xMax, this.x + this.facing * 155));
            game.effects.spawnSlash(cx, this.y, 58, this.facing, 138, spec.vfx.color, "heavySlash");
            game.effects.spawnSlash(cx - this.facing * 24, this.y, 52, this.facing, 112, spec.vfx.trailColor, "upperSlash");
            game.effects.spawnRing(cx, this.y, 22, 185, spec.vfx.color, 0.45, 0.36);
            game.effects.spawnRing(cx, this.y, 38, 135, spec.vfx.trailColor, 0.45, 0.3);
            game.effects.spawnImpactFlash(cx, this.y, 56, spec.vfx.trailColor, true);
            game.effects.spawnHitSparks(cx, this.y, 52, spec.vfx.color, 28, this.facing);
            game.effects.addShake(spec.shake, 0.26);
            if (game.audio && !game.onCover) game.audio.playUltimateBoom();
          }
          if (this.stateTimer >= spec.counterStartup && this.stateTimer <= spec.counterActiveEnd) {
            const hb = this._buildWorldHitbox(spec.counterHitbox);
            game.checkMeleeHit(this, opponent, hb, {
              damage: spec.damage,
              hitstun: spec.hitstun,
              knockbackX: spec.knockbackX,
              launchZ: spec.launchZ,
              hitstop: spec.hitstop,
              shake: spec.shake,
              sweepGround: spec.sweepGround,
              energyGain: spec.energyGainOnHit,
              sparkColor: spec.vfx.trailColor,
            });
          }
        }
      } else if (spec.type === "ground_shatter_punch") {
        // 赤焰一技能：重拳轰碎前方一段距离地面（燃焰强化期间提速、范围加长、伤害加强）
        const enhanced = this.skill1Enhanced;
        const startup = enhanced ? spec.enhancedStartup : spec.startup;
        const activeEnd = enhanced ? spec.enhancedActiveEnd : spec.activeEnd;
        const arena = StreetArena.CONFIG.arena;
        this.vx *= 0.72;

        if (!this.vfxPlayed && this.stateTimer >= startup) {
          this.vfxPlayed = true;
          const offsets = enhanced ? spec.enhancedCrackOffsets : spec.crackOffsets;
          for (let i = 0; i < offsets.length; i++) {
            const px = Math.max(arena.xMin, Math.min(arena.xMax, this.x + this.facing * offsets[i]));
            game.effects.spawnGroundCrack(px, this.y, enhanced);
            game.effects.spawnRockPillar(px, this.y, enhanced ? "#facc15" : spec.vfx.color);
          }
          game.effects.spawnRing(this.x + this.facing * 42, this.y, 6, enhanced ? 115 : 88, spec.vfx.color, 0.42, 0.3);
          game.effects.spawnImpactFlash(this.x + this.facing * 48, this.y, 14, "#fef08a", true);
          game.effects.addShake(enhanced ? spec.shake + 4 : spec.shake, 0.22);
          game.hitstopTimer = Math.max(game.hitstopTimer, enhanced ? 0.042 : 0.032);
          if (game.audio && !game.onCover) game.audio.playHit(2);
        }

        if (this.stateTimer >= startup && this.stateTimer <= activeEnd) {
          const hb = this._buildWorldHitbox(enhanced ? spec.enhancedHitbox : spec.hitbox);
          game.checkMeleeHit(this, opponent, hb, {
            damage: enhanced ? spec.enhancedDamage : spec.damage,
            hitstun: spec.hitstun,
            knockbackX: spec.knockbackX,
            launchZ: enhanced ? spec.enhancedLaunchZ : spec.launchZ,
            hitstop: spec.hitstop,
            shake: enhanced ? spec.shake + 3 : spec.shake,
            sweepGround: spec.sweepGround,
            energyGain: spec.energyGainOnHit,
            sparkColor: enhanced ? "#fef08a" : spec.vfx.color,
          });
        }
      } else if (spec.type === "grab_flame_combo") {
        // 赤焰二技能：前冲破霸抓取敌人 -> 立刻强化本体 5 秒 + 连续打出三拳！
        if (!this.grabSuccess) {
          if (this.stateTimer >= spec.grabStart && this.stateTimer <= spec.grabEnd) {
            this.vx = this.facing * spec.dashSpeedX;
            this.afterimageTimer -= dt;
            if (this.afterimageTimer <= 0) {
              this.afterimageTimer = 0.04;
              game.effects.spawnAfterimage(this, spec.vfx.color);
            }
            const grabBox = this._buildWorldHitbox(spec.grabHitbox);
            const canGrab = !opponent.isInvulnerable();
            const oppBox = opponent.getHurtbox();
            const hitOverlap =
              canGrab &&
              grabBox.x1 <= oppBox.x2 &&
              grabBox.x2 >= oppBox.x1 &&
              Math.abs(grabBox.y - oppBox.y) <= grabBox.depthY + oppBox.depthY &&
              grabBox.minZ <= oppBox.maxZ &&
              grabBox.maxZ >= oppBox.minZ;
            if (hitOverlap) {
              this.grabSuccess = true;
              this.grabTime = this.stateTimer;
              this.grabTarget = opponent;
              this.stateDuration = this.grabTime + (spec.comboPostDuration || 0.76);
              this.vx = 0;
              this.vy = 0;

              // 破霸体抓取！
              const brokeArmor = opponent.superArmorTimer > 0;
              opponent.superArmorTimer = 0;
              opponent.activeFollowUpAttack = null;
              opponent.x = this.x + this.facing * 64;
              opponent.y = this.y;
              opponent.z = 0;
              opponent.vx = 0;
              opponent.vy = 0;
              opponent.vz = 0;
              opponent.clampToArena();
              opponent.facing = -this.facing;
              opponent.state = "hitstun";
              opponent.stateTimer = 0;
              opponent.stateDuration = 0.74;
              opponent.hitFlashTimer = 0.14;

              // 强化本体 5 秒：拳头与全身冒火、移速+20%、普攻/技能/大招提速加强！
              this.flameBuffTimer = spec.buffDuration || 5.0;
              this.flameBuffMax = this.flameBuffTimer;

              game.effects.spawnRing(this.x, this.y, 18, 92, "#f97316", 0.45, 0.34);
              game.effects.spawnRing(this.x, this.y, 34, 72, "#fef08a", 0.45, 0.28);
              game.effects.spawnImpactFlash(opponent.x, opponent.y, 50, "#fef08a", true);
              game.effects.spawnHitSparks(opponent.x, opponent.y, 48, "#f97316", 18, this.facing);
              game.effects.addShake(9, 0.18);
              game.hitstopTimer = Math.max(game.hitstopTimer, 0.072);
              if (game.audio && !game.onCover) game.audio.playHit(2);
              game.effects.spawnFloatingText(
                this.x,
                this.y,
                this.z + 34,
                brokeArmor ? "破霸抓取·烈焰强化!" : "烈焰强化 5s!",
                "#fef08a",
                1.08
              );
            }
          } else {
            this.vx *= 0.72;
          }
        } else {
          // 抓取成功：若对手未交脱身瞬移走，则稳稳控在前方按抓中后的相对节奏连续轰出三记烈焰重拳
          this.vx = 0;
          const grabElapsed = this.stateTimer - (this.grabTime || 0);
          const lastPunchDelay = spec.punches[spec.punches.length - 1].delay;
          const stillHeld =
            this.grabTarget &&
            Math.abs(this.grabTarget.x - this.x) < 130 &&
            (this.grabTarget.state === "hitstun" || this.grabTarget.state === "airborne");
          if (stillHeld && grabElapsed < lastPunchDelay) {
            this.grabTarget.x = this.x + this.facing * 64;
            this.grabTarget.y = this.y;
            this.grabTarget.z = Math.min(this.grabTarget.z, 10);
            this.grabTarget.vx = 0;
            this.grabTarget.clampToArena();
          }

          for (let i = 0; i < spec.punches.length; i++) {
            const punch = spec.punches[i];
            if (!this.grabPunchSteps.has(i) && grabElapsed >= punch.delay) {
              this.grabPunchSteps.add(i);
              this.currentHitTargets.clear();
              const px = this.x + this.facing * 56;
              game.effects.spawnSlash(
                px,
                this.y,
                this.z + 52,
                this.facing,
                punch.heavy ? 98 : 74,
                punch.heavy ? "#fef08a" : "#f97316",
                punch.heavy ? "heavySlash" : i === 1 ? "upperSlash" : "slash"
              );
              game.effects.spawnRing(px, this.y, 16, punch.heavy ? 96 : 62, "#f97316", 0.44, 0.24);
              const hb = this._buildWorldHitbox({ offsetX: 60, width: 128, depthY: 54, minZ: -10, maxZ: 145 });
              const hit = game.checkMeleeHit(this, opponent, hb, {
                damage: punch.damage,
                hitstun: spec.hitstun,
                knockbackX: punch.knockbackX,
                launchZ: punch.launchZ,
                hitstop: punch.hitstop,
                shake: punch.shake,
                sweepGround: spec.sweepGround,
                ignoreSuperArmor: true,
                energyGain: this.skillHitSteps.has("energy") ? 0 : spec.energyGainOnHit,
                sparkColor: punch.heavy ? "#fef08a" : "#f97316",
              });
              if (hit) this.skillHitSteps.add("energy");
            }
          }
        }
      } else if (spec.type === "omni_dash_stance") {
        // 苍岚一技能：2帧蓄势起手 -> 高速疾风爆发位移 -> 急刹扬尘定势（形成鲜明变速顿挫感）
        const dashStart = spec.dashStart || 0.03;
        const dashEnd = spec.dashEnd || 0.165;
        if (this.stateTimer < dashStart) {
          this.vx *= 0.25;
          this.vy *= 0.25;
        } else if (this.stateTimer <= dashEnd) {
          const dashProg = (this.stateTimer - dashStart) / Math.max(0.02, dashEnd - dashStart);
          const burstMul = dashProg < 0.65 ? 1.12 : 0.85;
          this.vx = this.dashDirX * spec.dashSpeedX * burstMul;
          this.vy = this.dashDirY * spec.dashSpeedY * burstMul;
          this.afterimageTimer -= dt;
          if (this.afterimageTimer <= 0) {
            this.afterimageTimer = 0.032;
            game.effects.spawnAfterimage(this, spec.vfx.trailColor);
            game.effects.spawnHitSparks(this.x, this.y, this.z + 18, spec.vfx.color, 3);
          }
        } else {
          if (!this.vfxPlayed) {
            this.vfxPlayed = true;
            game.effects.spawnHitSparks(this.x - this.dashDirX * 14, this.y, 10, "#e2e8f0", 7, -this.facing);
            game.effects.spawnRing(this.x, this.y, 6, 46, "#ffe99e", 0.36, 0.18);
          }
          this.vx *= 0.42;
          this.vy *= 0.42;
        }

        // 滑步过半后支持丝滑取消衔接：普攻突斩 / 联动极速二技能 / 大招
        if (cmd && this.stateTimer >= (spec.cancelFrom || 0.11)) {
          if (cmd.ultimate && this.energy >= this.config.ultimate.energyCost) {
            cmd.consume("ultimate");
            this._startUltimate(opponent, game, cmd);
            return;
          }
          if (cmd.skill2 && this.skill2Cd <= 0) {
            cmd.consume("skill2");
            this._startSkill("skill2", opponent, game, cmd);
            return;
          }
          if (cmd.attack) {
            cmd.consume("attack");
            this._startNormalAttack(0, opponent, cmd, game);
            return;
          }
        }
      } else if (spec.type === "dash_strike") {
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
            energyGain: spec.energyGainOnHit,
            sparkColor: spec.vfx.color,
          });
        } else {
          this.vx *= 0.8;
        }
      } else if (spec.type === "multi_dash") {
        // 苍岚一技能：音速滑斩（1段穿刺突进 + 2段终点反身大圆挥）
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
            energyGain: this.skillHitSteps.has("energy") ? 0 : spec.energyGainOnHit,
            sparkColor: spec.vfx.color,
          });
          if (hit1) this.skillHitSteps.add("energy");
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
            energyGain: this.skillHitSteps.has("energy") ? 0 : spec.energyGainOnHit,
            sparkColor: spec.vfx.trailColor,
          });
          if (hit2) this.skillHitSteps.add("energy");
        } else {
          this.vx *= 0.75;
        }
      } else if (spec.type === "lightning_charge") {
        // 赤焰二技能：高压冲拳（蓄电霸体 + 闪电突进 + 命中追击落雷）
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
            energyGain: spec.energyGainOnHit,
            sparkColor: spec.vfx.color,
          });
          if (landed) {
            game.effects.spawnLightningBolt(opponent.x, opponent.y, 0, spec.vfx.color);
          }
        } else {
          this.vx *= 0.75;
        }
      } else if (spec.type === "shadow_blink") {
        // 影牙一技能：幻影闪袭（化雾瞬移 + 现身双刃突袭）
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
          const landed = game.checkMeleeHit(this, opponent, hitbox, {
            damage: spec.damage,
            hitstun: spec.hitstun,
            knockbackX: spec.knockbackX,
            launchZ: spec.launchZ,
            hitstop: spec.hitstop,
            shake: spec.shake,
            sweepGround: spec.sweepGround,
            energyGain: spec.energyGainOnHit,
            sparkColor: spec.vfx.color,
          });
          if (landed && spec.appliesShadowMark && this.config.shadowBackSlash) {
            this.applyShadowMark(opponent, game);
          }
        }
        // 幻影闪袭命中挂标后，后摇可直接按普攻无缝接瞬移背后斩击
        if (this.stateTimer >= spec.activeEnd && this.shadowMarkTimer > 0 && cmd && cmd.attack) {
          cmd.consume("attack");
          this._startNormalAttack(0, opponent, cmd, game);
          return;
        }
      } else if (spec.type === "fan_projectiles") {
        // 影牙二技能：三向霓虹飞盘雨（3 枚 Y 轴扇形霓虹飞盘）
        if (!this.skillFired && this.stateTimer >= spec.fireTime) {
          this.skillFired = true;
          const sharedGroup = { granted: false };
          const vys = spec.fanVyList || [-150, 0, 150];
          for (const vy of vys) {
            const proj = new StreetArena.Projectile(this, spec.projectile, spec.energyGainOnHit, {
              vy,
              energyGroup: sharedGroup,
            });
            game.projectiles.push(proj);
          }
          game.effects.spawnRing(this.x + this.facing * 36, this.y, this.z + 44, 48, spec.projectile.color, 0.55, 0.18);
          this.vx = -this.facing * 115;
          game.hitstopTimer = Math.max(game.hitstopTimer, 0.024);
          game.effects.addShake(3.5, 0.1);
          if (game.audio && !game.onCover) game.audio.playSwing(1);
        }
        // 影牙飞盘命中挂标后，允许在技能后摇直接按普攻瞬移背后斩击
        if (this.skillFired && this.shadowMarkTimer > 0 && cmd && cmd.attack) {
          cmd.consume("attack");
          this._startNormalAttack(0, opponent, cmd, game);
          return;
        }
      } else if (spec.type === "leap_slam") {
        // 磐岳一技能：重装霸体裂地砸（腾空前跃 + 落地三连路面碎岩冲击波）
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
                energyGain: this.skillHitSteps.has("energy") ? 0 : spec.energyGainOnHit,
                sparkColor: spec.vfx.color,
              });
              if (hit) this.skillHitSteps.add("energy");
            }
          }
        }
      } else if (spec.type === "greatblade_dash") {
        if (this.skill2BurstActive && spec.burstSlash) {
          // 磐岳爆体期间二技能：按摇杆方向跨 Y 位移 1 个身位 -> 到达后沿 X 轴直线大剑重斩（可用 3 次）
          const bs = spec.burstSlash;
          const arena = StreetArena.CONFIG.arena;
          if (this.stateTimer < (bs.dashEnd || 0.115)) {
            this.vx = this.dashDirX * (bs.dashSpeedX || 680);
            this.vy = this.dashDirY * (bs.dashSpeedY || 520);
            this.afterimageTimer -= dt;
            if (this.afterimageTimer <= 0) {
              this.afterimageTimer = 0.032;
              game.effects.spawnAfterimage(this, "#fef08a");
            }
          } else {
            this.vx *= 0.6;
            this.vy = 0;
          }
          if (!this.vfxPlayed && this.stateTimer >= bs.startup) {
            this.vfxPlayed = true;
            const sx = Math.max(arena.xMin, Math.min(arena.xMax, this.x + this.facing * bs.hitbox.offsetX));
            game.effects.spawnGroundCrack(sx, this.y, true);
            game.effects.spawnSlash(sx, this.y, 58, this.facing, 138, "#fef08a", "heavySlash");
            game.effects.spawnSlash(sx - this.facing * 26, this.y, 52, this.facing, 114, "#4ade80", "slash");
            game.effects.spawnRing(sx, this.y, 20, 108, "#facc15", 0.36, 0.24);
            game.effects.spawnHitSparks(sx, this.y, 54, "#fef08a", 20, this.facing);
            game.effects.addShake(bs.shake, 0.16);
            if (game.audio && !game.onCover) game.audio.playSwing(true);
          }
          if (this.stateTimer >= bs.startup && this.stateTimer <= bs.activeEnd) {
            const hb = this._buildWorldHitbox(bs.hitbox);
            const landed = game.checkMeleeHit(this, opponent, hb, {
              damage: bs.damage,
              hitstun: bs.hitstun,
              knockbackX: bs.knockbackX,
              launchZ: bs.launchZ,
              hitstop: bs.hitstop,
              shake: bs.shake,
              sweepGround: bs.sweepGround,
              energyGain: this.burstSkill2EnergyGranted ? 0 : bs.energyGainOnHit,
              sparkColor: "#fef08a",
            });
            if (landed) this.burstSkill2EnergyGranted = true;
          }
        } else {
          // 磐岳常态二技能：幻化大刀向前突进斩击（蓄刃幻化 -> 高速突进拖刀斩 -> 终点大刀重劈）
          if (this.stateTimer >= spec.dashStart && this.stateTimer <= spec.dashEnd) {
            this.vx = this.facing * spec.dashSpeedX;
            this.vy = (this.dashDirY || 0) * (spec.dashSpeedY || 165);
            this.afterimageTimer -= dt;
            if (this.afterimageTimer <= 0) {
              this.afterimageTimer = 0.036;
              game.effects.spawnAfterimage(this, spec.vfx.color);
            }
          } else {
            this.vx *= 0.72;
            this.vy *= 0.72;
          }

          if (this.stateTimer >= spec.hit1Start && this.stateTimer <= spec.hit1End) {
            if (!this.vfxPlayed) {
              this.vfxPlayed = true;
              game.effects.spawnSlash(this.x + this.facing * 64, this.y, this.z + 52, this.facing, 108, spec.vfx.color, "slash");
              game.effects.spawnRing(this.x + this.facing * 36, this.y, 18, 72, spec.vfx.trailColor, 0.4, 0.22);
              if (game.audio && !game.onCover) game.audio.playSwing(true);
            }
            const hb1 = this._buildWorldHitbox(spec.hitbox1);
            const hit1 = game.checkMeleeHit(this, opponent, hb1, {
              damage: spec.damage1,
              hitstun: spec.hitstun,
              knockbackX: spec.knockbackX1,
              launchZ: spec.launchZ1,
              hitstop: 0.048,
              shake: 7.5,
              sweepGround: spec.sweepGround,
              energyGain: this.skillHitSteps.has("energy") ? 0 : spec.energyGainOnHit,
              sparkColor: spec.vfx.color,
            });
            if (hit1) this.skillHitSteps.add("energy");
          } else if (this.stateTimer >= spec.hit2Start && this.stateTimer <= spec.hit2End) {
            if (!this.skillPhase2Done) {
              this.skillPhase2Done = true;
              this.currentHitTargets.clear();
              const sx = this.x + this.facing * 92;
              game.effects.spawnSlash(sx, this.y, this.z + 62, this.facing, 146, spec.vfx.trailColor, "heavySlash");
              game.effects.spawnSlash(sx - this.facing * 18, this.y, this.z + 54, this.facing, 126, spec.vfx.color, "upperSlash");
              game.effects.spawnRing(sx, this.y, 18, 124, spec.vfx.color, 0.44, 0.3);
              game.effects.spawnImpactFlash(sx, this.y, this.z + 58, spec.vfx.trailColor, true);
              game.effects.spawnHitSparks(sx, this.y, this.z + 54, spec.vfx.trailColor, 20, this.facing);
              game.effects.addShake(spec.shake, 0.22);
              game.hitstopTimer = Math.max(game.hitstopTimer, 0.032);
              if (game.audio && !game.onCover) game.audio.playSwing(2);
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
              energyGain: this.skillHitSteps.has("energy") ? 0 : spec.energyGainOnHit,
              sparkColor: spec.vfx.trailColor,
            });
            if (hit2) this.skillHitSteps.add("energy");
          }
        }
      } else if (spec.type === "uppercut_rush") {
        // 磐岳二技能：钢铁升龙破（1段极速升龙挑飞 + 2段空中重劈砸地）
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
            energyGain: this.skillHitSteps.has("energy") ? 0 : spec.energyGainOnHit,
            sparkColor: spec.vfx.color,
          });
          if (hit1) this.skillHitSteps.add("energy");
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
            energyGain: this.skillHitSteps.has("energy") ? 0 : spec.energyGainOnHit,
            sparkColor: spec.vfx.trailColor,
          });
          if (hit2) this.skillHitSteps.add("energy");
        } else {
          this.vx *= 0.75;
        }
      } else if (spec.type === "projectile") {
        const isEnhanced = skillKey === "skill2" && this.skill2Enhanced && spec.enhancedProjectile;
        const fireTime = isEnhanced ? (spec.enhancedFireTime || spec.fireTime * 0.5) : spec.fireTime;
        const projSpec = isEnhanced ? spec.enhancedProjectile : spec.projectile;
        this.vx *= 0.72;
        if (!this.skillFired && this.stateTimer >= fireTime) {
          this.skillFired = true;
          const proj = new StreetArena.Projectile(this, projSpec, spec.energyGainOnHit);
          game.projectiles.push(proj);
          // 推波释放瞬间顿帧 + 轻微反冲后坐 + 冲击波与破风音效，强化技能出手的「顿挫感」
          const castStop = isEnhanced ? (spec.enhancedCastHitstop || 0.044) : (spec.castHitstop || 0.028);
          const recoilX = isEnhanced ? (spec.enhancedCastRecoilX || 165) : (spec.castRecoilX || 115);
          this.vx = -this.facing * recoilX;
          game.hitstopTimer = Math.max(game.hitstopTimer, castStop);
          game.effects.spawnRing(
            this.x + this.facing * 42,
            this.y,
            this.z + 44,
            isEnhanced ? 78 : 54,
            projSpec.color,
            0.55,
            isEnhanced ? 0.26 : 0.2
          );
          game.effects.spawnHitSparks(this.x + this.facing * 36, this.y, this.z + 46, projSpec.accentColor || projSpec.color, isEnhanced ? 14 : 8, this.facing);
          game.effects.addShake(isEnhanced ? 7 : 4, isEnhanced ? 0.16 : 0.11);
          if (isEnhanced) {
            game.effects.spawnSlash(this.x + this.facing * 48, this.y, this.z + 50, this.facing, 94, "#ffe99e", "heavySlash");
          }
          if (game.audio && !game.onCover) game.audio.playSwing(isEnhanced ? 2 : 1);
        }
        // 影牙影刃命中挂标后，允许在技能后摇直接按普攻瞬移背后斩击
        if (this.skillFired && this.shadowMarkTimer > 0 && cmd && cmd.attack) {
          cmd.consume("attack");
          this._startNormalAttack(0, opponent, cmd, game);
          return;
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
            energyGain: spec.energyGainOnHit,
            sparkColor: spec.vfx.color,
          });
        }
      }

      if (this.stateTimer >= this.stateDuration) {
        this.state = "idle";
        this.stateTimer = 0;
        if (skillKey === "skill1") {
          this.skill1Enhanced = false;
          this.counterTriggered = false;
        }
        if (skillKey === "skill2") {
          this.skill2Enhanced = false;
          this.skill2BurstActive = false;
          this.grabSuccess = false;
          this.grabTarget = null;
        }
        if (spec.type === "leap_slam") this.z = 0;
      }
    }

    _startUltimate(opponent, game, cmd) {
      const ult = this.config.ultimate;
      this.energy = Math.max(0, this.energy - ult.energyCost);
      // 终极大招同样不强制锁敌，完全跟随玩家当前朝向或方向输入
      this._applyInputFacing(cmd);
      this.state = "ultimate";
      this.stateTimer = 0;
      this.comboChainTimer = 0;
      this.nextComboStep = 0;
      this.ultEnhanced = ult.style === "grab_giant_fist" && this.flameBuffTimer > 0;
      this.stateDuration = this.ultEnhanced && ult.enhancedDuration ? ult.enhancedDuration : ult.duration;
      this.ultTriggeredHits.clear();
      this.ultGrabbed = false;
      this.ultStage = 0;
      this.ultTornadoFired = false;
      this.vx = 0;
      this.vy = 0;

      game.triggerUltimateCutIn(this, ult);
    }

    _updateUltimate(dt, opponent, game) {
      const ult = this.config.ultimate;
      const arena = StreetArena.CONFIG.arena;

      // 赤焰专属两阶段大招：一阶段前冲破霸抓取敌人 -> 二阶段轰出巨型火拳终结
      if (ult.style === "grab_giant_fist") {
        const enh = this.ultEnhanced;
        const dashEnd = enh ? ult.enhancedDashEnd : ult.dashEnd;
        const dashSpeed = enh ? ult.enhancedDashSpeedX : ult.dashSpeedX;
        const fistTime = enh ? ult.enhancedFistTime : ult.fistTime;
        const burstTime = enh ? ult.enhancedFistBurstTime : ult.fistBurstTime;

        // 阶段一：高速烈焰突进抓取（可抓霸体）
        if (this.ultStage === 0 && this.stateTimer < dashEnd) {
          this.vx = this.facing * dashSpeed;
          this.afterimageTimer -= dt;
          if (this.afterimageTimer <= 0) {
            this.afterimageTimer = 0.032;
            game.effects.spawnAfterimage(this, enh ? "#fef08a" : ult.color);
            game.effects.spawnHitSparks(this.x, this.y, 40, ult.color, 4, -this.facing);
          }
          const gBox = this._buildWorldHitbox(ult.grabHitbox);
          const oppBox = opponent.getHurtbox();
          const grabbed =
            !opponent.isInvulnerable() &&
            gBox.x1 <= oppBox.x2 &&
            gBox.x2 >= oppBox.x1 &&
            Math.abs(gBox.y - oppBox.y) <= gBox.depthY + oppBox.depthY &&
            gBox.minZ <= oppBox.maxZ &&
            gBox.maxZ >= oppBox.minZ;
          if (grabbed) {
            this.ultGrabbed = true;
            this.ultStage = 1;
            this.vx = 0;
            this.currentHitTargets.clear();
            opponent.superArmorTimer = 0;
            opponent.x = this.x + this.facing * 78;
            opponent.y = this.y;
            opponent.z = 12;
            opponent.clampToArena();
            game.checkMeleeHit(this, opponent, gBox, {
              damage: enh ? ult.enhancedGrabDamage : ult.grabDamage,
              hitstun: 0.72,
              knockbackX: 0,
              launchZ: 0,
              hitstop: 0.06,
              shake: 10,
              sweepGround: true,
              ignoreSuperArmor: true,
              ignoreProtection: true,
              energyGain: 0,
              sparkColor: ult.accentColor,
            });
            game.effects.spawnRing(opponent.x, opponent.y, 24, 96, "#f97316", 0.45, 0.3);
            game.effects.spawnFloatingText(this.x, this.y, 34, "一阶段·烈焰擒拿!", "#fef08a", 1.05);
            this.stateTimer = Math.max(this.stateTimer, dashEnd);
          }
        } else {
          if (this.ultStage === 0) {
            this.ultStage = 1;
          }
          this.vx *= 0.72;
          // 阶段二蓄力期间，将已抓取的敌人稳稳定在前方迎接巨型火拳！
          if (this.ultGrabbed && this.stateTimer < fistTime && Math.abs(opponent.x - this.x) < 160) {
            opponent.x = this.x + this.facing * 86;
            opponent.y = this.y;
            opponent.z = 18;
            opponent.vx = 0;
            opponent.vz = 0;
            opponent.clampToArena();
          }
          if (this.stateTimer < fistTime) {
            this.afterimageTimer -= dt;
            if (this.afterimageTimer <= 0) {
              this.afterimageTimer = 0.09;
              game.effects.spawnRing(this.x, this.y, 28, enh ? 84 : 66, "#fef08a", 0.45, 0.18);
            }
          }
        }

        // 阶段二·第一击：轰出巨型烈焰火拳！
        if (!this.ultTriggeredHits.has(1) && this.stateTimer >= fistTime) {
          this.ultTriggeredHits.add(1);
          this.ultStage = 2;
          this.currentHitTargets.clear();
          const fistStartX = this.x + this.facing * 42;
          game.effects.spawnGiantFist(fistStartX, this.y, this.z + 54, this.facing, enh);
          game.effects.spawnRing(this.x + this.facing * 120, this.y, 36, enh ? 165 : 135, "#f97316", 0.48, 0.36);
          game.effects.spawnHitSparks(this.x + this.facing * 150, this.y, 56, "#fef08a", 24, this.facing);
          game.effects.addShake(enh ? 16 : 13, 0.24);
          if (game.audio && !game.onCover) game.audio.playUltimateBoom();
          game.effects.spawnFloatingText(
            this.x + this.facing * 80,
            this.y,
            48,
            enh ? "燃焰巨拳·破天!" : "巨型火拳终结!",
            "#fef08a",
            1.15
          );
          const fBox = this._buildWorldHitbox(enh ? ult.enhancedFistHitbox : ult.fistHitbox);
          game.checkMeleeHit(this, opponent, fBox, {
            damage: enh ? ult.enhancedFistDamage1 : ult.fistDamage1,
            hitstun: 0.56,
            knockbackX: 40,
            launchZ: 240,
            hitstop: 0.06,
            shake: 13,
            sweepGround: true,
            ignoreSuperArmor: true,
            ignoreProtection: true,
            energyGain: 0,
            sparkColor: "#fef08a",
          });
        }

        // 阶段二·爆破终结：巨型火拳轰碎爆裂高飞！
        if (!this.ultTriggeredHits.has(2) && this.stateTimer >= burstTime) {
          this.ultTriggeredHits.add(2);
          this.currentHitTargets.clear();
          const boomX = Math.max(arena.xMin, Math.min(arena.xMax, this.x + this.facing * 200));
          game.effects.spawnRing(boomX, this.y, 34, enh ? 220 : 185, "#fef08a", 0.46, 0.42);
          game.effects.spawnRing(boomX, this.y, 20, enh ? 175 : 145, "#ef4444", 0.42, 0.38);
          game.effects.spawnImpactFlash(boomX, this.y, 60, "#fef08a", true);
          game.effects.spawnHitSparks(boomX, this.y, 58, "#f97316", 36, this.facing);
          game.effects.addShake(enh ? 22 : 19, 0.32);
          const fBox = this._buildWorldHitbox(enh ? ult.enhancedFistHitbox : ult.fistHitbox);
          game.checkMeleeHit(this, opponent, fBox, {
            damage: enh ? ult.enhancedFistDamage2 : ult.fistDamage2,
            hitstun: 0.66,
            knockbackX: 460,
            launchZ: 600,
            hitstop: 0.13,
            shake: 20,
            sweepGround: true,
            ignoreSuperArmor: true,
            energyGain: 0,
            sparkColor: "#fef08a",
          });
        }

        if (this.stateTimer >= this.stateDuration) {
          this.state = "idle";
          this.stateTimer = 0;
          this.ultEnhanced = false;
          this.ultGrabbed = false;
          this.ultStage = 0;
          this.z = 0;
        }
        return;
      }

      // 苍岚新版大招：金炎爆气 -> 向前连续三棍连击 -> 跃空后撤 -> 向前挥出巨型金青旋风
      if (ult.style === "triple_combo_tornado") {
        const bs = ult.backstep;
        if (bs && this.stateTimer >= bs.startTime && this.stateTimer < bs.endTime) {
          const p = (this.stateTimer - bs.startTime) / Math.max(0.02, bs.endTime - bs.startTime);
          this.x += this.facing * bs.speedX * dt;
          this.z = Math.sin(p * Math.PI) * (bs.jumpHeight || 46);
          this.vz = 0;
          this.clampToArena();
        } else {
          this.z = 0;
          this.vz = 0;
          this.vx *= 0.72;
        }

        if (ult.tornadoLaunch && !this.ultTornadoFired && this.stateTimer >= ult.tornadoLaunch.time) {
          this.ultTornadoFired = true;
          const proj = new StreetArena.Projectile(this, ult.tornadoLaunch.projectile, 0);
          game.projectiles.push(proj);
          const launchX = this.x + this.facing * 72;
          game.effects.spawnRing(launchX, this.y, 26, 155, ult.accentColor, 0.45, 0.36);
          game.effects.spawnRing(launchX, this.y, 52, 118, ult.color, 0.45, 0.28);
          game.effects.spawnSlash(launchX + this.facing * 18, this.y, 58, this.facing, 138, ult.accentColor, "heavySlash");
          game.effects.spawnHitSparks(launchX + this.facing * 24, this.y, 56, ult.accentColor, 26, this.facing);
          game.effects.addShake(15, 0.28);
          game.hitstopTimer = Math.max(game.hitstopTimer, 0.055);
          this.vx = -this.facing * 145;
          if (game.audio && !game.onCover) {
            if (game.audio.playUltimateBoom) game.audio.playUltimateBoom();
            else game.audio.playSwing(true);
          }
        }
      }

      // 磐岳大招起手跃空蓄力抛物线
      if (ult.style === "seismic_quake" && this.stateTimer < 0.24) {
        const p = this.stateTimer / 0.24;
        this.z = Math.sin(p * Math.PI) * 96;
        this.vz = 0;
      } else if (ult.style === "seismic_quake") {
        this.z = 0;
        this.vz = 0;
      }

      // 终极大招演出残影与光环
      this.afterimageTimer -= dt;
      if (this.afterimageTimer <= 0 && this.stateTimer < ult.duration * 0.84) {
        if (ult.style === "clone_flurry") {
          this.afterimageTimer = 0.16;
          game.effects.spawnRing(this.x, this.y, 12, 64, ult.color, 0.4, 0.2);
        } else if (ult.style === "triple_combo_tornado") {
          const bs = ult.backstep;
          if (bs && this.stateTimer >= bs.startTime && this.stateTimer < bs.endTime) {
            this.afterimageTimer = 0.036;
            game.effects.spawnAfterimage(this, ult.color, { life: 0.2 });
          } else if (this.stateTimer < 0.14) {
            this.afterimageTimer = 0.1;
            game.effects.spawnRing(this.x, this.y, 16, 72, ult.accentColor, 0.42, 0.22);
          } else {
            this.afterimageTimer = 0.08;
            game.effects.spawnAfterimage(this, ult.accentColor, { life: 0.16 });
          }
        } else {
          this.afterimageTimer = ult.style === "dash_flurry" ? 0.032 : 0.055;
          game.effects.spawnAfterimage(this, ult.color);
        }
      }

      for (let i = 0; i < ult.hits.length; i++) {
        const hit = ult.hits[i];
        if (!this.ultTriggeredHits.has(i) && this.stateTimer >= hit.time) {
          this.ultTriggeredHits.add(i);
          this.currentHitTargets.clear();

          // 0. 苍岚新版大招：向前三连棍踏步前冲与金青挥击
          if (ult.style === "triple_combo_tornado" && hit.forwardDash) {
            const oldX = this.x;
            const targetX = oldX + this.facing * hit.forwardDash;
            game.effects.spawnAfterimage(
              { x: (oldX + targetX) * 0.5, y: this.y, z: this.z, facing: this.facing, charId: this.config.id, state: "attack" },
              ult.accentColor,
              { life: 0.18 }
            );
            this.x = targetX;
            this.clampToArena();
            if (game.audio && !game.onCover) game.audio.playSwing(true);
            if (hit.groundSlam) {
              game.effects.spawnImpactFlash(this.x + this.facing * 72, this.y, 28, ult.accentColor, true);
            }
          }

          // 1. 苍岚：本体压阵，向前方分身出多段残影连续交叉斩击
          if (ult.style === "clone_flurry" && hit.clones) {
            for (let cIdx = 0; cIdx < hit.clones.length; cIdx++) {
              const cl = hit.clones[cIdx];
              const cloneX = Math.max(arena.xMin, Math.min(arena.xMax, this.x + this.facing * cl.dx));
              const cloneY = Math.max(arena.yMin, Math.min(arena.yMax, this.y + cl.dy));
              const cloneZ = cl.z || 0;
              const cloneFacing = cl.flip ? -this.facing : this.facing;
              const cloneColor = cl.gold ? ult.accentColor : ult.color;
              // 留下一道中段冲刺残影 + 终点击斩分身本体
              game.effects.spawnAfterimage(
                { x: (this.x + cloneX) * 0.5, y: (this.y + cloneY) * 0.5, z: cloneZ * 0.5, facing: this.facing },
                ult.color,
                { life: 0.16 }
              );
              game.effects.spawnAfterimage(
                { x: cloneX, y: cloneY, z: cloneZ, facing: cloneFacing },
                cloneColor,
                {
                  cloneSlash: true,
                  fromX: this.x,
                  fromY: this.y,
                  weaponAngle: cl.angle || 0.2,
                  life: hit.isFinisher ? 0.38 : 0.26,
                }
              );
              game.effects.spawnSlash(
                cloneX + cloneFacing * 36,
                cloneY,
                cloneZ + 52,
                cloneFacing,
                hit.isFinisher ? 132 : 96,
                cloneColor,
                cl.style || "heavySlash"
              );
              if (hit.isFinisher) {
                game.effects.spawnImpactFlash(cloneX + cloneFacing * 24, cloneY, cloneZ + 54, ult.accentColor, true);
              }
            }
            if (game.audio && !game.onCover) game.audio.playSwing(true);
          }

          // 1b. 兼容保留：高速折返穿梭斩
          if (ult.style === "dash_flurry" && hit.dashMoveX) {
            const oldX = this.x;
            const moveDir = this.facing;
            if (hit.flipDash) this.facing = -this.facing;
            const targetX = oldX + moveDir * hit.dashMoveX;
            for (let s = 1; s <= 3; s++) {
              const ghost = { x: oldX + (targetX - oldX) * (s / 4), y: this.y, z: this.z, facing: this.facing };
              game.effects.spawnAfterimage(ghost, ult.color);
            }
            this.x = targetX;
            this.clampToArena();
            if (game.audio && !game.onCover) game.audio.playSwing(true);
          }

          // 2. 影牙：全图索敌瞬移背刺（跨半场闪烁至对手身侧）
          if (ult.style === "shadow_ambush" && typeof hit.teleportBehind === "number") {
            game.effects.spawnSmoke(this.x, this.y, this.z, 12);
            game.effects.spawnAfterimage(this, ult.color);
            this.x = opponent.x + hit.teleportBehind;
            this.y = opponent.y;
            this.z = 0;
            this.clampToArena();
            this.facing = opponent.x >= this.x ? 1 : -1;
            game.effects.spawnSmoke(this.x, this.y, 0, 12);
            if (game.audio && !game.onCover) game.audio.playSwing(true);
          }

          const cx = this.x + this.facing * hit.hitbox.offsetX;

          // 3. 赤焰：多道高压天雷轰击阵
          if (ult.style === "lightning_barrage" && hit.bolts) {
            for (const b of hit.bolts) {
              const bx = Math.max(arena.xMin, Math.min(arena.xMax, this.x + this.facing * b.dx));
              const by = Math.max(arena.yMin, Math.min(arena.yMax, this.y + b.dy));
              game.effects.spawnLightningBolt(bx, by, 0, hit.isFinisher ? ult.accentColor : ult.color);
            }
          }

          // 4. 磐岳：周身前后对称连环碎岩柱喷发
          if (ult.style === "seismic_quake" && hit.pillars) {
            for (const ox of hit.pillars) {
              const px = Math.max(arena.xMin, Math.min(arena.xMax, this.x + ox));
              game.effects.spawnRockPillar(px, this.y, hit.isFinisher ? ult.accentColor : ult.color);
            }
          }

          // 5. 影牙终结：6 向紫影霓虹飞盘扩散环爆
          if (hit.discBurst) {
            game.effects.spawnRing(cx, this.y, 34, 175, ult.accentColor, 0.45, 0.4);
            game.effects.spawnImpactFlash(cx, this.y, 58, ult.color, true);
          }

          game.effects.spawnRing(
            cx,
            this.y,
            24,
            hit.hitbox.width * 0.55,
            hit.isFinisher ? ult.accentColor : ult.color,
            0.44,
            hit.isFinisher ? 0.42 : 0.25
          );
          if (ult.style !== "seismic_quake" || hit.isFinisher) {
            game.effects.spawnSlash(
              cx + (Math.random() - 0.5) * 80,
              this.y,
              56 + (Math.random() - 0.5) * 30,
              i % 2 === 0 ? this.facing : -this.facing,
              hit.isFinisher ? 145 : 98,
              hit.isFinisher ? ult.accentColor : ult.color,
              "heavySlash"
            );
          }
          game.effects.spawnHitSparks(cx, this.y, 52, ult.accentColor, hit.isFinisher ? 30 : 14);
          game.effects.addShake(hit.shake, hit.isFinisher ? 0.3 : 0.15);

          const hitbox = this._buildWorldHitbox(hit.hitbox);
          const landed = game.checkMeleeHit(this, opponent, hitbox, {
            damage: hit.damage,
            hitstun: hit.hitstun,
            knockbackX: hit.knockbackX,
            launchZ: hit.launchZ,
            hitstop: hit.hitstop,
            shake: hit.shake,
            sweepGround: hit.sweepGround,
            energyGain: 0,
            sparkColor: ult.accentColor,
            ignoreProtection: !hit.isFinisher, // 大招中途不提前触发保护脱落
          });

          // 轻微向大招中心吸附（吸附后立即做边界钳制，防穿出墙外）
          if (landed && typeof hit.pullTowardX === "number") {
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
        this.z = 0;
      }
    }

    _startSpecialCast(kind, game, cmd) {
      const spec = kind === "item" ? this.itemSpec : this.getNextPetSpec();
      if (!spec) return;
      this._applyInputFacing(cmd);

      this.state = kind;
      this.stateTimer = 0;
      this.stateDuration = spec.duration;
      this.comboChainTimer = 0;
      this.nextComboStep = 0;
      this.currentHitTargets.clear();
      this.skillFired = false;
      this.vfxPlayed = false;
      this.vx = 0;
      this.vy = 0;

      if (kind === "item") {
        this.itemCd = spec.cooldown;
        if (spec.type === "super_armor") {
          this.superArmorTimer = spec.buffDuration || 4.5;
          game.effects.spawnItemFx("shield_serum", this.x, this.y, this.facing, "#f59e0b");
          game.effects.spawnRing(this.x, this.y, 16, 86, "#f59e0b", 0.45, 0.34);
          game.effects.spawnHitSparks(this.x, this.y, 48, "#fef08a", 20);
          game.effects.spawnImpactFlash(this.x, this.y, 50, "#fef08a", true);
          game.effects.spawnFloatingText(this.x, this.y, this.z + 28, "道具·护盾!", "#fde047", 1.15);
          if (game.audio && !game.onCover) game.audio.playSkillCast();
        } else {
          if (spec.speedBoostDuration) {
            this.speedBoostTimer = spec.speedBoostDuration;
          }
          game.effects.spawnFloatingText(this.x, this.y, this.z + 24, `道具·${spec.shortName}!`, spec.color, 1.05);
          if (game.audio && !game.onCover) game.audio.playSkillCast();
        }
      } else {
        const orderNum = this.petIndex + 1;
        this.activePetSpec = spec;
        this.petCd = spec.cooldown;
        this.petIndex = Math.min(this.petQueue.length, this.petIndex + 1);
        this.petCharges = Math.max(0, this.petQueue.length - this.petIndex);
        this.petSpec = this.getNextPetSpec() || spec;
        game.effects.spawnImpactFlash(this.x + this.facing * 20, this.y, 44, spec.color, true);
        game.effects.spawnFloatingText(
          this.x,
          this.y,
          this.z + 26,
          `宠物${orderNum}·${spec.shortName}!`,
          spec.color,
          1.12
        );
        if (game.audio && !game.onCover) game.audio.playSkillCast();
      }
    }

    _updateSpecialCast(dt, spec, kind, opponent, game) {
      if (kind === "item" && spec.type === "super_armor") {
        if (this.stateTimer >= this.stateDuration) {
          this.state = "idle";
          this.stateTimer = 0;
        }
        return;
      }

      // 飞行道具型宠物（如机械猎犬小队）
      if (spec.type === "projectile") {
        if (!this.skillFired && this.stateTimer >= spec.fireTime) {
          this.skillFired = true;
          game.effects.spawnSmoke(this.x + this.facing * 24, this.y, 0, 20);
          game.effects.spawnRing(this.x + this.facing * 18, this.y, 12, 92, "#fb923c", 0.4, 0.34);
          game.effects.spawnHitSparks(this.x + this.facing * 32, this.y, 32, "#fef08a", 16, this.facing);
          if (game.audio && !game.onCover) game.audio.playSwing(true);
          const proj = new StreetArena.Projectile(this, spec.projectile, 0);
          game.projectiles.push(proj);
        }
      } else if (this.stateTimer >= spec.startup && this.stateTimer <= spec.activeEnd) {
        if (!this.vfxPlayed) {
          this.vfxPlayed = true;
          if (kind === "item") {
            if (spec.type === "lightning") {
              game.effects.spawnLightningBolt(
                this.x + this.facing * spec.hitbox.offsetX,
                this.y,
                0,
                spec.color
              );
              if (game.audio && !game.onCover) game.audio.playUltimateBoom();
            } else {
              // 震荡气罐引爆 + 像素风刃气浪特效
              game.effects.spawnItemFx("air_canister", this.x, this.y, this.facing, spec.color);
              game.effects.spawnRing(this.x, this.y, 16, spec.hitbox.width * 0.58, spec.color, 0.42, 0.36);
              game.effects.spawnRing(this.x, this.y, 38, spec.hitbox.width * 0.46, "#e0f2fe", 0.42, 0.28);
              game.effects.spawnHitSparks(this.x, this.y, 44, "#e0f2fe", 22);
              if (game.audio && !game.onCover) game.audio.playSwing(true);
            }
            game.effects.addShake(spec.shake, 0.18);
          } else {
            game.effects.spawnPetAttack(this.x, this.y, this.facing, spec.visual || "street_frog");
            game.effects.addShake(spec.shake, 0.24);
            if (game.audio && !game.onCover) game.audio.playUltimateBoom();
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
          energyGain: 0,
          sparkColor: spec.color,
        });
      }

      if (this.stateTimer >= this.stateDuration) {
        this.state = "idle";
        this.stateTimer = 0;
      }
    }

    _performEscape(opponent, game) {
      const combat = StreetArena.CONFIG.combat;
      const arena = StreetArena.CONFIG.arena;

      game.effects.spawnEscapeDecoy(this.x, this.y, this.z);

      // 闪现至对手身后（若靠近墙边则闪现至对手前方，避免穿墙卡边）
      this.markedByShadowTimer = 0;
      if (opponent) opponent.shadowMarkTimer = 0;
      let targetX = opponent.x - opponent.facing * combat.escapeTeleportOffsetX;
      if (targetX < arena.xMin + 12 || targetX > arena.xMax - 12) {
        targetX = opponent.x + opponent.facing * combat.escapeTeleportOffsetX;
      }

      this.x = targetX;
      this.y = opponent.y;
      this.z = 0;
      this.clampToArena();
      this.vx = 0;
      this.vy = 0;
      this.vz = 0;
      this.facing = opponent.x >= this.x ? 1 : -1;

      const escapeCost = combat.escapeEnergyCost || 1;
      this.energy = Math.max(0, this.energy - escapeCost);
      this.state = "idle";
      this.stateTimer = 0;
      this.escapeCd = combat.escapeCooldown;
      this.invulnTimer = combat.escapeInvulnDuration;
      this.comboDamageTaken = 0;
      this.isProtected = false;
      this.bounceCount = 0;

      game.effects.spawnSmoke(this.x, this.y, 0, 12);
      game.effects.spawnFloatingText(this.x, this.y, 26, `脱身! -${escapeCost}豆`, "#6ee7b7", 1.15);
      if (game.audio && !game.onCover) {
        game.audio.playPoof();
      }
    }

    _triggerCounterAttack(attacker, game) {
      const spec = this.config.skill1;
      // 启动招架 0.2 秒内受击 -> 完美防反（进入 5 秒爆体强化）；超过 0.2 秒 -> 普通防反
      const perfectWindow = spec.perfectParryWindow || 0.2;
      const isPerfectParry = this.stateTimer <= perfectWindow;

      this.counterTriggered = true;
      this.stateTimer = 0;
      this.stateDuration = spec.counterDuration || 0.52;
      this.vfxPlayed = false;
      this.currentHitTargets.clear();
      this.vx = 0;
      this.vy = 0;

      // 自动转向迎击攻击来源，并赋予反击无敌+霸体防打断
      if (attacker && Math.abs(attacker.x - this.x) > 2) {
        this.facing = attacker.x >= this.x ? 1 : -1;
      }
      this.invulnTimer = Math.max(this.invulnTimer, 0.26);
      this.superArmorTimer = Math.max(this.superArmorTimer, this.stateDuration);

      if (isPerfectParry) {
        // 0.2 秒内完美防反：进入 5 秒爆体强化（金绿流光 + 大剑长距普攻 + 20% 吸血 + 3 次跨 Y 位移斩击）
        const burstDur = spec.burstDuration || 5.0;
        this.burstModeTimer = burstDur;
        this.burstModeMax = burstDur;
        this.burstSkill2Charges = spec.burstSkill2Charges || 3;
        this.burstSkill2Used = false;
        this.burstSkill2EnergyGranted = false;
        this.skill2Cd = 0;
      }

      if (game) {
        game.hitstopTimer = Math.max(game.hitstopTimer, isPerfectParry ? 0.105 : 0.08);
        game.effects.spawnImpactFlash(
          this.x + this.facing * 18,
          this.y,
          this.z + 52,
          isPerfectParry ? "#fef08a" : "#86efac",
          true
        );
        if (isPerfectParry) {
          game.effects.spawnRing(this.x, this.y, 28, 134, "#facc15", 0.48, 0.34);
          game.effects.spawnRing(this.x, this.y, 44, 98, "#4ade80", 0.48, 0.28);
          game.effects.spawnHitSparks(this.x + this.facing * 14, this.y, 50, "#fef08a", 24, this.facing);
          game.effects.addShake(12, 0.22);
          game.effects.spawnFloatingText(this.x, this.y, this.z + 36, "完美防反·爆体!", "#fef08a", 1.24);
        } else {
          game.effects.spawnRing(this.x, this.y, 28, 96, "#4ade80", 0.46, 0.26);
          game.effects.spawnHitSparks(this.x + this.facing * 14, this.y, 50, "#86efac", 14, this.facing);
          game.effects.addShake(8, 0.14);
          game.effects.spawnFloatingText(this.x, this.y, this.z + 34, "普通防反!", "#86efac", 1.08);
        }
        if (game.audio && !game.onCover) game.audio.playHit(true);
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

      // 磐岳一技能：原地招架防御期间受到攻击 -> 免伤格挡并立刻触发前方大范围反击！
      if (
        this.state === "skill1" &&
        this.config.skill1 &&
        this.config.skill1.type === "counter_stance" &&
        !this.counterTriggered &&
        !hitInfo.ignoreSuperArmor
      ) {
        this._triggerCounterAttack(attacker, game);
        return false;
      }

      // 扣血与卡肉受击抖动
      const hpBefore = this.hp;
      this.hp = Math.max(0, this.hp - hitInfo.damage);
      const actualDealt = hpBefore - this.hp;
      this.hitFlashTimer = 0.14;
      this.hitShakeTimer = Math.max(this.hitShakeTimer, (hitInfo.hitstop || 0.05) + 0.08);
      this.comboDamageTaken += hitInfo.damage;

      // 磐岳爆体强化期间：造成的所有伤害返还 20% 血量给自己（生命汲取）
      if (attacker && attacker.burstModeTimer > 0 && attacker.state !== "dead" && actualDealt > 0) {
        const heal = Math.max(1, Math.round(actualDealt * 0.2));
        const prevAttackerHp = attacker.hp;
        attacker.hp = Math.min(attacker.maxHp, attacker.hp + heal);
        const gained = attacker.hp - prevAttackerHp;
        if (gained > 0 && game && game.effects) {
          game.effects.spawnFloatingText(attacker.x, attacker.y, attacker.z + 24, `+${gained}`, "#4ade80", 0.96);
          game.effects.spawnRing(attacker.x, attacker.y, attacker.z + 36, 48, "#4ade80", 0.42, 0.2);
        }
      }

      const hitDir =
        typeof hitInfo.hitDir === "number" && hitInfo.hitDir !== 0
          ? hitInfo.hitDir
          : attacker.x <= this.x
          ? 1
          : -1;
      this.facing = -hitDir;
      const isHeavyHit = (hitInfo.damage || 0) >= 28 || (hitInfo.shake || 0) >= 8;

      // 方向性受击火花 + 爆裂十字星 + 地面实打顿步尘土 + 伤害飘字
      if (this.z <= 4 && !(hitInfo.launchZ > 0)) {
        game.effects.spawnSmoke(this.x - hitDir * 6, this.y, 2, 4);
      }
      game.effects.spawnImpactFlash(
        this.x - hitDir * 8,
        this.y,
        this.z + 48,
        hitInfo.sparkColor || "#fef08a",
        isHeavyHit
      );
      game.effects.spawnHitSparks(
        this.x,
        this.y,
        this.z + 46,
        hitInfo.sparkColor || "#fef08a",
        isHeavyHit ? 18 : 12,
        hitDir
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
        this.activeFollowUpAttack = null;
        this.skill2Enhanced = false;
        this.skill1EnhanceTimer = 0;
        this.state = "dead";
        this.stateTimer = 0;
        this.vx = hitDir * 290;
        this.vz = Math.max(360, hitInfo.launchZ || 380);
        this.vy = 0;
        return true;
      }

      // 霸体状态（道具·护盾药剂 / 霸体普攻）：扣血但免疫硬直、击退与浮空；破霸抓取（ignoreSuperArmor）可直接抓破霸体！
      if (this.superArmorTimer > 0 && !hitInfo.ignoreSuperArmor) {
        return true;
      }
      if (hitInfo.ignoreSuperArmor && this.superArmorTimer > 0) {
        this.superArmorTimer = 0;
      }

      this.activeFollowUpAttack = null;
      this.activeBackSlash = null;
      this.comboChainTimer = 0;
      this.nextComboStep = 0;
      this.skill1Enhanced = false;
      this.counterTriggered = false;
      this.skill2Enhanced = false;
      this.skill2BurstActive = false;
      this.grabSuccess = false;
      this.grabTime = 0;
      this.grabTarget = null;

      // 连招黄保护判定（单套连招累计伤害达到最大血量的 60% 时触发，并立即半空无敌）
      const ratio = StreetArena.CONFIG.combat.protectionHpRatio || 0.6;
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
      if (this.stateTimer >= StreetArena.CONFIG.combat.wakeupDuration) {
        this.state = "wakeup";
        this.stateTimer = 0;
        this.stateDuration = 0.25;
        this.invulnTimer = StreetArena.CONFIG.combat.wakeupInvulnDuration;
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
      const phys = StreetArena.CONFIG.physics;
      const arena = StreetArena.CONFIG.arena;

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
          activeSkillSpec.type === "greatblade_dash" ||
          activeSkillSpec.type === "lightning_charge" ||
          activeSkillSpec.type === "leap_slam");
      if (this.state !== "move" && !isControlledDash) {
        const friction = this.z > 0 ? phys.airFriction : phys.groundFriction;
        const damp = Math.max(0, 1 - friction * dt);
        this.vx *= damp;
        this.vy *= damp;
      }

      // Z 轴重力与弹地（磐岳跃空砸地及地震大招起跳期间由抛物线自主控制 Z 高度）
      const isLeapArc =
        (activeSkillSpec &&
          activeSkillSpec.type === "leap_slam" &&
          this.stateTimer < activeSkillSpec.leapDuration) ||
        (this.state === "ultimate" &&
          this.config.ultimate.style === "seismic_quake" &&
          this.stateTimer < 0.24);
      if (!isLeapArc && (this.z > 0 || this.vz > 0)) {
        const gravityMul = this.isProtected ? 1.45 : 1.0;
        this.z += this.vz * dt;
        this.vz -= phys.gravity * gravityMul * dt;

        if (this.z <= 0) {
          this.z = 0;
          this.landSquashTimer = 0.14;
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
                this.invulnTimer = StreetArena.CONFIG.combat.wakeupInvulnDuration;
              }
            }
          }
        }
      }

      // 场地 X / Y 边界限制（柔和贴墙滑落，杜绝墙角连招把对手弹飞到攻击者身后）
      if (this.x < arena.xMin) {
        this.x = arena.xMin;
        if (this.state === "airborne" && this.vx < -140) {
          this.vx = Math.min(28, Math.abs(this.vx) * 0.08);
        } else if (this.vx < 0) {
          this.vx = 0;
        }
      } else if (this.x > arena.xMax) {
        this.x = arena.xMax;
        if (this.state === "airborne" && this.vx > 140) {
          this.vx = -Math.min(28, Math.abs(this.vx) * 0.08);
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
      const arena = StreetArena.CONFIG.arena;
      if (this.x < arena.xMin) this.x = arena.xMin;
      if (this.x > arena.xMax) this.x = arena.xMax;
      if (this.y < arena.yMin) this.y = arena.yMin;
      if (this.y > arena.yMax) this.y = arena.yMax;
      if (this.z < 0) this.z = 0;
    }

    _getNormalAttackHitbox(step) {
      if (this.burstModeTimer > 0 && !this.activeFollowUpAttack && !this.activeBackSlash) {
        return {
          offsetX: step.hitbox.offsetX + 34,
          width: Math.round(step.hitbox.width * 1.48),
          depthY: step.hitbox.depthY,
          minZ: step.hitbox.minZ,
          maxZ: step.hitbox.maxZ,
        };
      }
      return step.hitbox;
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
        const step = this.activeBackSlash || this.activeFollowUpAttack || this.config.normalCombo[this.comboStep];
        if (this.stateTimer >= step.startup && this.stateTimer <= step.activeEnd) {
          return this._buildWorldHitbox(this._getNormalAttackHitbox(step));
        }
      } else if (this.state === "skill1" || this.state === "skill2") {
        const spec = this.config[this.state];
        if (
          spec.type === "counter_stance" &&
          this.counterTriggered &&
          this.stateTimer >= spec.counterStartup &&
          this.stateTimer <= spec.counterActiveEnd
        ) {
          return this._buildWorldHitbox(spec.counterHitbox);
        }
        if (spec.type === "greatblade_dash") {
          if (this.skill2BurstActive && spec.burstSlash) {
            if (this.stateTimer >= spec.burstSlash.startup && this.stateTimer <= spec.burstSlash.activeEnd) {
              return this._buildWorldHitbox(spec.burstSlash.hitbox);
            }
          } else {
            if (this.stateTimer >= spec.hit1Start && this.stateTimer <= spec.hit1End) {
              return this._buildWorldHitbox(spec.hitbox1);
            }
            if (this.stateTimer >= spec.hit2Start && this.stateTimer <= spec.hit2End) {
              return this._buildWorldHitbox(spec.hitbox2);
            }
          }
        }
        if (
          spec.hitbox &&
          this.stateTimer >= spec.startup &&
          this.stateTimer <= spec.activeEnd
        ) {
          return this._buildWorldHitbox(spec.hitbox);
        }
      } else if (this.state === "item" || this.state === "pet") {
        const spec = this.state === "item" ? this.itemSpec : this.activePetSpec;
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
        en: this.energy,
        s1: Math.round(this.skill1Cd * 10) / 10,
        s2: Math.round(this.skill2Cd * 10) / 10,
        es: Math.round(this.escapeCd * 10) / 10,
        it: Math.round(this.itemCd * 10) / 10,
        pt: Math.round(this.petCd * 10) / 10,
        pti: this.petIndex,
        ptc: this.petCharges,
        sa: Math.round(this.superArmorTimer * 10) / 10,
        st: this.state,
        stT: Math.round(this.stateTimer * 100) / 100,
        cs: this.comboStep,
        inv: Math.round(this.invulnTimer * 100) / 100,
        hf: Math.round(this.hitFlashTimer * 100) / 100,
        pr: this.isProtected ? 1 : 0,
        cc: this.comboCount,
        enT: Math.round(this.skill1EnhanceTimer * 100) / 100,
        fua: this.activeFollowUpAttack ? 1 : 0,
        fbT: Math.round(this.flameBuffTimer * 100) / 100,
        uSt: this.ultStage || 0,
        smT: Math.round(this.shadowMarkTimer * 100) / 100,
        mbT: Math.round(this.markedByShadowTimer * 100) / 100,
        sbs: this.activeBackSlash ? 1 : 0,
        ct: this.counterTriggered ? 1 : 0,
        bmT: Math.round(this.burstModeTimer * 100) / 100,
        bs2: this.burstSkill2Charges || 0,
        s2b: this.skill2BurstActive ? 1 : 0,
      };
    }

    /**
     * 客机端平滑应用房主下发的状态快照
     */
    applyNetState(s) {
      if (!s) return;
      // 距离突变（如脱身瞬移/重置）直接对齐，否则平滑插值减少网络抖动感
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
      this.energy = s.en;
      this.skill1Cd = s.s1;
      this.skill2Cd = s.s2;
      this.escapeCd = s.es;
      this.itemCd = s.it || 0;
      this.petCd = s.pt || 0;
      if (typeof s.pti === "number") this.petIndex = s.pti;
      this.petCharges = typeof s.ptc === "number" ? s.ptc : this.petCharges;
      this.superArmorTimer = s.sa || 0;
      this.state = s.st;
      this.stateTimer = s.stT;
      this.comboStep = s.cs;
      this.invulnTimer = s.inv;
      this.hitFlashTimer = s.hf;
      this.isProtected = !!s.pr;
      this.comboCount = s.cc;
      this.skill1EnhanceTimer = s.enT || 0;
      this.activeFollowUpAttack =
        s.fua && this.config.skill1 && this.config.skill1.followUpAttack
          ? this.config.skill1.followUpAttack
          : null;
      this.flameBuffTimer = s.fbT || 0;
      this.ultStage = s.uSt || 0;
      this.shadowMarkTimer = s.smT || 0;
      this.markedByShadowTimer = s.mbT || 0;
      this.activeBackSlash = s.sbs && this.config.shadowBackSlash ? this.config.shadowBackSlash : null;
      this.counterTriggered = !!s.ct;
      this.burstModeTimer = s.bmT || 0;
      this.burstSkill2Charges = typeof s.bs2 === "number" ? s.bs2 : 0;
      this.skill2BurstActive = !!s.s2b;
    }
  }

  StreetArena.Fighter = Fighter;
})(window);
