(function (global) {
  const StreetArena = (global.StreetArena = global.StreetArena || {});

  /**
   * 街头竞技场对手 AI（带 Y 轴走位博弈、连招接技能、满豆放大、受击脱身反打）
   */
  class FighterAI {
    constructor() {
      this.thinkTimer = 0;
      this.strafeDirY = 0;
      this.strafeTimer = 0;
      this.escapeDelayTimer = 0;
    }

    reset() {
      this.thinkTimer = 0;
      this.strafeDirY = 0;
      this.strafeTimer = 0;
      this.escapeDelayTimer = 0;
    }

    getCommands(dt, self, target, game) {
      const cmd = {
        moveX: 0,
        moveY: 0,
        attack: false,
        skill1: false,
        skill2: false,
        ultimate: false,
        escape: false,
        consume: () => {},
      };

      // 训练场模式：木桩不主动攻击（主菜单实时演示期间除外）
      if (game.mode === "training" && !game.onCover) {
        return cmd;
      }

      // 受击时延时判断是否交脱身反打
      if (self.canEscape()) {
        this.escapeDelayTimer += dt;
        if (this.escapeDelayTimer > 0.45 && (self.comboDamageTaken >= 75 || Math.random() < 0.03)) {
          cmd.escape = true;
          this.escapeDelayTimer = 0;
          return cmd;
        }
      } else {
        this.escapeDelayTimer = 0;
      }

      const dx = target.x - self.x;
      const dy = target.y - self.y;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      // 正在打普攻时自动连段或取消接技能
      if (self.state === "attack") {
        const step = self.activeBackSlash || self.activeFollowUpAttack || self.config.normalCombo[self.comboStep];
        if (step && self.stateTimer >= step.cancelFrom && absX < 135 && absY < 48) {
          if (self.comboStep >= 2 && self.skill2Cd <= 0 && Math.random() < 0.45) {
            cmd.skill2 = true;
          } else if (self.comboStep < self.config.normalCombo.length - 1 || self.shadowMarkTimer > 0) {
            cmd.attack = true;
          }
        }
        return cmd;
      }

      // 影牙专属：技能或飞行物挂上影标后，果断按普攻瞬移到对手背后斩击！
      if (self.shadowMarkTimer > 0 && self.config.shadowBackSlash && !target.isInvulnerable() && this.thinkTimer <= 0) {
        cmd.attack = true;
        this.thinkTimer = 0.22;
        return cmd;
      }

      // 若处于一技能 1 秒强化窗口（如苍岚疾风步后）：优先联动加速二技能或突进斩追击！
      if (self.skill1EnhanceTimer > 0 && !target.isInvulnerable()) {
        cmd.moveX = dx >= 0 ? 1 : -1;
        if (self.skill2Cd <= 0 && absX < 360 && absY < 56 && Math.random() < 0.52) {
          cmd.skill2 = true;
          this.thinkTimer = 0.35;
          return cmd;
        }
        if (absX < 215 && absY < 48) {
          cmd.attack = true;
          this.thinkTimer = 0.2;
          return cmd;
        }
      }

      this.thinkTimer -= dt;
      this.strafeTimer -= dt;
      if (this.strafeTimer <= 0) {
        this.strafeTimer = 0.55 + Math.random() * 0.65;
        this.strafeDirY = Math.random() < 0.5 ? 1 : -1;
      }

      // 1. 满豆且对手在大招范围内且无无敌 -> 面向对手放大招
      if (
        self.energy >= self.config.ultimate.energyCost &&
        absX < 250 &&
        absY < 80 &&
        !target.isInvulnerable() &&
        this.thinkTimer <= 0
      ) {
        cmd.moveX = dx >= 0 ? 1 : -1;
        cmd.ultimate = true;
        this.thinkTimer = 0.45;
        return cmd;
      }

      // 2. 躲避对手处于无敌起身或大招时的反击
      if (target.isInvulnerable()) {
        cmd.moveX = dx >= 0 ? -1 : 1;
        cmd.moveY = this.strafeDirY;
        return cmd;
      }

      // 3. Y 轴 3 身位对齐与 X 轴拉近距离
      if (absY > 20) {
        cmd.moveY = dy > 0 ? 1 : -1;
      } else if (absX > 220) {
        // 中远距离轻微 Y 轴错位走位
        cmd.moveY = this.strafeDirY * 0.45;
      }

      if (absX > 88) {
        cmd.moveX = dx > 0 ? 1 : -1;
      } else if (absX < 46) {
        cmd.moveX = dx > 0 ? -0.5 : 0.5;
      }

      // 4. 技能起手与近战普攻判断（AI 自己拉方向面向目标，不依赖引擎自动锁敌）
      if (this.thinkTimer <= 0) {
        // 远中距离：尝试一技能（火球/突刺/八向疾风滑步/碎地轰拳/铁壁招架反击）
        const isOmniDash = self.config.skill1 && self.config.skill1.type === "omni_dash_stance";
        const isGroundShatter = self.config.skill1 && self.config.skill1.type === "ground_shatter_punch";
        const isCounter = self.config.skill1 && self.config.skill1.type === "counter_stance";
        if (isCounter) {
          const oppAttacking = target.state === "attack" || target.state === "skill1" || target.state === "skill2";
          if (oppAttacking && absX < 250 && absY < 62 && self.skill1Cd <= 0 && Math.random() < 0.65) {
            cmd.moveX = dx >= 0 ? 1 : -1;
            cmd.skill1 = true;
            this.thinkTimer = 0.5;
            return cmd;
          }
        } else {
          const s1MinX = isGroundShatter ? 50 : 120;
          const s1MaxX = isGroundShatter ? (self.flameBuffTimer > 0 ? 310 : 245) : 380;
          if (absX > s1MinX && absX < s1MaxX && (isOmniDash ? absY < 85 : isGroundShatter ? absY < 58 : absY < 32) && self.skill1Cd <= 0 && Math.random() < 0.55) {
            cmd.moveX = dx >= 0 ? 1 : -1;
            if (isOmniDash && absY > 18) {
              cmd.moveY = dy > 0 ? 1 : -1;
            }
            cmd.skill1 = true;
            this.thinkTimer = isOmniDash ? 0.16 : 0.42;
            return cmd;
          }
        }
        // 磐岳爆体期间：在约 1 个身位 Y 差内拉方向跨 Y 瞬移对准后沿 X 轴重斩（可用 3 次）
        if (self.burstModeTimer > 0 && self.burstSkill2Charges > 0 && self.skill2Cd <= 0 && absX < 280 && absY < 72 && Math.random() < 0.72) {
          cmd.moveX = dx >= 0 ? 1 : -1;
          if (absY > 16) {
            cmd.moveY = dy > 0 ? 1 : -1;
          }
          cmd.skill2 = true;
          this.thinkTimer = 0.28;
          return cmd;
        }
        // 中近距离：二技能控场/破霸抓取/幻刃突斩起手
        const isGrab = self.config.skill2 && self.config.skill2.type === "grab_flame_combo";
        const isGreatblade = self.config.skill2 && self.config.skill2.type === "greatblade_dash";
        const s2RangeX = isGreatblade ? 290 : isGrab ? 260 : 170;
        if (absX < s2RangeX && absY < 54 && self.skill2Cd <= 0 && Math.random() < (isGrab || isGreatblade ? 0.55 : 0.45)) {
          cmd.moveX = dx >= 0 ? 1 : -1;
          if (isGreatblade && absY > 14) {
            cmd.moveY = dy > 0 ? 1 : -1;
          }
          cmd.skill2 = true;
          this.thinkTimer = 0.42;
          return cmd;
        }
        // 近身：普攻起手
        if (absX < 102 && absY < 26) {
          cmd.moveX = dx >= 0 ? 1 : -1;
          cmd.attack = true;
          this.thinkTimer = 0.16;
          return cmd;
        }
        this.thinkTimer = 0.14;
      }

      return cmd;
    }
  }

  StreetArena.FighterAI = FighterAI;
})(window);
