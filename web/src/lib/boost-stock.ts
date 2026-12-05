import { getSettings, setSetting } from "./settings";
import { getVeyraBalance, veyraKeyConfigured, VEYRA_TOKEN_PRICE_EUR, type VeyraConfig, type VeyraProduct } from "./veyra-boost";
import { getSubsavrProvider, subsavrConfigured, ssBalanceEurCents } from "./subsavr";
import { ssBoostCatalogue, monthsToSsDuration, type SsBoostDuration } from "./subsavr-boost";

/**
 * TRẠNG THÁI STOCK BOOST 2 NGUỒN API (Tín lệnh 2026-12-02 20:56:
 * boost lấy từ Veyra + SubSavr, tự đổi nguồn khi một bên hết, cả
 * hai hết thì duration "TẠM HẾT HÀNG" và TỰ HỒI khi có stock lại;
 * lệnh 2026-12-02 21:31: BỎ KHO TOKEN — shop chỉ còn nguồn API,
 * tầng này KHÔNG đọc kho nữa).
 *
 * Tín hiệu stock THẬT của từng nguồn (không đoán, không hardcode):
 * - Veyra: API KHÔNG có endpoint đọc stock. Hai tín hiệu THẬT,
 *   đều không tốn tiền mua thử: (a) SỐ DƯ — GET /balance miễn
 *   phí; số dư < giá 1 token của sản phẩm thì CHẮC CHẮN không
 *   mua được -> "out" (balance), đọc lại mỗi lần refresh nên
 *   nạp tiền là tự hồi ngay; (b) kết quả MUA THẬT trong fulfil:
 *   POST /orders trả 409 out_of_stock / 404 product_unavailable
 *   = hết, mua được = còn — fulfil ghi lại ngay qua
 *   markVeyraBoostStock. Trạng thái "in" DÍNH (không tự hết) —
 *   chỉ một lần mua thật thất bại vì stock mới lật xuống "out".
 *   Trạng thái "out" (không phải vì số dư) quá hạn re-probe
 *   (30 phút) thì lùi về "unknown" ở lần refresh kế: bề mặt bán
 *   mở lại và lần fulfil thật tiếp theo học lại trạng thái
 *   (trước đây probe bằng cách MUA THỬ 1 token vào kho — kho đã
 *   bỏ nên không mua thử nữa, tránh kẹt tiền vào token không
 *   ai dùng).
 * - SubSavr: GET /boosts/catalogue công bố available +
 *   available_boosts theo duration + GET /balance (số dư Store
 *   Balance — hết dư thì có stock cũng không đặt được nên tính là
 *   không khả dụng, lý do "balance"). Đọc lại mỗi lần refresh.
 *
 * Trạng thái lưu ở Setting `boost_stock_state` (JSON). Mọi bề mặt
 * bán chỉ ĐỌC trạng thái đã lưu (không gọi provider đồng bộ); quá
 * hạn 10 phút thì kích refresh NỀN.
 *
 * CỔNG BÁN FAIL-CLOSED THEO BẰNG CHỨNG (sửa 2026-12-04 21:35 —
 * Tín bắt lỗi: cả 2 nguồn hết tiền mà web vẫn cho đặt đơn):
 * - Một nguồn CHỈ được tính là còn giao được khi có BẰNG CHỨNG
 *   DƯƠNG còn hạn (≤ 30 phút): SubSavr "in" từ catalogue+số dư
 *   của lần probe gần nhất; Veyra "in" học từ fulfil thật, hoặc
 *   bằng chứng SỐ DƯ còn hạn cho thấy mua đủ số token cần.
 *   "unknown" (chưa từng có bằng chứng / re-probe) KHÔNG còn tự
 *   động coi là còn hàng như trước — đó chính là lỗ hổng làm
 *   cổng trượt: trạng thái lưu chỉ cần không phải "out" là web
 *   bán tiếp dù số dư 2 nguồn đã cạn.
 * - Đường TẠO ĐƠN luôn chờ refresh thật khi bằng chứng quá 60
 *   giây rồi mới quyết (xem createPuniBoostOrder) — quyết định
 *   tiền không bao giờ dựa trên trạng thái cũ.
 * - Ngoại lệ duy nhất giữ fail-open: khi KHÔNG nguồn nào được
 *   cấu hình ở tầng này (môi trường chưa nối nguồn fulfil) thì
 *   tầng này không có căn cứ chặn — như hành vi cũ.
 *
 * CHỌN NGUỒN FULFIL TỰ ĐỘNG (Tín lệnh 2026-12-04 21:42): nguồn
 * được xếp theo GIÁ GỐC hiện hành lấy từ probe (SubSavr: giá
 * catalogue sống; Veyra: API không có endpoint giá — giá cố
 * định theo tài liệu của họ, đối chiếu qua unit_price trong
 * mọi response tạo đơn) — RẺ NHẤT TRƯỚC; hoà giá/chưa rõ giá
 * thì SubSavr trước (Tín: "lấy nguồn boost bên Sub luôn").
 */

