(function (global) {
  const NinjaGame = (global.NinjaGame = global.NinjaGame || {});

  /**
   * 2.5D Canvas 渲染器
   * 核心原则：
   *  - 地面阴影渲染在 (x, y)
   *  - 实体身体渲染在 (x, y - z)
   *  - 所有角色、飞行道具、替身木桩严格按 Y 坐标从小到大排序渲染（实现前后纵深遮挡）
   */
  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.width = canvas.width;
      this.height = canvas.height;
      this.envTime = 0;

      // 实时飘动的月夜火光微尘与萤火（增强实时场景层次感）
      this.ambientMotes = [];
      for (let i = 0; i < 24; i++) {
        this.ambientMotes.push({
          x: Math.random() * 1200,
          y: Math.random() * 620,
          vx: (Math.random() - 0.5) * 24,
          vy: -(12 + Math.random() * 24),
          size: 1.4 + Math.random() * 2.6,
          phase: Math.random() * Math.PI * 2,
          warm: i % 3 !== 0,
        });
      }
    }

    _updateAmbient(dt, worldW, worldH) {
      this.envTime += dt;
      for (const m of this.ambientMotes) {
        m.x += (m.vx + Math.sin(this.envTime * 1.5 + m.phase) * 10) * dt;
        m.y += m.vy * dt;
        if (m.y < -20 || m.x < -30 || m.x > worldW + 30) {
          m.x = Math.random() * worldW;
          m.y = worldH + 10 + Math.random() * 30;
        }
      }
    }

    render(game, dt = 1 / 60) {
      const ctx = this.ctx;
      const shake = game.effects.getShakeOffset();
      const cam = game.camera || { x: 0, y: 0, zoom: 1 };
      const arena = NinjaGame.CONFIG.arena;
      const maskW = game.onCover
        ? 0
        : (NinjaGame.CONFIG.camera && NinjaGame.CONFIG.camera.sideMaskWidth) || 0;
      const activeW = Math.max(320, this.width - maskW * 2);
      const worldW = arena.worldWidth || this.width;
      const worldH = arena.worldHeight || this.height;
      const viewW = activeW / cam.zoom;
      const viewH = this.height / cam.zoom;

      this._updateAmbient(dt, worldW, worldH);

      // 将震屏偏移叠加在摄影机坐标上，并限制在有效视野内不超出地图边界
      const rawCamX = cam.x - shake.x / cam.zoom;
      const rawCamY = cam.y - shake.y / cam.zoom;
      const clampedCamX = Math.max(0, Math.min(Math.max(0, worldW - viewW), rawCamX));
      const clampedCamY = Math.max(0, Math.min(Math.max(0, worldH - viewH), rawCamY));

      ctx.clearRect(0, 0, this.width, this.height);

      // ===== 世界空间渲染（裁剪到左右黑边之间的有效视口）=====
      ctx.save();
      if (maskW > 0) {
        ctx.beginPath();
        ctx.rect(maskW, 0, activeW, this.height);
        ctx.clip();
      }
      ctx.translate(maskW, 0);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-clampedCamX, -clampedCamY);

      // 1. 背景与 2.5D 决斗场地板（3 身位 Y 轴）
      this._drawArenaBackground(ctx, game, worldW, worldH);

      // 2. 地面光环特效
      this._drawGroundRings(ctx, game.effects.rings);

      // 3. 残影
      this._drawAfterimages(ctx, game.effects.afterimages);

      // 4. 收集并按 Y 纵深排序渲染实体（角色 + 飞行道具 + 替身木桩）
      const drawables = [];
      for (const f of game.fighters) {
        drawables.push({ y: f.y, draw: () => this._drawFighter(ctx, f, game.showHitboxes) });
      }
      for (const p of game.projectiles) {
        drawables.push({ y: p.y, draw: () => this._drawProjectile(ctx, p, game.showHitboxes) });
      }
      for (const log of game.effects.logs) {
        drawables.push({ y: log.y, draw: () => this._drawLog(ctx, log) });
      }
      for (const sm of game.effects.summons) {
        drawables.push({ y: sm.y - 1, draw: () => this._drawSummonBeast(ctx, sm) });
      }
      for (const pl of game.effects.pillars) {
        drawables.push({ y: pl.y, draw: () => this._drawRockPillar(ctx, pl) });
      }

      drawables.sort((a, b) => a.y - b.y);
      for (const item of drawables) {
        item.draw();
      }

      // 5. 落雷、斩击弧光、粒子、实时飘落竹叶与伤害飘字
      this._drawLightningBolts(ctx, game.effects.bolts);
      this._drawSlashes(ctx, game.effects.slashes);
      this._drawParticles(ctx, game.effects.particles);
      this._drawAmbientForeground(ctx, worldW, worldH);
      this._drawFloatingTexts(ctx, game.effects.floatingTexts);

      ctx.restore();

      // ===== 左右黑边遮罩（收窄摄影机水平视野，带细腻内边缘过渡）=====
      if (maskW > 0) {
        ctx.save();
        ctx.fillStyle = "#060811";
        ctx.fillRect(0, 0, maskW, this.height);
        ctx.fillRect(this.width - maskW, 0, maskW, this.height);

        // 内边缘微弱暗角过渡与细框线
        const leftEdgeGrad = ctx.createLinearGradient(maskW, 0, maskW + 26, 0);
        leftEdgeGrad.addColorStop(0, "rgba(6, 8, 17, 0.72)");
        leftEdgeGrad.addColorStop(1, "rgba(6, 8, 17, 0)");
        ctx.fillStyle = leftEdgeGrad;
        ctx.fillRect(maskW, 0, 26, this.height);

        const rightEdgeGrad = ctx.createLinearGradient(this.width - maskW - 26, 0, this.width - maskW, 0);
        rightEdgeGrad.addColorStop(0, "rgba(6, 8, 17, 0)");
        rightEdgeGrad.addColorStop(1, "rgba(6, 8, 17, 0.72)");
        ctx.fillStyle = rightEdgeGrad;
        ctx.fillRect(this.width - maskW - 26, 0, 26, this.height);

        ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
        ctx.fillRect(maskW - 1, 0, 1.5, this.height);
        ctx.fillRect(this.width - maskW - 0.5, 0, 1.5, this.height);
        ctx.restore();
      }

      // ===== 屏幕空间渲染（奥义暗屏、全屏特写横幅与开局 3 秒倒计时）=====
      if (game.effects.cutIn) {
        ctx.save();
        ctx.fillStyle = "rgba(5, 8, 18, 0.62)";
        ctx.fillRect(0, 0, this.width, this.height);
        this._drawCutIn(ctx, game.effects.cutIn);
        ctx.restore();
      }

      if (!game.onCover && !game.onCharSelect && (game.countdownTimer > 0 || game.fightBannerTimer > 0)) {
        this._drawCountdown(ctx, game.countdownTimer, game.fightBannerTimer);
      }
    }

    _drawArenaBackground(ctx, game, worldW, worldH) {
      const w = worldW;
      const h = worldH;
      const arena = NinjaGame.CONFIG.arena;
      const floorTop = arena.yMin - 28;
      const bleed = 40;

      // 黄昏/月夜忍界天空渐变
      const skyGrad = ctx.createLinearGradient(0, -bleed, 0, floorTop);
      skyGrad.addColorStop(0, "#171c36");
      skyGrad.addColorStop(0.55, "#2d2a4a");
      skyGrad.addColorStop(1, "#6b3a4d");
      ctx.fillStyle = skyGrad;
      ctx.fillRect(-bleed, -bleed, w + bleed * 2, floorTop + bleed);

      // 远景巨月
      ctx.save();
      const moonPulse = 1 + Math.sin(this.envTime * 0.9) * 0.03;
      const moonGrad = ctx.createRadialGradient(w * 0.5, 165, 12, w * 0.5, 165, 86 * moonPulse);
      moonGrad.addColorStop(0, "rgba(255, 245, 200, 0.95)");
      moonGrad.addColorStop(0.55, "rgba(253, 186, 116, 0.45)");
      moonGrad.addColorStop(1, "rgba(253, 186, 116, 0)");
      ctx.fillStyle = moonGrad;
      ctx.beginPath();
      ctx.arc(w * 0.5, 165, 86 * moonPulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 远山剪影
      ctx.fillStyle = "#1c2038";
      ctx.beginPath();
      ctx.moveTo(-bleed, floorTop);
      ctx.lineTo(120, floorTop - 98);
      ctx.lineTo(280, floorTop - 44);
      ctx.lineTo(465, floorTop - 118);
      ctx.lineTo(650, floorTop - 54);
      ctx.lineTo(835, floorTop - 112);
      ctx.lineTo(1020, floorTop - 62);
      ctx.lineTo(w + bleed, floorTop - 92);
      ctx.lineTo(w + bleed, floorTop);
      ctx.closePath();
      ctx.fill();

      // 决斗场后方围栏与灯笼柱（带轻微呼吸摇曳火光）
      ctx.fillStyle = "#29222a";
      ctx.fillRect(-bleed, floorTop - 28, w + bleed * 2, 28);
      ctx.fillStyle = "#4b3838";
      ctx.fillRect(-bleed, floorTop - 32, w + bleed * 2, 5);
      for (let x = 70; x < w; x += 170) {
        const flicker = 0.88 + Math.sin(this.envTime * 3.4 + x * 0.07) * 0.12;
        ctx.fillStyle = "#3b2c2a";
        ctx.fillRect(x - 6, floorTop - 64, 12, 64);
        ctx.fillStyle = "#fb923c";
        ctx.beginPath();
        ctx.ellipse(x, floorTop - 72, 10, 13, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(254, 240, 138, ${0.36 * flicker})`;
        ctx.beginPath();
        ctx.arc(x, floorTop - 72, 22 * flicker, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2.5D 决斗场透视地板
      const floorGrad = ctx.createLinearGradient(0, floorTop, 0, h + bleed);
      floorGrad.addColorStop(0, "#4c433d");
      floorGrad.addColorStop(0.55, "#3a3430");
      floorGrad.addColorStop(1, "#24201f");
      ctx.fillStyle = floorGrad;
      ctx.fillRect(-bleed, floorTop, w + bleed * 2, h - floorTop + bleed);

      // 3 身位 Y 轴清晰分层底色与透视地砖线
      ctx.save();
      const lanes = arena.laneCount || 3;
      const laneH = (arena.yMax - arena.yMin) / lanes;
      for (let i = 0; i < lanes; i++) {
        if (i % 2 === 1) {
          ctx.fillStyle = "rgba(255, 245, 225, 0.035)";
          ctx.fillRect(
            arena.xMin - 24,
            arena.yMin + i * laneH,
            arena.xMax - arena.xMin + 48,
            laneH
          );
        }
      }

      ctx.strokeStyle = "rgba(255, 232, 200, 0.12)";
      ctx.lineWidth = 1.5;

      // 3 个身位的 Y 轴分隔线
      for (let i = 0; i <= lanes; i++) {
        const y = arena.yMin + laneH * i;
        ctx.beginPath();
        ctx.moveTo(arena.xMin - 24, y);
        ctx.lineTo(arena.xMax + 24, y);
        ctx.stroke();
      }

      // 透视纵向线
      const cols = 10;
      const vanishX = w * 0.5;
      for (let i = 0; i <= cols; i++) {
        const topX = arena.xMin + ((arena.xMax - arena.xMin) * i) / cols;
        const botX = vanishX + (topX - vanishX) * 1.16;
        ctx.beginPath();
        ctx.moveTo(topX, floorTop);
        ctx.lineTo(botX, h + bleed);
        ctx.stroke();
      }

      // 决斗场中央忍界徽记圆环
      const centerY = (arena.yMin + arena.yMax) * 0.5;
      ctx.strokeStyle = "rgba(251, 191, 36, 0.18)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(w * 0.5, centerY, 130, 42, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(w * 0.5, centerY, 92, 28, 0, 0, Math.PI * 2);
      ctx.stroke();

      // 左右场地边界界桩与可战斗区域框（直观显示紧凑 X 轴与 3 身位 Y 轴边界）
      const leftBound = arena.xMin - 28;
      const rightBound = arena.xMax + 28;
      ctx.fillStyle = "rgba(180, 83, 9, 0.55)";
      ctx.fillRect(leftBound - 5, arena.yMin - 18, 8, arena.yMax - arena.yMin + 24);
      ctx.fillRect(rightBound - 3, arena.yMin - 18, 8, arena.yMax - arena.yMin + 24);

      ctx.strokeStyle = "rgba(251, 191, 36, 0.25)";
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(
        leftBound,
        arena.yMin,
        rightBound - leftBound,
        arena.yMax - arena.yMin
      );
      ctx.restore();
    }

    _drawAmbientForeground(ctx) {
      ctx.save();
      for (const m of this.ambientMotes) {
        const alpha = 0.28 + Math.sin(this.envTime * 2.4 + m.phase) * 0.18;
        ctx.fillStyle = m.warm
          ? `rgba(253, 186, 116, ${alpha})`
          : `rgba(186, 230, 253, ${alpha * 0.9})`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawFighter(ctx, fighter, showHitboxes) {
      const screenX = fighter.x;
      const screenY = fighter.y - fighter.z;
      const f = fighter.facing;
      const colors = fighter.config.colors;

      // 1. 地面阴影（永远贴在 y 轴地面上，随高度 z 缩放）
      const shadowScale = Math.max(0.42, 1 - fighter.z / 340);
      ctx.save();
      ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
      ctx.beginPath();
      ctx.ellipse(
        fighter.x,
        fighter.y + 4,
        34 * shadowScale,
        12 * shadowScale,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();

      // 脚下 1P/2P 阵营光圈（在 Y 轴混战中一眼分清自己位置）
      ctx.strokeStyle =
        fighter.slot === "p1"
          ? "rgba(56, 189, 248, 0.55)"
          : "rgba(251, 146, 60, 0.55)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(fighter.x, fighter.y + 4, 30, 10, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // 2. 角色本体（矢量忍者骨骼，后续可直接替换为精灵图 drawImage）
      ctx.save();
      ctx.translate(screenX, screenY);

      // 影遁瞬身隐身阶段淡化处理
      if (fighter.state === "skill1" && fighter.config.skill1.type === "shadow_blink" && fighter.stateTimer < fighter.config.skill1.blinkTime) {
        ctx.globalAlpha = 0.2;
      }

      // 无敌闪烁效果
      if (fighter.isInvulnerable() && fighter.state !== "ultimate" && fighter.state !== "dead") {
        ctx.globalAlpha = Math.sin(fighter.animTime * 40) > 0 ? 0.5 : 0.92;
      }

      // 黄保护或霸体金色光晕
      if (fighter.isProtected || fighter.superArmorTimer > 0) {
        ctx.shadowColor = fighter.superArmorTimer > 0 ? "#f59e0b" : "#fde047";
        ctx.shadowBlur = fighter.superArmorTimer > 0 ? 22 : 18;
      }

      // 倒地或死亡旋转
      if (fighter.state === "knockdown" || fighter.state === "dead") {
        ctx.translate(0, -14);
        ctx.rotate(-f * Math.PI * 0.46);
      } else if (fighter.state === "airborne") {
        ctx.translate(0, -40);
        ctx.rotate(-f * 0.35);
        ctx.translate(0, 40);
      } else if (fighter.state === "hitstun") {
        ctx.translate(-f * 6, 0);
        ctx.rotate(-f * 0.14);
      }

      ctx.scale(f, 1);

      const walkCycle =
        fighter.state === "move" ? Math.sin(fighter.animTime * 16) : 0;
      const breath =
        fighter.state === "idle" ? Math.sin(fighter.animTime * 5) * 2.2 : 0;
      const isAttacking =
        fighter.state === "attack" ||
        fighter.state === "skill1" ||
        fighter.state === "skill2" ||
        fighter.state === "ultimate";

      const bodyColor = fighter.hitFlashTimer > 0 ? "#ffffff" : colors.secondary;
      const trimColor = fighter.hitFlashTimer > 0 ? "#ffffff" : colors.primary;

      // 飘动围巾/披风尾巴
      const scarfWave = Math.sin(fighter.animTime * 14) * 7;
      ctx.strokeStyle = colors.scarf;
      ctx.lineWidth = 6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-6, -58 + breath);
      ctx.quadraticCurveTo(-28, -56 + scarfWave, -44, -46 + scarfWave * 1.4);
      ctx.stroke();

      // 双腿
      ctx.strokeStyle = "#111827";
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(-6, -30);
      ctx.lineTo(-10 - walkCycle * 14, -2);
      ctx.moveTo(6, -30);
      ctx.lineTo(10 + walkCycle * 14, -2);
      ctx.stroke();

      // 护腿绷带
      ctx.strokeStyle = trimColor;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-9 - walkCycle * 10, -14);
      ctx.lineTo(-10 - walkCycle * 14, -5);
      ctx.moveTo(9 + walkCycle * 10, -14);
      ctx.lineTo(10 + walkCycle * 14, -5);
      ctx.stroke();

      // 躯干忍服
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.roundRect(-14, -64 + breath, 28, 36, 8);
      ctx.fill();

      // 忍服护甲/腰带
      ctx.fillStyle = trimColor;
      ctx.fillRect(-14, -42 + breath, 28, 7);
      ctx.fillStyle = colors.accent;
      ctx.fillRect(-14, -62 + breath, 28, 4);

      // 头部
      ctx.fillStyle = fighter.hitFlashTimer > 0 ? "#ffffff" : "#fde2c4";
      ctx.beginPath();
      ctx.arc(0, -76 + breath, 13, 0, Math.PI * 2);
      ctx.fill();

      // 忍者头发
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.arc(-2, -80 + breath, 13, Math.PI, Math.PI * 2);
      ctx.lineTo(10, -86 + breath);
      ctx.lineTo(-14, -84 + breath);
      ctx.fill();

      // 护额
      ctx.fillStyle = colors.headband;
      ctx.fillRect(-13, -84 + breath, 26, 6);
      ctx.fillStyle = "#e2e8f0";
      ctx.fillRect(2, -83 + breath, 9, 4);

      // 锐利眼神
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(5, -76 + breath, 5, 2.5);

      // 手臂与武器姿态
      const armReach = isAttacking ? 26 : 12;
      const armHeight = isAttacking ? -54 : -46 + breath;
      ctx.strokeStyle = bodyColor;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(6, -56 + breath);
      ctx.lineTo(armReach, armHeight);
      ctx.stroke();

      // 武器绘制（太刀 / 苦无）
      if (fighter.config.weapon === "katana") {
        ctx.strokeStyle = colors.accent;
        ctx.lineWidth = isAttacking ? 4.5 : 3;
        ctx.beginPath();
        ctx.moveTo(armReach - 2, armHeight);
        ctx.lineTo(armReach + (isAttacking ? 34 : 22), armHeight - (isAttacking ? 12 : 18));
        ctx.stroke();
      } else {
        ctx.fillStyle = "#e2e8f0";
        ctx.beginPath();
        ctx.moveTo(armReach + 18, armHeight - 2);
        ctx.lineTo(armReach + 4, armHeight - 6);
        ctx.lineTo(armReach + 4, armHeight + 4);
        ctx.closePath();
        ctx.fill();
      }

      // 霸体金钟罩光圈（密卷·阴愈伤灭）
      if (fighter.superArmorTimer > 0) {
        ctx.strokeStyle = "rgba(251, 191, 36, 0.9)";
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.ellipse(0, -44, 34, 48, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 技能能量光晕
      if (fighter.state === "skill1" || fighter.state === "skill2" || fighter.state === "ultimate") {
        ctx.strokeStyle = colors.primary;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, -46, 36 + Math.sin(fighter.animTime * 30) * 5, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();

      // 头顶简短状态标签（P1 / P2）
      ctx.save();
      ctx.font = "bold 11px sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = fighter.slot === "p1" ? "#7dd3fc" : "#fdba74";
      ctx.fillText(fighter.slot.toUpperCase(), screenX, screenY - 98);
      ctx.restore();

      // 调试判定框层（按 H 开启：绿=受击框、红=攻击判定框）
      if (showHitboxes) {
        this._drawDebugBox(ctx, fighter.getHurtbox(), "rgba(34, 197, 94, 0.85)", "rgba(34, 197, 94, 0.16)");
        const activeHit = fighter.getDebugActiveHitbox();
        if (activeHit) {
          this._drawDebugBox(ctx, activeHit, "rgba(239, 68, 68, 0.95)", "rgba(239, 68, 68, 0.28)");
        }
      }
    }

    _drawProjectile(ctx, proj, showHitboxes) {
      const sx = proj.x;
      const sy = proj.y - proj.z - 42;

      // 地面阴影
      ctx.save();
      ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
      ctx.beginPath();
      ctx.ellipse(proj.x, proj.y + 2, 26, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(sx, sy);

      if (proj.spec.style === "fireball") {
        // 豪火球渲染
        const grad = ctx.createRadialGradient(0, 0, 6, 0, 0, 36);
        grad.addColorStop(0, "#ffffff");
        grad.addColorStop(0.35, proj.spec.accentColor);
        grad.addColorStop(0.75, proj.spec.color);
        grad.addColorStop(1, "rgba(239, 68, 68, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, 38, 0, Math.PI * 2);
        ctx.fill();
      } else if (proj.spec.style === "hounds") {
        // 通灵·忍犬群高速冲锋渲染（3 只并排奔跑的忍犬）
        ctx.scale(proj.facing, 1);
        const offsets = [
          { dx: 18, dy: 0 },
          { dx: -16, dy: -16 },
          { dx: -12, dy: 16 },
        ];
        for (let i = 0; i < offsets.length; i++) {
          const o = offsets[i];
          const bounce = Math.sin(proj.age * 28 + i * 1.8) * 4;
          ctx.save();
          ctx.translate(o.dx, o.dy + bounce);
          // 速度残影线
          ctx.strokeStyle = "rgba(254, 240, 138, 0.65)";
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(-42, 4);
          ctx.lineTo(-16, 4);
          ctx.stroke();
          // 忍犬身体
          ctx.fillStyle = "#92400e";
          ctx.beginPath();
          ctx.ellipse(0, 6, 20, 11, 0, 0, Math.PI * 2);
          ctx.fill();
          // 忍犬头与耳
          ctx.fillStyle = "#b45309";
          ctx.beginPath();
          ctx.arc(18, 0, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#dc2626";
          ctx.fillRect(10, 4, 5, 8); // 红色护额项圈
          ctx.fillStyle = "#fef08a";
          ctx.fillRect(21, -3, 4, 2.5); // 眼睛
          ctx.restore();
        }
      } else if (proj.spec.style === "shuriken") {
        // 紫影旋转手里剑渲染
        ctx.rotate(proj.age * 24 * proj.facing);
        ctx.shadowColor = proj.spec.color;
        ctx.shadowBlur = 12;
        ctx.fillStyle = proj.spec.accentColor;
        ctx.strokeStyle = proj.spec.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          const ang = (i * Math.PI) / 2;
          const nextAng = ang + Math.PI / 4;
          const x1 = Math.cos(ang) * 24;
          const y1 = Math.sin(ang) * 24;
          const x2 = Math.cos(nextAng) * 7;
          const y2 = Math.sin(nextAng) * 7;
          if (i === 0) ctx.moveTo(x1, y1);
          else ctx.lineTo(x1, y1);
          ctx.lineTo(x2, y2);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#1e1036";
        ctx.beginPath();
        ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // 风刃旋风渲染
        ctx.strokeStyle = proj.spec.color;
        ctx.lineWidth = 4;
        for (let i = 0; i < 4; i++) {
          const offsetY = 26 - i * 18;
          const radiusX = 14 + i * 7 + Math.sin(proj.age * 24 + i) * 4;
          ctx.beginPath();
          ctx.ellipse(0, offsetY, radiusX, 8, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = "rgba(224, 242, 254, 0.35)";
        ctx.beginPath();
        ctx.moveTo(-26, -32);
        ctx.lineTo(26, -32);
        ctx.lineTo(10, 34);
        ctx.lineTo(-10, 34);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      if (showHitboxes) {
        this._drawDebugBox(ctx, proj.getHitbox(), "rgba(249, 115, 22, 0.95)", "rgba(249, 115, 22, 0.24)");
      }
    }

    _drawLog(ctx, log) {
      const sx = log.x;
      const sy = log.y - log.z - 12;
      ctx.save();
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.beginPath();
      ctx.ellipse(log.x, log.y + 2, 18, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = Math.min(1, log.life * 2);
      ctx.translate(sx, sy);
      ctx.rotate(log.rot);
      ctx.fillStyle = "#854d0e";
      ctx.strokeStyle = "#451a03";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-16, -9, 32, 18, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#fde68a";
      ctx.beginPath();
      ctx.ellipse(15, 0, 4, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    _drawRockPillar(ctx, pl) {
      const progress = 1 - pl.life / pl.maxLife;
      const pop = progress < 0.25 ? progress / 0.25 : 1;
      const alpha = Math.min(1, (pl.life / pl.maxLife) * 2.5);
      const h = 92 * pop;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pl.x, pl.y);

      // 地裂阴影
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.beginPath();
      ctx.ellipse(0, 2, 34, 11, 0, 0, Math.PI * 2);
      ctx.fill();

      // 破土尖岩柱（带翠绿查克拉发光裂纹）
      ctx.fillStyle = "#334155";
      ctx.strokeStyle = pl.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-26, 2);
      ctx.lineTo(-16, -h * 0.72);
      ctx.lineTo(0, -h);
      ctx.lineTo(18, -h * 0.68);
      ctx.lineTo(26, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 中央能量裂纹
      ctx.strokeStyle = "#fef08a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -h * 0.85);
      ctx.lineTo(-4, -h * 0.45);
      ctx.lineTo(3, -h * 0.15);
      ctx.stroke();
      ctx.restore();
    }

    _drawLightningBolts(ctx, bolts) {
      for (const b of bolts) {
        const alpha = Math.max(0, b.life / b.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = b.color;
        ctx.shadowColor = b.color;
        ctx.shadowBlur = 22;
        ctx.lineWidth = 7 * alpha + 2;
        ctx.lineCap = "round";

        // 锯齿状天雷柱
        ctx.beginPath();
        ctx.moveTo(b.x, b.y - 380);
        const steps = 8;
        for (let i = 1; i <= steps; i++) {
          const ty = b.y - 380 + (380 * i) / steps;
          const jitter = i === steps ? 0 : (i % 2 === 0 ? -18 : 18) * alpha;
          ctx.lineTo(b.x + jitter, ty);
        }
        ctx.stroke();

        // 中心亮白雷芯
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 3 * alpha + 1;
        ctx.stroke();
        ctx.restore();
      }
    }

    _drawSummonBeast(ctx, sm) {
      const alpha = Math.min(1, (sm.life / sm.maxLife) * 2.2);
      const progress = 1 - sm.life / sm.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(sm.x, sm.y);

      // 地面通灵符文阵
      ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 2, 76, 24, 0, 0, Math.PI * 2);
      ctx.stroke();

      // 通灵兽绘制：蛤蟆吉 / 山椒鱼 / 蓝蛇
      ctx.scale(sm.facing, 1);
      if (sm.visual === "blue_snake") {
        // 蓝蛇（破土盘旋冲刺的青蓝巨蛇）
        const lungeX = 35 + progress * 175;
        ctx.strokeStyle = "#0891b2";
        ctx.lineWidth = 24;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-20, -6);
        ctx.quadraticCurveTo(lungeX * 0.45, -74, lungeX, -32);
        ctx.stroke();

        ctx.strokeStyle = "#22d3ee";
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.moveTo(-16, -6);
        ctx.quadraticCurveTo(lungeX * 0.45, -74, lungeX, -32);
        ctx.stroke();

        // 蛇头与獠牙
        ctx.fillStyle = "#0e7490";
        ctx.beginPath();
        ctx.ellipse(lungeX + 12, -32, 24, 14, 0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        ctx.arc(lungeX + 18, -37, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(lungeX + 26, -28);
        ctx.lineTo(lungeX + 36, -20);
        ctx.lineTo(lungeX + 22, -22);
        ctx.closePath();
        ctx.fill();
      } else if (sm.visual === "salamander") {
        // 山椒鱼（紫色巨型通灵兽 + 宽范围毒雾）
        ctx.translate(10, -4);
        ctx.fillStyle = "#6b21a8";
        ctx.beginPath();
        ctx.ellipse(-8, -28, 46, 24, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#a855f7";
        ctx.beginPath();
        ctx.ellipse(26, -34, 24, 18, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        ctx.arc(34, -40, 5, 0, Math.PI * 2);
        ctx.fill();

        if (progress > 0.1 && progress < 0.85) {
          const mistGrad = ctx.createRadialGradient(110, -32, 16, 110, -32, 128);
          mistGrad.addColorStop(0, "rgba(216, 180, 254, 0.82)");
          mistGrad.addColorStop(0.55, "rgba(147, 51, 234, 0.6)");
          mistGrad.addColorStop(1, "rgba(107, 33, 168, 0)");
          ctx.fillStyle = mistGrad;
          ctx.beginPath();
          ctx.ellipse(110, -32, 128, 54, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        const hopY = -Math.sin(Math.min(1, progress * 2.5) * Math.PI) * 26;
        ctx.translate(16 + progress * 22, hopY);

        ctx.fillStyle = "#ea580c";
        ctx.beginPath();
        ctx.ellipse(0, -34, 42, 30, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fef08a";
        ctx.beginPath();
        ctx.ellipse(10, -24, 28, 18, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#7c2d12";
        ctx.fillRect(-26, -42, 20, 12);
        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        ctx.arc(24, -52, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(22, -54, 7, 3);

        if (progress > 0.12 && progress < 0.78) {
          const waveLen = 70 + progress * 170;
          const waveGrad = ctx.createLinearGradient(34, -36, 34 + waveLen, -36);
          waveGrad.addColorStop(0, "rgba(224, 242, 254, 0.95)");
          waveGrad.addColorStop(0.5, "rgba(56, 189, 248, 0.85)");
          waveGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
          ctx.fillStyle = waveGrad;
          ctx.beginPath();
          ctx.ellipse(34 + waveLen * 0.5, -36, waveLen * 0.5, 28, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    }

    _drawAfterimages(ctx, afterimages) {
      for (const a of afterimages) {
        const alpha = (a.life / a.maxLife) * 0.45;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(a.x, a.y - a.z);
        ctx.fillStyle = a.color;
        ctx.beginPath();
        ctx.roundRect(-14, -64, 28, 60, 8);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, -76, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    _drawGroundRings(ctx, rings) {
      for (const r of rings) {
        const alpha = Math.max(0, r.life / r.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 4 * alpha + 1;
        ctx.beginPath();
        ctx.ellipse(r.x, r.y - r.z, r.radius, r.radius * r.depthRatio, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    _drawSlashes(ctx, slashes) {
      for (const s of slashes) {
        const alpha = Math.max(0, s.life / s.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(s.x, s.y - s.z);
        ctx.scale(s.facing, 1);
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.style === "heavySlash" ? 9 : 6;
        ctx.lineCap = "round";
        ctx.shadowColor = s.color;
        ctx.shadowBlur = 12;

        ctx.beginPath();
        if (s.style === "upperSlash") {
          ctx.arc(-8, 12, s.radius, -Math.PI * 0.72, Math.PI * 0.15);
        } else {
          ctx.arc(-14, 0, s.radius, -Math.PI * 0.42, Math.PI * 0.42);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    _drawParticles(ctx, particles) {
      for (const p of particles) {
        const alpha = Math.max(0, p.life / p.maxLife);
        ctx.save();
        ctx.globalAlpha = p.isSmoke ? alpha * 0.65 : alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y - p.z, p.size * (p.isSmoke ? 1.4 - alpha * 0.4 : alpha), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    _drawFloatingTexts(ctx, texts) {
      for (const t of texts) {
        const alpha = Math.max(0, Math.min(1, (t.life / t.maxLife) * 1.6));
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `900 ${Math.round(20 * t.scale)}px "Segoe UI", sans-serif`;
        ctx.textAlign = "center";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "rgba(0,0,0,0.85)";
        ctx.strokeText(t.text, t.x, t.y - t.z);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, t.x, t.y - t.z);
        ctx.restore();
      }
    }

    _drawCutIn(ctx, cutIn) {
      const w = this.width;
      const h = this.height;
      const progress = 1 - cutIn.timer / cutIn.duration;
      const slide = Math.min(1, progress * 4.5);

      ctx.save();
      // 动感斜切奥义横幅
      const bandY = h * 0.36;
      const bandH = 140;
      const grad = ctx.createLinearGradient(0, bandY, w, bandY + bandH);
      grad.addColorStop(0, "#0f172a");
      grad.addColorStop(0.5, cutIn.color);
      grad.addColorStop(1, "#0f172a");

      ctx.fillStyle = grad;
      ctx.globalAlpha = 0.92;
      ctx.fillRect(0, bandY, w, bandH);

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, bandY, w, 4);
      ctx.fillRect(0, bandY + bandH - 4, w, 4);

      // 文字滑入
      const textX = w * 0.5 + (1 - slide) * (cutIn.side === "p1" ? -260 : 260);
      ctx.globalAlpha = 1;
      ctx.textAlign = "center";
      ctx.font = "900 18px sans-serif";
      ctx.fillStyle = "#fef08a";
      ctx.fillText(cutIn.fighterName, textX, bandY + 46);

      ctx.font = "italic 900 46px sans-serif";
      ctx.lineWidth = 6;
      ctx.strokeStyle = "rgba(0,0,0,0.75)";
      ctx.strokeText(cutIn.title, textX, bandY + 104);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(cutIn.title, textX, bandY + 104);
      ctx.restore();
    }

    _drawCountdown(ctx, countdownTimer, fightBannerTimer) {
      const cx = this.width * 0.5;
      const cy = this.height * 0.45;
      ctx.save();

      if (countdownTimer > 0) {
        const num = Math.ceil(countdownTimer);
        const frac = countdownTimer - Math.floor(countdownTimer); // 1 -> 0
        const progress = 1 - frac; // 0 -> 1 within each second
        const scale = 1.5 - Math.min(1, progress * 3.5) * 0.5;

        // 柔和聚焦横幅条
        ctx.fillStyle = "rgba(7, 10, 22, 0.42)";
        ctx.fillRect(0, cy - 82, this.width, 164);

        // 扩散能量光环
        ctx.strokeStyle = `rgba(251, 191, 36, ${Math.max(0, 0.85 - progress * 0.85)})`;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(cx, cy + 8, 46 + progress * 95, 0, Math.PI * 2);
        ctx.stroke();

        // 顶部提示文字
        ctx.textAlign = "center";
        ctx.font = "900 18px sans-serif";
        ctx.fillStyle = "#fde68a";
        ctx.fillText("READY · 准备迎战", cx, cy - 48);

        // 巨型倒数数字 3 -> 2 -> 1
        ctx.translate(cx, cy + 36);
        ctx.scale(scale, scale);
        ctx.font = 'italic 900 108px "Segoe UI", sans-serif';
        ctx.lineWidth = 10;
        ctx.strokeStyle = "rgba(15, 23, 42, 0.92)";
        ctx.strokeText(String(num), 0, 0);

        const grad = ctx.createLinearGradient(0, -80, 0, 10);
        grad.addColorStop(0, "#ffffff");
        grad.addColorStop(0.5, "#fef08a");
        grad.addColorStop(1, "#f97316");
        ctx.fillStyle = grad;
        ctx.shadowColor = "rgba(249, 115, 22, 0.8)";
        ctx.shadowBlur = 24;
        ctx.fillText(String(num), 0, 0);
      } else if (fightBannerTimer > 0) {
        const ratio = fightBannerTimer / 0.7; // 1 -> 0
        const alpha = Math.min(1, ratio * 2.2);
        const scale = 1.35 - Math.min(1, (1 - ratio) * 4) * 0.35;

        ctx.globalAlpha = alpha;
        const bandGrad = ctx.createLinearGradient(0, cy - 58, this.width, cy + 58);
        bandGrad.addColorStop(0, "rgba(15, 23, 42, 0)");
        bandGrad.addColorStop(0.25, "rgba(234, 88, 12, 0.78)");
        bandGrad.addColorStop(0.5, "rgba(245, 158, 11, 0.88)");
        bandGrad.addColorStop(0.75, "rgba(234, 88, 12, 0.78)");
        bandGrad.addColorStop(1, "rgba(15, 23, 42, 0)");
        ctx.fillStyle = bandGrad;
        ctx.fillRect(0, cy - 58, this.width, 116);

        ctx.translate(cx, cy + 20);
        ctx.scale(scale, scale);
        ctx.textAlign = "center";
        ctx.font = 'italic 900 68px "Segoe UI", sans-serif';
        ctx.lineWidth = 8;
        ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
        ctx.strokeText("FIGHT! 决斗开始", 0, 0);
        ctx.fillStyle = "#ffffff";
        ctx.shadowColor = "rgba(254, 240, 138, 0.95)";
        ctx.shadowBlur = 20;
        ctx.fillText("FIGHT! 决斗开始", 0, 0);
      }

      ctx.restore();
    }

    _drawDebugBox(ctx, box, strokeColor, fillColor) {
      ctx.save();
      // 地面 Y 轴纵深范围投影
      ctx.strokeStyle = strokeColor;
      ctx.fillStyle = fillColor;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(box.x1, box.y - box.depthY, box.x2 - box.x1, box.depthY * 2);

      // 立体高度投影
      ctx.setLineDash([]);
      const topY = box.y - box.maxZ;
      const height = Math.max(8, box.maxZ - box.minZ);
      ctx.fillRect(box.x1, topY, box.x2 - box.x1, height);
      ctx.strokeRect(box.x1, topY, box.x2 - box.x1, height);
      ctx.restore();
    }
  }

  NinjaGame.Renderer = Renderer;
})(window);
