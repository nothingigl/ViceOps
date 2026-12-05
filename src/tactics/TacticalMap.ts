import type { DailyContractRecord, GadgetId, VehicleSetup } from '../types';
import { GADGET_ORDER, GADGET_SPECS } from '../vehicle/Gadgets';
import { TIRE_LABELS, VEHICLE_CLASS_SPECS } from '../vehicle/VehicleSpecs';
import { WORLD_MAP } from '../world/WorldMapData';
import { WEATHER_LABELS } from '../world/WeatherSystem';
import {
  generateDailyContract,
  generateProceduralContracts,
  getTodayDateKey,
  type TacticalContract,
} from './ContractEngine';

export interface TacticalMapCallbacks {
  onBackToMenu: () => void;
  onOpenGarage: () => void;
  onStartFreeCruise: () => void;
  onLaunchContract: (contract: TacticalContract, gadgets: [GadgetId, GadgetId]) => void;
  onGadgetsChange: (gadgets: [GadgetId, GadgetId]) => void;
  onShareDailyResult: (record: DailyContractRecord) => void;
}

const MAP_MIN_X = -560;
const MAP_MAX_X = 560;
const MAP_MIN_Z = -410;
const MAP_MAX_Z = 710;
const MAP_SPAN_X = MAP_MAX_X - MAP_MIN_X;
const MAP_SPAN_Z = MAP_MAX_Z - MAP_MIN_Z;

export class TacticalMap {
  private readonly root: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly creditsEl: HTMLSpanElement;
  private readonly dailySlotEl: HTMLDivElement;
  private readonly contractListEl: HTMLDivElement;
  private readonly briefingTitleEl: HTMLDivElement;
  private readonly briefingDescEl: HTMLParagraphElement;
  private readonly tireAdviceEl: HTMLDivElement;
  private readonly gadgetGridEl: HTMLDivElement;
  private readonly vehicleSummaryEl: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;

  private readonly callbacks: TacticalMapCallbacks;
  private dailyContract: TacticalContract;
  private dailyRecord: DailyContractRecord | null = null;
  private contracts: TacticalContract[] = [];
  /** -1 = Daily Contract selected, 0..2 = standard procedural contract index */
  private selectedIndex = -1;
  private selectedGadgets: [GadgetId, GadgetId] = ['emp', 'smoke'];
  private activeSetup: VehicleSetup | null = null;
  private visible = false;
  private animClock = 0;
  private toastTimeoutId: number | null = null;