export const BOOST_STOCK_SETTING_KEY = "boost_stock_state";
const REFRESH_STALE_MS = 10 * 60_000;
/* Re-probe Veyra khi đang "out": 30 phút — quá hạn này trạng
 * thái lùi về "unknown" (mở bán lại), lần fulfil thật kế tiếp sẽ
 * học lại trạng thái thật (mua được -> "in"; 409/402 -> "out"
 * tiếp). Đổi lại trạng thái TỰ HỒI nhanh sau khi chủ shop nạp
 * số dư / Veyra có hàng lại (yêu cầu "tự hồi" của Tín) mà không
 * tốn tiền mua thử vào kho như trước. */
const VEYRA_REPROBE_MS = 30 * 60_000;

export interface BoostSourceState {
  state: "in" | "out" | "unknown";
  /** Mốc thời gian trạng thái được xác lập gần nhất. */
  at: number;
  /** Trường cũ (mốc probe Veyra thời còn kho) — chỉ còn trong
   *  JSON đã lưu, không còn được ghi/cập nhật. */
  probeAt?: number;
  reason?: string;
  /** SubSavr: số boost còn giao được theo catalogue (null = không rõ). */
  availableBoosts?: number | null;
  unitPriceEurCents?: number | null;
}

export interface BoostStockState {
  v: 1;
  refreshedAt: number;
  veyra: Record<VeyraProduct, BoostSourceState>;
  subsavr: Record<SsBoostDuration, BoostSourceState>;
  /** Bằng chứng số dư Veyra từ lần refresh đọc thành công gần
   *  nhất (EUR + mốc đọc) — cổng suy ra số boost mua được THẬT
   *  từ số tiền còn; quá 30 phút thì bằng chứng hết hạn. */
  veyraBalanceEur?: number | null;
  veyraBalanceAt?: number;
  /** Nguồn đã cấu hình VÀ kiểm chứng liên lạc được ở lần
   *  refresh gần nhất. Cổng fail-closed chỉ áp trên nguồn đã
   *  cấu hình: nguồn chưa cấu hình/không liên lạc được không
   *  phải căn cứ để chặn (cũng không được tính là còn hàng). */
  veyraConfigured?: boolean;
  subsavrConfigured?: boolean;
  /** Bằng chứng SỐ DƯ SubSavr (EUR cents + mốc đọc) từ lần
   *  refresh đọc thành công gần nhất — CÙNG một lượt probe với
   *  trạng thái boost ở trên, KHÔNG có chu kỳ probe riêng. Cổng
   *  fail-closed của đơn TRANG TRÍ (lib/subsavr-gate) đọc đúng
   *  bằng chứng này: quá 30 phút = hết hạn, không tính là còn
   *  giao được. Đọc hỏng thì GIỮ bằng chứng cũ (tự hết hạn theo
   *  TTL ở tầng cổng) như bằng chứng số dư Veyra. */
  subsavrBalanceEurCents?: number | null;
  subsavrBalanceAt?: number;
}

const unknownState = (): BoostSourceState => ({ state: "unknown", at: 0 });

function defaultState(): BoostStockState {
  return {
    v: 1,
    refreshedAt: 0,
    veyra: { "1month": unknownState(), "3month": unknownState() },
    subsavr: { "1m": unknownState(), "3m": unknownState() },
  };
}

export function productForMonths(months: number): VeyraProduct {
  return months === 3 ? "3month" : "1month";
}

export async function readBoostStockState(): Promise<BoostStockState | null> {
  try {
    const s = await getSettings();
    const raw = s[BOOST_STOCK_SETTING_KEY];
    if (!raw) return null;
    const j = JSON.parse(raw) as BoostStockState;
    if (!j || j.v !== 1 || !j.veyra || !j.subsavr) return null;
    return j;
  } catch {
    return null;
  }
}

async function writeBoostStockState(st: BoostStockState): Promise<void> {
  await setSetting(BOOST_STOCK_SETTING_KEY, JSON.stringify(st));
}

/** Fulfil học được trạng thái Veyra từ một lần mua thật -> ghi lại
 *  ngay (mua hụt 409 = out; mua được = in). */
export async function markVeyraBoostStock(product: VeyraProduct, state: "in" | "out", reason: string): Promise<void> {
  try {
    const st = (await readBoostStockState()) ?? defaultState();
    st.veyra[product] = { state, at: Date.now(), probeAt: st.veyra[product]?.probeAt, reason };
    await writeBoostStockState(st);
  } catch { /* ghi trạng thái là phụ — không làm hỏng fulfil */ }
}

export async function markSubsavrBoostStock(duration: SsBoostDuration, state: "in" | "out", reason: string): Promise<void> {
  try {
    const st = (await readBoostStockState()) ?? defaultState();
    st.subsavr[duration] = { ...st.subsavr[duration], state, at: Date.now(), reason };
    await writeBoostStockState(st);
  } catch { /* như trên */ }
}

/* ---------------- Refresh ---------------- */

let refreshInFlight: Promise<BoostStockState> | null = null;

/** Làm mới trạng thái stock từ tín hiệu thật của 2 nguồn. Chạy
 *  đồng thời nhiều lần -> dùng chung 1 lượt. deps.veyraCfg chỉ
 *  dùng cho test (mock Veyra) khi đọc SỐ DƯ; force giữ cho
 *  caller cũ. */
export function refreshBoostStock(deps?: { veyraCfg?: unknown; force?: boolean }): Promise<BoostStockState> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = doRefreshBoostStock(deps).finally(() => { refreshInFlight = null; });
  return refreshInFlight;
}