  constructor(container: HTMLElement, callbacks: TacticalMapCallbacks) {
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.className = 'tactical-map-screen';
    this.root.innerHTML = `
      <header class="tactical-top">
        <div class="tactical-top-left">
          <button type="button" class="hud-glass hud-action-btn" data-role="back-menu">
            ← Меню
          </button>
          <button type="button" class="hud-glass hud-action-btn" data-role="open-garage">
            3D-Гараж
          </button>
          <button type="button" class="hud-glass hud-action-btn" data-role="free-cruise">
            Свободный круиз
          </button>
        </div>

        <div class="tactical-top-right">
          <div class="hud-glass credits-pill">
            <span class="credits-label">КРЕДИТЫ</span>
            <span class="credits-value" data-role="credits">50 000 ₵</span>
          </div>
          <button type="button" class="hud-glass hud-action-btn" data-role="reroll">
            Обновить контракты
          </button>
        </div>
      </header>

      <div class="garage-toast" data-role="toast"></div>

      <div class="tactical-layout">
        <section class="hud-glass tactical-tablet">
          <div class="tactical-tablet-bar">
            <span class="tactical-kicker">ТАКТИЧЕСКИЙ ПЛАНШЕТ • ПОБЕРЕЖЬЕ VICE COAST</span>
            <div class="tactical-legend">
              <span class="legend-dot legend-dot--start">Старт</span>
              <span class="legend-dot legend-dot--target">Зона цели</span>
              <span class="legend-dot legend-dot--extract">Эвакуация</span>
              <span class="legend-dot legend-dot--patrol">Патрули</span>
            </div>
          </div>
          <div class="tactical-canvas-wrap">
            <canvas class="tactical-canvas" data-role="map-canvas" width="640" height="640"></canvas>
          </div>
        </section>

        <aside class="hud-glass tactical-sidebar">
          <div class="tactical-section">
            <div class="tactical-section-title">КОНТРАКТ ДНЯ (ОФЛАЙН-ЧЕЛЛЕНДЖ)</div>
            <div class="daily-slot" data-role="daily-slot"></div>
          </div>

          <div class="tactical-section">
            <div class="tactical-section-title">ДОСТУПНЫЕ DMZ-КОНТРАКТЫ</div>
            <div class="contract-list" data-role="contract-list"></div>
          </div>

          <div class="tactical-section tactical-briefing">
            <div class="briefing-title" data-role="briefing-title">Операция</div>
            <p class="briefing-desc" data-role="briefing-desc"></p>
            <div class="tire-advice" data-role="tire-advice"></div>
          </div>

          <div class="tactical-section">
            <div class="tactical-section-row">
              <span class="tactical-section-title">ВЫБОР 2 ГАДЖЕТОВ (КЛАВИШИ 1 / 2)</span>
              <span class="tactical-vehicle-mini" data-role="vehicle-summary"></span>
            </div>
            <div class="gadget-picker" data-role="gadget-grid"></div>
          </div>

          <button type="button" class="tactical-launch-btn" data-role="launch-op">
            НАЧАТЬ ОПЕРАЦИЮ →
          </button>
        </aside>
      </div>
    `;

    container.appendChild(this.root);

    const q = <T extends HTMLElement>(sel: string): T => {
      const el = this.root.querySelector<T>(sel);
      if (!el) throw new Error(`TacticalMap element missing: ${sel}`);
      return el;
    };

    this.canvas = q<HTMLCanvasElement>('[data-role="map-canvas"]');
    this.ctx = this.canvas.getContext('2d')!;
    this.creditsEl = q('[data-role="credits"]');
    this.dailySlotEl = q('[data-role="daily-slot"]');
    this.contractListEl = q('[data-role="contract-list"]');
    this.briefingTitleEl = q('[data-role="briefing-title"]');
    this.briefingDescEl = q('[data-role="briefing-desc"]');
    this.tireAdviceEl = q('[data-role="tire-advice"]');
    this.gadgetGridEl = q('[data-role="gadget-grid"]');
    this.vehicleSummaryEl = q('[data-role="vehicle-summary"]');
    this.toastEl = q('[data-role="toast"]');

    q('[data-role="back-menu"]').addEventListener('click', () => callbacks.onBackToMenu());
    q('[data-role="open-garage"]').addEventListener('click', () => callbacks.onOpenGarage());
    q('[data-role="free-cruise"]').addEventListener('click', () => callbacks.onStartFreeCruise());
    q('[data-role="reroll"]').addEventListener('click', () => {
      this.rerollContracts();
    });
    q('[data-role="launch-op"]').addEventListener('click', () => {
      const chosen = this.getSelectedContract();
      if (chosen) {
        callbacks.onLaunchContract(chosen, [this.selectedGadgets[0], this.selectedGadgets[1]]);
      }
    });

    this.canvas.addEventListener('click', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / rect.width) * this.canvas.width;
      const py = ((e.clientY - rect.top) / rect.height) * this.canvas.height;

      let bestIdx: number | null = null;
      let bestDist = 42;

      const checkMarker = (c: TacticalContract, idx: number) => {
        const tx = this.worldToCanvasX(c.targetZone.x);
        const ty = this.worldToCanvasY(c.targetZone.z);
        const d = Math.hypot(px - tx, py - ty);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = idx;
        }
      };

      checkMarker(this.dailyContract, -1);
      this.contracts.forEach((c, idx) => checkMarker(c, idx));