async function doRefreshBoostStock(deps?: { veyraCfg?: unknown; force?: boolean }): Promise<BoostStockState> {
  const st = (await readBoostStockState()) ?? defaultState();
  const now = Date.now();

  /* --- SubSavr: catalogue + balance --- */
  try {
    const provider = await getSubsavrProvider();
    if (!subsavrConfigured(provider)) {
      st.subsavrConfigured = false;
      /* Nguồn chưa cấu hình: bằng chứng số dư = không có (ghi
       * mốc đã kiểm để tầng cổng phân biệt "chưa từng đọc" với
       * "đã kiểm, nguồn chưa nối" — quyết chặn hay không do
       * tầng cổng tự xét theo Provider, không dựa vào đây). */
      st.subsavrBalanceEurCents = null;
      st.subsavrBalanceAt = now;
      for (const d of ["1m", "3m"] as SsBoostDuration[]) {
        st.subsavr[d] = { state: "out", at: now, reason: "not_configured" };
      }
    } else {
      /* Số dư đọc TRƯỚC và ĐỘC LẬP với catalogue boost: một lần
       * catalogue boost lỗi (404/mạng) không được phép nuốt mất
       * bằng chứng số dư — cổng trang trí (lib/subsavr-gate)
       * sống nhờ đúng bằng chứng này. Đọc được -> ghi ngay vào
       * state (state được ghi xuống ở cuối refresh kể cả khi
       * phần catalogue dưới ném lỗi); đọc hỏng -> giữ bằng
       * chứng cũ cho nó tự hết hạn theo TTL. */
      const balanceCents = await ssBalanceEurCents(provider).catch(() => null);
      if (balanceCents != null) {
        st.subsavrBalanceEurCents = balanceCents;
        st.subsavrBalanceAt = now;
      }
      const entries = await ssBoostCatalogue(provider);
      /* Đọc được catalogue = đã liên lạc + xác thực được nguồn
       * ở lượt này -> nguồn tính là đã cấu hình cho cổng bán. */
      st.subsavrConfigured = true;
      for (const d of ["1m", "3m"] as SsBoostDuration[]) {
        const e = entries.find((x) => x.duration === d);
        if (!e) {
          st.subsavr[d] = { state: "out", at: now, reason: "hidden" };
        } else if (!e.available || e.status.toLowerCase() !== "active") {
          st.subsavr[d] = { state: "out", at: now, reason: "paused", availableBoosts: e.availableBoosts, unitPriceEurCents: e.unitPriceEurCents };
        } else if (e.availableBoosts != null && e.availableBoosts < 2) {
          st.subsavr[d] = { state: "out", at: now, reason: "stock_0", availableBoosts: e.availableBoosts, unitPriceEurCents: e.unitPriceEurCents };
        } else if (balanceCents != null && balanceCents < (e.unitPriceEurCents ?? 1)) {
          st.subsavr[d] = { state: "out", at: now, reason: "balance", availableBoosts: e.availableBoosts, unitPriceEurCents: e.unitPriceEurCents };
        } else {
          /* Trần giao được THẬT = min(stock catalogue, số boost
           * MUA ĐƯỢC bằng số dư hiện tại) — trước đây chỉ chặn
           * khi số dư < giá 1 đơn vị nên đơn lớn vẫn qua cổng
           * rồi chết giữa chừng ở fulfil. */
          let cap = e.availableBoosts;
          if (balanceCents != null && e.unitPriceEurCents != null && e.unitPriceEurCents > 0) {
            const affordable = Math.floor(balanceCents / e.unitPriceEurCents) * (e.unitBoosts || 2);
            cap = cap == null ? affordable : Math.min(cap, affordable);
          }
          st.subsavr[d] = { state: "in", at: now, availableBoosts: cap, unitPriceEurCents: e.unitPriceEurCents };
        }
      }
    }
  } catch {
    /* Lỗi đọc SubSavr (mạng/429/503): GIỮ trạng thái cũ — không
     * lật lung tung vì một lần đọc hỏng — nhưng lượt này nguồn
     * KHÔNG được kiểm chứng nên không tính là nguồn đã cấu hình
     * cho cổng (trạng thái cũ quá hạn bằng chứng cũng tự hết
     * hiệu lực ở getBoostAvailability). */
    st.subsavrConfigured = false;
  }

  /* --- Veyra: KHÔNG probe mua thử nữa (kho đã bỏ — mua thử là
   * kẹt tiền). Tín hiệu số dư MIỄN PHÍ trước: số dư < giá 1
   * token -> chắc chắn "out" (balance) với mốc mới. Ngoài ca
   * đó, trạng thái học từ fulfil thật (markVeyraBoostStock);
   * "out" quá hạn re-probe thì lùi về "unknown" để mở bán lại,
   * lần fulfil thật kế tiếp học lại trạng thái thật. --- */
  /* Đã cấu hình = có API key trong Setting (hoặc test truyền
   * cfg tường minh). Lưu vào state để cổng bán biết nguồn này
   * thuộc diện phải chịu cổng fail-closed. */
  st.veyraConfigured = deps?.veyraCfg != null
    ? true
    : await veyraKeyConfigured().catch(() => false);
  let veyraBalance: number | null = null;
  try {
    const b = await getVeyraBalance(deps?.veyraCfg as Partial<VeyraConfig> | undefined);
    if (Number.isFinite(b.balance)) veyraBalance = b.balance;
  } catch { /* không đọc được số dư (thiếu key/mạng) -> bỏ qua tín hiệu này */ }
  if (veyraBalance != null) {
    /* Bằng chứng số dư cho cổng + cho trần mua ở fulfil. Đọc
     * hỏng thì GIỮ bằng chứng cũ — nó tự hết hạn sau 30 phút ở
     * tầng availability, không cần xoá tay. */
    st.veyraBalanceEur = veyraBalance;
    st.veyraBalanceAt = now;
  }
  for (const product of ["1month", "3month"] as VeyraProduct[]) {
    const cur = st.veyra[product] ?? unknownState();
    if (veyraBalance != null && veyraBalance < VEYRA_TOKEN_PRICE_EUR[product]) {
      st.veyra[product] = { state: "out", at: now, reason: "balance" };
      continue;
    }
    if (cur.state !== "out") continue;
    // Đã nạp đủ số dư (đọc được và >= giá token) -> lý do "balance"
    // hết hiệu lực ngay, mở lại cho fulfil học lại. Các "out" còn
    // lại (kể cả balance khi KHÔNG đọc được số dư) chờ quá hạn
    // re-probe mới lùi về "unknown" — tránh lật trạng thái lung
    // tung vì một lần đọc hỏng.
    if ((cur.reason === "balance" && veyraBalance != null) || now - cur.at > VEYRA_REPROBE_MS) {
      st.veyra[product] = { state: "unknown", at: now, reason: "reprobe_due" };
    }
  }

  st.refreshedAt = now;
  await writeBoostStockState(st).catch(() => {});
  return st;
}

/* ---------------- Availability ---------------- */

export interface BoostAvailability {
  available: boolean;
  /** Tổng số boost giao được đã biết; null = có nguồn không trần (Veyra còn hàng). */
  capacityBoosts: number | null;
  veyra: BoostSourceState;
  subsavr: BoostSourceState;
}

/* Bằng chứng dương chỉ còn hạn 30 phút: quá hạn mà chưa probe
 * lại được thì KHÔNG tính là còn hàng nữa (fail-closed). Các bề
 * mặt đọc tự kích refresh nền khi state quá 10 phút và đường
 * tạo đơn luôn chờ refresh khi quá 60 giây nên trong vận hành
 * bình thường bằng chứng luôn tươi. */
const EVIDENCE_TTL_MS = 30 * 60_000;

/** Số boost mua được bằng số dư Veyra theo bằng chứng đã lưu
 *  (null = không có bằng chứng số dư còn hạn). 1 token = 2
 *  boost, giá token theo bảng giá cố định của Veyra. */
export function getVeyraAffordableBoosts(st: BoostStockState | null, product: VeyraProduct, now = Date.now()): number | null {
  if (!st || st.veyraBalanceEur == null || st.veyraBalanceAt == null) return null;
  if (now - st.veyraBalanceAt > EVIDENCE_TTL_MS) return null;
  return Math.floor(st.veyraBalanceEur / VEYRA_TOKEN_PRICE_EUR[product]) * 2;
}

/**
 * Duration còn bán được không (cho tổng số boost yêu cầu) —
 * FAIL-CLOSED THEO BẰNG CHỨNG (xem đầu file): mỗi nguồn đã cấu
 * hình chỉ đóng góp sức giao khi có bằng chứng dương còn hạn;
 * "unknown"/bằng chứng hết hạn đóng góp 0. Không nguồn nào được
 * cấu hình ở tầng này -> giữ hành vi cũ (không chặn). Đọc trạng
 * thái đã lưu; trạng thái quá hạn -> kích refresh nền (không
 * chờ) — riêng đường tạo đơn có chờ refresh thật trước khi gọi
 * hàm này (createPuniBoostOrder).
 */