      if (bestIdx !== null) {
        this.selectedIndex = bestIdx;
        this.renderUI();
      }
    });

    this.dailyContract = generateDailyContract(getTodayDateKey());
    this.contracts = generateProceduralContracts(202611);
  }

  public getTodayKey(): string {
    return this.dailyContract.dailyDate ?? getTodayDateKey();
  }

  public rerollContracts(): void {
    this.contracts = generateProceduralContracts(Date.now() & 0xffffff);
    if (this.selectedIndex >= 0) {
      this.selectedIndex = 0;
    }
    this.renderUI();
  }

  public syncState(
    setup: VehicleSetup,
    credits: number,
    dailyRecord: DailyContractRecord | null,
  ): void {
    const today = getTodayDateKey();
    if (this.dailyContract.dailyDate !== today) {
      this.dailyContract = generateDailyContract(today);
    }

    this.activeSetup = setup;
    this.dailyRecord = dailyRecord;
    this.creditsEl.textContent = `${credits.toLocaleString('ru-RU')} ₵`;

    const g0: GadgetId = setup.gadgets[0] ?? 'emp';
    const g1: GadgetId =
      setup.gadgets[1] && setup.gadgets[1] !== g0
        ? setup.gadgets[1]
        : g0 === 'smoke'
          ? 'emp'
          : 'smoke';
    this.selectedGadgets = [g0, g1];

    const spec = VEHICLE_CLASS_SPECS[setup.vehicleClass];
    this.vehicleSummaryEl.textContent = `${spec.displayName} • ${TIRE_LABELS[setup.tireType].name}`;
    this.renderUI();
  }

  public showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.add('is-visible');
    if (this.toastTimeoutId !== null) {
      window.clearTimeout(this.toastTimeoutId);
    }
    this.toastTimeoutId = window.setTimeout(() => {
      this.toastEl.classList.remove('is-visible');
      this.toastTimeoutId = null;
    }, 2800);
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.root.classList.toggle('is-visible', visible);
    this.root.setAttribute('aria-hidden', String(!visible));
    if (visible) {
      this.drawMap();
    }
  }

  public update(dt: number): void {
    if (!this.visible) return;
    this.animClock += dt;
    this.drawMap();
  }

  private getSelectedContract(): TacticalContract {
    if (this.selectedIndex === -1) return this.dailyContract;
    return this.contracts[this.selectedIndex] ?? this.dailyContract;
  }

  private toggleGadget(id: GadgetId): void {
    const [a, b] = this.selectedGadgets;
    if (id === a || id === b) {
      this.selectedGadgets = [b, a];
    } else {
      this.selectedGadgets = [a, id];
    }
    this.callbacks.onGadgetsChange([this.selectedGadgets[0], this.selectedGadgets[1]]);
    this.renderGadgetPicker();
  }

  private renderUI(): void {
    const dc = this.dailyContract;
    const dailySelected = this.selectedIndex === -1;
    const dailyStars = '★'.repeat(dc.stars) + '☆'.repeat(3 - dc.stars);
    const rec = this.dailyRecord;

    this.dailySlotEl.innerHTML = `
      <div class="daily-card ${dailySelected ? 'is-selected' : ''}" data-role="daily-select">
        <div class="contract-card-top">
          <span class="daily-date-badge">📅 ${dc.dailyDate ?? getTodayDateKey()} • ${dailyStars}</span>
          <span class="contract-weather contract-weather--${dc.weather}">${WEATHER_LABELS[dc.weather]}</span>
        </div>
        <div class="contract-card-title">${dc.title}</div>
        <div class="contract-card-meta">
          <span>${dc.district} → ${dc.extractionZone.label}</span>
          <span>⏱ ${dc.timeLimitSec} сек.</span>
          <span class="contract-reward">+${dc.rewardCredits.toLocaleString('ru-RU')} ₵</span>
        </div>
        <div class="daily-record-row">
          <span class="daily-best-text">
            ${
              rec
                ? `🏆 Лучшее время дня: <b>${rec.bestTimeSec.toFixed(1)} сек.</b> (${rec.vehicleName})`
                : 'Рекорд дня ещё не установлен — пройдите контракт!'
            }
          </span>
          ${
            rec
              ? `<button type="button" class="daily-share-btn" data-role="daily-share">Поделиться результатом</button>`
              : ''
          }
        </div>
      </div>
    `;

    this.dailySlotEl
      .querySelector<HTMLDivElement>('[data-role="daily-select"]')
      ?.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('[data-role="daily-share"]')) return;
        this.selectedIndex = -1;
        this.renderUI();
      });

    if (rec) {
      this.dailySlotEl
        .querySelector<HTMLButtonElement>('[data-role="daily-share"]')
        ?.addEventListener('click', (e) => {
          e.stopPropagation();
          this.callbacks.onShareDailyResult(rec);
        });
    }

    this.contractListEl.innerHTML = '';
    this.contracts.forEach((c, idx) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `contract-card ${idx === this.selectedIndex ? 'is-selected' : ''}`;
      const starsStr = '★'.repeat(c.stars) + '☆'.repeat(3 - c.stars);
      card.innerHTML = `
        <div class="contract-card-top">
          <span class="contract-stars contract-stars--${c.stars}">${starsStr}</span>
          <span class="contract-weather contract-weather--${c.weather}">${WEATHER_LABELS[c.weather]}</span>
        </div>
        <div class="contract-card-title">${c.title}</div>
        <div class="contract-card-meta">
          <span>${c.district}</span>
          <span>⏱ ${c.timeLimitSec} сек.</span>
          <span class="contract-reward">+${c.rewardCredits.toLocaleString('ru-RU')} ₵</span>
        </div>
      `;
      card.addEventListener('click', () => {
        this.selectedIndex = idx;
        this.renderUI();
      });
      this.contractListEl.appendChild(card);
    });

    const selected = this.getSelectedContract();
    this.briefingTitleEl.textContent = `${selected.title} • Награда +${selected.rewardCredits.toLocaleString('ru-RU')} ₵`;
    this.briefingDescEl.textContent = selected.description;

    const recName = TIRE_LABELS[selected.recommendedTires].name;
    const curTire = this.activeSetup?.tireType ?? 'slick';
    const curName = TIRE_LABELS[curTire].name;
    const isMatch = curTire === selected.recommendedTires;

    this.tireAdviceEl.className = `tire-advice ${isMatch ? 'is-optimal' : 'is-warning'}`;
    this.tireAdviceEl.innerHTML = isMatch
      ? `<span>✓ Рекомендуемые шины под погоду «${WEATHER_LABELS[selected.weather]}»: <b>${recName}</b> (установлены)</span>`
      : `<span>⚠ Рекомендуются шины: <b>${recName}</b> (сейчас: ${curName})</span>
         <button type="button" class="tire-advice-btn" data-role="quick-garage">Сменить в гараже</button>`;

    const quickGarageBtn = this.tireAdviceEl.querySelector<HTMLButtonElement>(
      '[data-role="quick-garage"]',
    );
    quickGarageBtn?.addEventListener('click', () => this.callbacks.onOpenGarage());

    this.renderGadgetPicker();
    this.drawMap();
  }

  private renderGadgetPicker(): void {
    this.gadgetGridEl.innerHTML = '';
    GADGET_ORDER.forEach((id) => {
      const spec = GADGET_SPECS[id];
      const slotIdx = this.selectedGadgets.indexOf(id);
      const isEquipped = slotIdx >= 0;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `gadget-card ${isEquipped ? 'is-equipped' : ''}`;
      btn.innerHTML = `
        <div class="gadget-card-top">
          <span class="gadget-icon">${spec.icon}</span>
          <span class="gadget-slot-tag">${isEquipped ? `СЛОТ ${slotIdx + 1}` : 'ВЫБРАТЬ'}</span>
        </div>
        <div class="gadget-card-name">${spec.name}</div>
        <div class="gadget-card-desc">${spec.description}</div>
      `;
      btn.addEventListener('click', () => this.toggleGadget(id));
      this.gadgetGridEl.appendChild(btn);
    });
  }

  private worldToCanvasX(x: number): number {
    return ((x - MAP_MIN_X) / MAP_SPAN_X) * this.canvas.width;
  }

  private worldToCanvasY(z: number): number {
    return ((z - MAP_MIN_Z) / MAP_SPAN_Z) * this.canvas.height;
  }

  private worldScale(meters: number): number {
    return (meters / MAP_SPAN_X) * this.canvas.width;
  }

  private drawLandRect(
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    fill: string,
    stroke: string,
    lineW = 1.6,
  ): void {
    const ctx = this.ctx;
    const x = this.worldToCanvasX(minX);
    const y = this.worldToCanvasY(minZ);
    const w = this.worldToCanvasX(maxX) - x;
    const h = this.worldToCanvasY(maxZ) - y;
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineW;
    ctx.strokeRect(x, y, w, h);
  }

  private drawMap(): void {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const pulse = 0.5 + 0.5 * Math.sin(this.animClock * 3.8);

    // 1. Deep Biscayne Bay & Atlantic Ocean water
    ctx.fillStyle = '#041020';
    ctx.fillRect(0, 0, w, h);

    // Subtle tactical grid
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.065)';
    ctx.lineWidth = 1;
    const step = w / 14;
    for (let i = 1; i < 14; i++) {
      ctx.beginPath();
      ctx.moveTo(i * step, 0);
      ctx.lineTo(i * step, h);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, i * step);
      ctx.lineTo(w, i * step);
      ctx.stroke();
    }

    // 2. Decorative Southern Bay Islands (Key Biscayne / Fisher silhouettes matching reference)
    for (const isl of WORLD_MAP.decorativeIslands) {
      ctx.beginPath();
      isl.points.forEach(([px, pz], idx) => {
        const cx = this.worldToCanvasX(px);
        const cy = this.worldToCanvasY(pz);
        if (idx === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      });
      ctx.closePath();
      ctx.fillStyle = '#091a30';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // 3. Playable Landmasses with glowing cyan coastal borders
    const ml = WORLD_MAP.mainlandRect;
    this.drawLandRect(ml.minX, ml.maxX, ml.minZ, ml.maxZ, '#091a30', 'rgba(0, 240, 255, 0.72)', 2);

    const pi = WORLD_MAP.portIslandRect;
    this.drawLandRect(pi.minX, pi.maxX, pi.minZ, pi.maxZ, '#0d223c', 'rgba(0, 240, 255, 0.85)', 2);

    const ob = WORLD_MAP.oceanBeachRect;
    this.drawLandRect(ob.minX, ob.maxX, ob.minZ, ob.maxZ, '#091a30', 'rgba(0, 240, 255, 0.72)', 2);

    const bs = WORLD_MAP.beachSandRect;
    this.drawLandRect(bs.minX, bs.maxX, bs.minZ, bs.maxZ, 'rgba(130, 102, 74, 0.24)', 'rgba(0, 240, 255, 0.48)', 1.4);

    // 4. City Blocks & Port Yards
    for (const blk of WORLD_MAP.blocks) {
      const bx = this.worldToCanvasX(blk.minX);
      const by = this.worldToCanvasY(blk.minZ);
      const bw = this.worldToCanvasX(blk.maxX) - bx;
      const bh = this.worldToCanvasY(blk.maxZ) - by;
      ctx.fillStyle =
        blk.district === 'downtown'
          ? 'rgba(0, 240, 255, 0.14)'
          : blk.district === 'port_yard'
            ? 'rgba(57, 255, 136, 0.12)'
            : 'rgba(18, 42, 72, 0.72)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.22)';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(bx, by, bw, bh);
    }

    // 5. Road Network, Causeway Bridges & Port Links
    for (const road of WORLD_MAP.roads) {
      const isCauseway = road.kind === 'causeway';
      const isMajor = isCauseway || road.kind === 'arterial' || road.kind === 'beach_drive';

      ctx.strokeStyle = isCauseway
        ? 'rgba(0, 248, 255, 0.88)'
        : isMajor
          ? 'rgba(0, 240, 255, 0.54)'
          : 'rgba(0, 210, 255, 0.32)';
      ctx.lineWidth = Math.max(2.5, this.worldScale(road.halfWidth * (isCauseway ? 1.55 : 1.1)));
      ctx.lineCap = 'butt';
      ctx.beginPath();
      if (road.axis === 'x') {
        const y = this.worldToCanvasY(road.fixedCoord);
        ctx.moveTo(this.worldToCanvasX(road.minAlong), y);
        ctx.lineTo(this.worldToCanvasX(road.maxAlong), y);
      } else {
        const x = this.worldToCanvasX(road.fixedCoord);
        ctx.moveTo(x, this.worldToCanvasY(road.minAlong));
        ctx.lineTo(x, this.worldToCanvasY(road.maxAlong));
      }
      ctx.stroke();

      // Causeway glowing inner spine
      if (isCauseway) {
        ctx.strokeStyle = 'rgba(205, 252, 255, 0.65)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }

    // 6. Red Hatched Patrol Sector Polygons (West Mainland Danger Zones)
    for (const poly of WORLD_MAP.patrolPolygons) {
      ctx.save();
      ctx.beginPath();
      let sumX = 0;
      let sumY = 0;
      poly.points.forEach(([px, pz], idx) => {
        const cx = this.worldToCanvasX(px);
        const cy = this.worldToCanvasY(pz);
        sumX += cx;
        sumY += cy;
        if (idx === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      });
      ctx.closePath();
      ctx.fillStyle = `rgba(255, 42, 109, ${0.14 + pulse * 0.08})`;
      ctx.fill();

      // Diagonal danger hatch lines clipped inside polygon
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = 'rgba(255, 42, 109, 0.25)';
      ctx.lineWidth = 1;
      for (let d = -h; d < w + h; d += 9) {
        ctx.beginPath();
        ctx.moveTo(d, 0);
        ctx.lineTo(d + h * 0.6, h);
        ctx.stroke();
      }
      ctx.restore();

      ctx.strokeStyle = `rgba(255, 42, 109, ${0.65 + pulse * 0.25})`;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Danger label badge
      const lx = sumX / poly.points.length;
      const ly = sumY / poly.points.length;
      ctx.fillStyle = 'rgba(18, 6, 16, 0.85)';
      ctx.fillRect(lx - 58, ly - 12, 116, 22);
      ctx.strokeStyle = 'rgba(255, 42, 109, 0.8)';
      ctx.lineWidth = 1;
      ctx.strokeRect(lx - 58, ly - 12, 116, 22);
      ctx.font = '800 9.5px system-ui, sans-serif';
      ctx.fillStyle = '#ff6b98';
      ctx.textAlign = 'center';
      ctx.fillText(`⚠ ${poly.label}`, lx, ly + 3);
      ctx.textAlign = 'left';
      ctx.restore();
    }

    // 7. District Watermarks
    ctx.font = '700 10px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(135, 228, 255, 0.56)';
    ctx.fillText('ДАУНТАУН', this.worldToCanvasX(-245), this.worldToCanvasY(-270));
    ctx.fillText('ЗАЛИВ БИСКЕЙН', this.worldToCanvasX(-35), this.worldToCanvasY(-130));
    ctx.fillText('ПОРТ / ДОКИ', this.worldToCanvasX(42), this.worldToCanvasY(55));
    ctx.fillText('ОУШЕН-БИЧ', this.worldToCanvasX(352), this.worldToCanvasY(-285));

    const selected = this.getSelectedContract();

    // Contract Patrol Sector rings
    for (const sector of selected.patrolSectors) {
      const sx = this.worldToCanvasX(sector.x);
      const sy = this.worldToCanvasY(sector.z);
      const sr = this.worldScale(sector.radius);
      ctx.strokeStyle = `rgba(255, 42, 109, ${0.42 + pulse * 0.25})`;
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 8. Route Path
    const spX = this.worldToCanvasX(selected.spawnPoint.x);
    const spY = this.worldToCanvasY(selected.spawnPoint.z);
    const tgX = this.worldToCanvasX(selected.targetZone.x);
    const tgY = this.worldToCanvasY(selected.targetZone.z);
    const exX = this.worldToCanvasX(selected.extractionZone.x);
    const exY = this.worldToCanvasY(selected.extractionZone.z);

    ctx.strokeStyle = selected.isDaily ? 'rgba(255, 190, 74, 0.85)' : 'rgba(0, 240, 255, 0.78)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(spX, spY);
    ctx.lineTo(tgX, tgY);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(57, 255, 136, 0.82)';
    ctx.beginPath();
    ctx.moveTo(tgX, tgY);
    ctx.lineTo(exX, exY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Start marker
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(spX, spY, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.fillStyle = '#d4e8ff';
    ctx.fillText('СТАРТ', spX + 9, spY + 4);

    // Emerald Extraction Zone
    ctx.strokeStyle = '#39ff88';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(exX, exY, 12 + pulse * 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#39ff88';
    ctx.beginPath();
    ctx.arc(exX, exY, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '800 11px system-ui, sans-serif';
    ctx.fillText('ЭВАКУАЦИЯ', exX + 12, exY + 4);

    // 9. Selectable Contract Target Markers (Magenta Concentric Crosshair for selected!)
    const drawTargetNode = (c: TacticalContract, isSelected: boolean) => {
      const tx = this.worldToCanvasX(c.targetZone.x);
      const ty = this.worldToCanvasY(c.targetZone.z);
      const col = isSelected ? '#e83cff' : c.isDaily ? 'rgba(255, 190, 74, 0.72)' : 'rgba(232, 60, 255, 0.45)';

      if (isSelected) {
        const outerR = 16 + pulse * 4;
        ctx.fillStyle = 'rgba(232, 60, 255, 0.16)';
        ctx.beginPath();
        ctx.arc(tx, ty, outerR, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#e83cff';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(tx, ty, outerR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(tx, ty, 9, 0, Math.PI * 2);
        ctx.stroke();

        // Crosshair ticks
        ctx.beginPath();
        ctx.moveTo(tx - outerR - 4, ty);
        ctx.lineTo(tx + outerR + 4, ty);
        ctx.moveTo(tx, ty - outerR - 4);
        ctx.lineTo(tx, ty + outerR + 4);
        ctx.stroke();
      }

      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(tx, ty, isSelected ? 4.8 : 5.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = isSelected ? '800 11px system-ui, sans-serif' : '600 10.5px system-ui, sans-serif';
      ctx.fillStyle = isSelected ? '#ff9aff' : 'rgba(200, 232, 255, 0.72)';
      const tag = isSelected
        ? `ЗОНА ЦЕЛИ • ${c.district}`
        : c.isDaily
          ? `ДЕНЬ • ${c.district}`
          : `${'★'.repeat(c.stars)} ${c.district}`;
      ctx.fillText(tag, tx + 16, ty - 8);
    };

    this.contracts.forEach((c, idx) => drawTargetNode(c, idx === this.selectedIndex));
    drawTargetNode(this.dailyContract, this.selectedIndex === -1);

    // 10. Subtle Radar Sweep & Telemetry Stamp
    const sweepAngle = (this.animClock * 0.55) % (Math.PI * 2);
    const cx = w * 0.5;
    const cy = h * 0.5;
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.12)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(sweepAngle) * w * 0.72, cy + Math.sin(sweepAngle) * h * 0.72);
    ctx.stroke();

    ctx.font = '700 10px ui-monospace, monospace';
    ctx.fillStyle = 'rgba(57, 255, 136, 0.78)';
    ctx.fillText('СИСТЕМА: ОНЛАЙН • GPS: ДАННЫЕ', 14, h - 12);
  }

  public dispose(): void {
    if (this.toastTimeoutId !== null) {
      window.clearTimeout(this.toastTimeoutId);
    }
    this.root.remove();
  }
}