export async function getBoostAvailability(months: number, totalBoosts = 2): Promise<BoostAvailability> {
  try {
    const product = productForMonths(months);
    const duration = monthsToSsDuration(months);
    const st = await readBoostStockState();
    if (!st || Date.now() - st.refreshedAt > REFRESH_STALE_MS) {
      void refreshBoostStock().catch(() => {});
    }
    const veyra = st?.veyra[product] ?? unknownState();
    const subsavr = st?.subsavr[duration] ?? unknownState();
    if (!st) return { available: true, capacityBoosts: null, veyra, subsavr };
    const now = Date.now();
    const veyraCfgd = st.veyraConfigured !== false;
    const ssCfgd = st.subsavrConfigured !== false;
    if (!veyraCfgd && !ssCfgd) {
      return { available: true, capacityBoosts: null, veyra, subsavr };
    }
    let capacity = 0;
    let unbounded = false;
    if (veyraCfgd) {
      const affordable = getVeyraAffordableBoosts(st, product, now);
      if (veyra.state === "in" && now - veyra.at <= EVIDENCE_TTL_MS) {
        // Fulfil thật từng mua được = bằng chứng dương; có thêm
        // bằng chứng số dư còn hạn thì sức giao bị trần bởi số
        // dư đó (số dư có thể đã bị rút sau lần mua).
        if (affordable == null) unbounded = true;
        else capacity += affordable;
      } else if (veyra.state === "unknown" && affordable != null) {
        capacity += affordable;
      }
      // "out" hoặc bằng chứng hết hạn -> đóng góp 0.
    }
    if (ssCfgd && subsavr.state === "in" && now - subsavr.at <= EVIDENCE_TTL_MS) {
      if (subsavr.availableBoosts == null) unbounded = true;
      else capacity += subsavr.availableBoosts;
    }
    return {
      available: unbounded || capacity >= totalBoosts,
      capacityBoosts: unbounded ? null : capacity,
      veyra,
      subsavr,
    };
  } catch {
    return { available: true, capacityBoosts: null, veyra: unknownState(), subsavr: unknownState() };
  }
}

/* ---------------- Giá gốc + xếp hạng nguồn ---------------- */

export type BoostSourceId = "veyra" | "subsavr";

export interface BoostSourceCost {
  source: BoostSourceId;
  /** Giá gốc EUR cents cho 2 boost (đơn vị mua nhỏ nhất chung
   *  của 2 nguồn). null = chưa rõ (SubSavr chưa probe được). */
  unitCostEurCentsPer2: number | null;
  /** Có bằng chứng dương còn hạn là giao được không. */
  usable: boolean;
  /** Số boost giao được đã biết; null = không trần/không rõ. */
  capacityBoosts: number | null;
}

/** Giá gốc + khả năng giao hiện hành của 2 nguồn cho 1 duration
 *  — thuần từ DỮ LIỆU PROBE đã lưu (không gọi provider). Veyra
 *  không có endpoint giá: giá là bảng giá cố định theo tài
 *  liệu của họ (hằng số trong driver veyra-boost, đối chiếu
 *  qua unit_price ở mọi response tạo đơn). SubSavr: giá
 *  catalogue SỐNG đọc ở mỗi lần probe. */
export function getBoostSourceCosts(months: number, st: BoostStockState | null): BoostSourceCost[] {
  const product = productForMonths(months);
  const duration = monthsToSsDuration(months);
  const now = Date.now();
  const vSt = st?.veyra[product];
  const sSt = st?.subsavr[duration];
  const affordable = getVeyraAffordableBoosts(st, product, now);
  const veyra: BoostSourceCost = {
    source: "veyra",
    unitCostEurCentsPer2: Math.round(VEYRA_TOKEN_PRICE_EUR[product] * 100),
    usable: !!vSt && vSt.state !== "out"
      && (vSt.state === "in" ? now - vSt.at <= EVIDENCE_TTL_MS : affordable != null && affordable >= 2),
    capacityBoosts: affordable,
  };
  const subsavr: BoostSourceCost = {
    source: "subsavr",
    unitCostEurCentsPer2: sSt?.unitPriceEurCents ?? null,
    usable: !!sSt && sSt.state === "in" && now - sSt.at <= EVIDENCE_TTL_MS,
    capacityBoosts: sSt?.availableBoosts ?? null,
  };
  return [subsavr, veyra];
}

/** THỨ TỰ ƯU TIÊN NGUỒN cho fulfil (Tín lệnh 2026-12-04
 *  21:42): giá gốc RẺ NHẤT trước; hoà giá -> SubSavr trước.
 *  Giá SubSavr chưa rõ (chưa probe) thì coi như rẻ nhất —
 *  đúng lệnh "lấy nguồn boost bên Sub luôn"; giá thật được
 *  chốt lại bằng quote sống ngay khi tạo đơn phía SubSavr.
 *  Hàm chỉ XẾP THỨ TỰ THỬ — nguồn nào thực sự gánh được do
 *  fulfil quyết bằng kết quả gọi API thật + trạng thái đã
 *  biết (known-out được caller lọc trước/sau tuỳ ngữ cảnh). */
export function boostSourceOrder(months: number, st: BoostStockState | null): BoostSourceId[] {
  const duration = monthsToSsDuration(months);
  const product = productForMonths(months);
  const ssCost = st?.subsavr[duration]?.unitPriceEurCents ?? 0;
  const vCost = Math.round(VEYRA_TOKEN_PRICE_EUR[product] * 100);
  return ssCost <= vCost ? ["subsavr", "veyra"] : ["veyra", "subsavr"];
}

/**
 * Availability cho NHIỀU gói cùng lúc (trang Boost có 200 gói —
 * gọi getBoostAvailability từng gói sẽ đọc state 200 lần). Đọc
 * state 1 lần cho mỗi duration rồi suy theo capacity: ngữ nghĩa
 * Y HỆT gọi riêng từng gói (không trần -> còn; có trần -> còn
 * khi capacity >= số boost của gói). Lỗi -> coi như còn bán.
 */
export async function getBoostAvailabilityForPackages(
  pkgs: { months: number; boosts: number }[],
): Promise<boolean[]> {
  const byMonths = new Map<number, BoostAvailability | null>();
  const monthsList = [...new Set(pkgs.map((p) => p.months))];
  await Promise.all(monthsList.map(async (m) => {
    byMonths.set(m, await getBoostAvailability(m).catch(() => null));
  }));
  return pkgs.map((p) => {
    const a = byMonths.get(p.months);
    if (!a) return true;
    if (a.capacityBoosts == null) return a.available;
    return a.capacityBoosts >= p.boosts;
  });
}

/** BA TRẠNG THÁI BÁN của gói Boost cho bề mặt khách (Tín lệnh
 *  2026-12-03 20:30: chữ tình trạng có màu — Còn hàng xanh lá /
 *  Hết hàng đỏ / Tạm ngưng cam):
 *  - "in": mua được ngay (đúng phép tính available hiện hành).
 *  - "paused": KHÔNG mua được vì nguồn SubSavr báo duration bị
 *    PAUSED (catalogue có mục nhưng status != active / available
 *    = false -> reason "paused" ở tầng refresh) — provider tạm
 *    ngưng bán chứ không phải cạn stock.
 *  - "out": còn lại — hết stock thật / hết số dư / nguồn ẩn khỏi
 *    catalogue.
 *  Chỉ suy từ tín hiệu đã lưu, không gọi provider thêm. */
export type BoostStockStatus = "in" | "out" | "paused";

export function classifyBoostStatus(a: BoostAvailability, totalBoosts: number): BoostStockStatus {
  const available = a.capacityBoosts == null ? a.available : a.capacityBoosts >= totalBoosts;
  if (available) return "in";
  if (a.subsavr.state === "out" && a.subsavr.reason === "paused") return "paused";
  return "out";
}

/** Bản 3-trạng-thái của getBoostAvailabilityForPackages — cùng
 *  cách đọc state 1 lần/duration, cùng ngữ nghĩa available. */
export async function getBoostStatusForPackages(
  pkgs: { months: number; boosts: number }[],
): Promise<BoostStockStatus[]> {
  const byMonths = new Map<number, BoostAvailability | null>();
  const monthsList = [...new Set(pkgs.map((p) => p.months))];
  await Promise.all(monthsList.map(async (m) => {
    byMonths.set(m, await getBoostAvailability(m).catch(() => null));
  }));
  return pkgs.map((p) => {
    const a = byMonths.get(p.months);
    if (!a) return "in";
    return classifyBoostStatus(a, p.boosts);
  });
}
