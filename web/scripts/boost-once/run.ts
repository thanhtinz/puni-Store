/** RUNNER ĐỘC LẬP — bắn boost trực tiếp bằng token Discord (một lần,
 *  chạy tay trên VPS). Khôi phục từ tool boost cũ (đã gỡ khỏi app):
 *  dùng NGUYÊN client src/lib/boost-discord.ts trong lịch sử git
 *  (bản sao ở cùng thư mục này) + boost-2fa.ts cho mã TOTP.
 *
 *  Luồng mỗi token (đúng luồng executor cũ):
 *    me (kiểm sống) → slots (đếm slot trống) → join guild qua invite
 *    (nếu chưa là thành viên) → cổng xác minh thành viên (nếu pending
 *    thì nộp form tự suy — chỉ đồng ý luật) → applyBoost từng slot
 *    trống → đọc lại slots + premium_count của guild để xác minh.
 *  Bị Discord đòi MFA (kind "mfa_required") → tự giải bằng khoá TOTP
 *  của chính token (completeMfa + rememberBoostMfaToken) rồi thử lại
 *  đúng 1 lần — như withMfaRetry/solveMfaChallenge của bản cũ.
 *  429 → chờ đúng retry_after + đệm rồi thử lại (tối đa 6 lần).
 *
 *  BẢO MẬT: token/khoá 2FA chỉ đọc từ file đối số lúc chạy, KHÔNG
 *  in ra bất kỳ đâu — output chỉ gồm số thứ tự token + số liệu +
 *  kind/status/code lỗi Discord.
 *
 *  Cách chạy (trên VPS, trong thư mục chứa app để mượn node_modules):
 *    npx tsx run.ts <file-token>   # mỗi dòng: TOKEN:TOTP_SECRET
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  BOOST_API_BASE,
  BoostApiError,
  buildAutoVerificationBody,
  boostMfaTokenFor,
  classifyBoostError,
  clientHeadersFor,
  clientProfileFor,
  createBoostDiscordClient,
  defaultBoostHttp,
  rememberBoostMfaToken,
  type BoostCaptchaSolution,
  type BoostSlot,
} from "./boost-discord";
import { CaptchaProviderError, createNoneCapClient, type CaptchaSolver } from "./boost-captcha";
import { getTotpCode } from "./boost-2fa";

const GUILD_ID = "1505404647924564091";
const INVITE_CODE = "punistore";
const STAGE_DELAY_MS = 1500;
const APPLY_DELAY_MS = 2500;
const JOIN_PACE_MS = 45000; // nhịp giữa các lượt join (như paceJoin cũ, rút gọn cho 3 token)

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const client = createBoostDiscordClient();

type Entry = { token: string; totp: string };

function parseEntries(path: string): Entry[] {
  const out: Entry[] = [];
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const s = line.trim();
    if (!s) continue;
    const i = s.indexOf(":");
    if (i < 20) continue;
    out.push({ token: s.slice(0, i).trim(), totp: s.slice(i + 1).trim() });
  }
  return out;
}

/** slotUsableAt của bản cũ: slot chưa bị guild giữ + hết cooldown. */
function slotUsable(s: BoostSlot, now = new Date()): boolean {
  if (s.usedGuildId) return false;
  if (s.cooldownEndsAt) {
    const t = new Date(s.cooldownEndsAt).getTime();
    if (Number.isFinite(t) && t > now.getTime()) return false;
  }
  return true;
}

/** discordCall rút gọn: 429 → chờ retry_after + đệm, tối đa 6 lần. */
async function call<T>(fn: () => Promise<T>): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < 6; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      if (e instanceof BoostApiError && e.kind === "rate_limited") {
        await sleep(Math.min((e.retryAfterMs ?? 2000) + 1500, 30000));
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

/** withMfaRetry của bản cũ: đòi MFA → giải TOTP 1 lần → thử lại. */
async function withMfa<T>(e: Entry, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!(err instanceof BoostApiError) || err.kind !== "mfa_required") throw err;
    if (!err.mfaTicket) throw err;
    if (!e.totp) throw new Error("Discord đòi 2FA nhưng token này không có khoá TOTP trong file.");
    const { code } = await getTotpCode(e.totp);
    const mfaToken = await call(() => client.completeMfa(e.token, err.mfaTicket!, code, null));
    rememberBoostMfaToken(e.token, mfaToken);
    return await fn();
  }
}

const api = <T,>(e: Entry, fn: () => Promise<T>): Promise<T> => withMfa(e, () => call(fn));

/** Solver captcha dựng từ cấu hình production (đúng
 *  captchaSolverFromConfig của bản cũ): chỉ có khi công tắc
 *  boost_captcha_enabled = "1" + đã có key NoneCap trong settings
 *  (settings tự giải mã khoá enc:). Nạp .env của app trước khi
 *  import src/lib/settings — mẫu của probe-captcha.ts. Không dựng
 *  được → null (fail-closed: gặp captcha thì dừng token đó). */
let captchaSolver: CaptchaSolver | null = null;
async function initCaptchaSolver(): Promise<void> {
  try {
    const envPath = path.resolve(process.cwd(), ".env");
    if (existsSync(envPath)) {
      for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
        const mm = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
        if (!mm) continue;
        let v = mm[2];
        if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
        if (process.env[mm[1]] === undefined) process.env[mm[1]] = v;
      }
    }
    const { getSettings } = await import("../../src/lib/settings");
    const s = await getSettings();
    const key = (s.boost_captcha_nonecap_api_key || "").trim();
    if (s.boost_captcha_enabled === "1" && key) {
      captchaSolver = createNoneCapClient(key);
    }
  } catch {
    captchaSolver = null;
  }
  console.log(`captcha_solver=${captchaSolver ? "ready" : "none"}`);
}

/** joinWithCaptcha của bản cũ (rút gọn cho runner 1 lần): join bị
 *  chặn captcha → giải bằng dữ kiện của thử thách VỪA bị chặn
 *  (sitekey + rqdata tươi, UA theo token) qua NoneCap rồi thử lại
 *  với NGUYÊN dữ kiện thử thách (rqtoken + rqdata + sessionId) ở
 *  header. Tối đa 2 lần giải cho một lần join. NoneCap bác dữ
 *  kiện (rqdata_rejected → freshChallenge) thì bỏ thử thách, join
 *  trần xin thử thách mới trong cùng trần. */
const MAX_CAPTCHA_SOLVES = 2;
async function joinWithCaptcha(e: Entry): Promise<{ guildId: string | null; guildName: string | null }> {
  let pending: BoostCaptchaSolution | undefined;
  let solves = 0;
  for (;;) {
    try {
      return await api(e, () => client.join(e.token, INVITE_CODE, null, pending));
    } catch (err) {
      const challenge =
        err instanceof BoostApiError && err.kind === "captcha" ? err.captcha : undefined;
      if (!challenge) throw err;
      if (!captchaSolver) throw err;
      if (solves >= MAX_CAPTCHA_SOLVES) {
        throw new Error(`Discord liên tục yêu cầu captcha mới sau ${MAX_CAPTCHA_SOLVES} lần giải — dừng token này.`);
      }
      solves++;
      console.log(`  captcha: challenge #${solves} — solving via NoneCap`);
      let solution: { key: string; userAgent?: string };
      try {
        solution = await captchaSolver.solve({
          sitekey: challenge.sitekey || "",
          rqdata: challenge.rqdata,
          userAgent: clientProfileFor(e.token).userAgent,
          proxy: null,
        });
      } catch (se) {
        if (se instanceof CaptchaProviderError && se.freshChallenge && solves < MAX_CAPTCHA_SOLVES) {
          console.log(`  captcha: provider rejected challenge data (freshChallenge) — requesting fresh challenge`);
          pending = undefined;
          continue;
        }
        throw se;
      }
      pending = {
        key: solution.key,
        rqtoken: challenge.rqtoken,
        rqdata: challenge.rqdata,
        sessionId: challenge.sessionId,
        userAgent: solution.userAgent,
      };
    }
  }
}

/** Đọc premium_subscription_count + premium_tier của guild bằng
 *  chính token thành viên vừa join (guild member đọc được guild). */
async function guildInfo(e: Entry): Promise<{ count: number; tier: number }> {
  const r = await defaultBoostHttp({
    url: `${BOOST_API_BASE}/guilds/${GUILD_ID}`,
    method: "GET",
    token: e.token,
    headers: {
      ...clientHeadersFor(e.token),
      ...(boostMfaTokenFor(e.token) ? { "X-Discord-MFA-Token": boostMfaTokenFor(e.token)! } : {}),
    },
  });
  if (r.status < 200 || r.status >= 300) throw classifyBoostError(r.status, r.json);
  return {
    count: Number(r.json?.premium_subscription_count ?? 0),
    tier: Number(r.json?.premium_tier ?? 0),
  };
}

function errText(e: unknown): string {
  if (e instanceof BoostApiError) {
    return `kind=${e.kind} http=${e.status}${e.code !== undefined ? ` code=${e.code}` : ""} msg=${e.message.slice(0, 160)}`;
  }
  return `kind=other msg=${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`;
}

async function main(): Promise<void> {
  const file = process.argv[2];
  if (!file) {
    console.log("USAGE: tsx run.ts <file-token>");
    process.exitCode = 2;
    return;
  }
  const entries = parseEntries(file);
  console.log(`START tokens=${entries.length} guild=${GUILD_ID}`);
  await initCaptchaSolver();
  let baseline: { count: number; tier: number } | null = null;
  let lastCount: number | null = null;
  let lastTier: number | null = null;
  let joinsDone = 0;

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const n = i + 1;
    const out: string[] = [`TOKEN ${n}:`];
    try {
      // 1) Kiểm token sống.
      let me;
      try {
        me = await api(e, () => client.me(e.token, null));
      } catch (err) {
        if (err instanceof BoostApiError && err.kind === "unauthorized") {
          console.log(`TOKEN ${n}: DEAD ${errText(err)}`);
          continue;
        }
        throw err;
      }
      out.push(`alive=yes premium_type=${me.premiumType}`);
      await sleep(STAGE_DELAY_MS);

      // 2) Đọc slots.
      const slots = await api(e, () => client.slots(e.token, null));
      const free = slots.filter((s) => slotUsable(s));
      const already = slots.filter((s) => s.usedGuildId === GUILD_ID).length;
      out.push(`slots=${slots.length} free=${free.length} already_in_guild=${already}`);
      if (!free.length) {
        out.push("applied=0 note=no_free_slots");
        console.log(out.join(" "));
        continue;
      }
      await sleep(STAGE_DELAY_MS);

      // 3) Thành viên chưa? Chưa thì join qua invite.
      let guilds = await api(e, () => client.guilds(e.token, null));
      let mine = guilds.find((g) => g.id === GUILD_ID);
      if (!mine) {
        if (joinsDone > 0) await sleep(JOIN_PACE_MS);
        const j = await joinWithCaptcha(e);
        joinsDone++;
        out.push(`joined=${j.guildId ? "yes" : "unknown"}`);
        await sleep(STAGE_DELAY_MS);
        guilds = await api(e, () => client.guilds(e.token, null));
        mine = guilds.find((g) => g.id === GUILD_ID);
        if (!mine) {
          // Discord đôi khi liệt kê chậm — chờ ngắn, đọc lại 1 lần.
          await sleep(800);
          guilds = await api(e, () => client.guilds(e.token, null));
          mine = guilds.find((g) => g.id === GUILD_ID);
        }
        if (!mine) {
          out.push("applied=0 note=join_not_visible");
          console.log(out.join(" "));
          continue;
        }
      } else {
        out.push("joined=already_member");
      }

      // Mốc premium_count TRƯỚC khi token này áp (token đầu tiên làm
      // được việc này = mốc gốc của cả lượt).
      try {
        const gi = await guildInfo(e);
        if (baseline === null) {
          baseline = gi;
          console.log(`BASELINE premium_count=${gi.count} tier=${gi.tier} (via token ${n}, before its apply)`);
        }
        lastCount = gi.count;
        lastTier = gi.tier;
      } catch {
        /* đọc mốc phụ — lỗi thì bỏ qua, không chặn boost */
      }

      // 4) Cổng xác minh thành viên (pending → nộp form tự suy).
      if (mine.pending) {
        const form = await api(e, () => client.memberVerification(e.token, GUILD_ID, null));
        const body = buildAutoVerificationBody(form);
        if (!body) {
          out.push("applied=0 note=verification_form_not_auto");
          console.log(out.join(" "));
          continue;
        }
        await api(e, () => client.submitMemberVerification(e.token, GUILD_ID, body, null));
        await sleep(STAGE_DELAY_MS);
        const after = await api(e, () => client.guilds(e.token, null));
        if (after.find((g) => g.id === GUILD_ID)?.pending) {
          out.push("applied=0 note=still_pending_after_verification");
          console.log(out.join(" "));
          continue;
        }
        out.push("verified=yes");
      }

      // 5) Áp từng slot trống.
      let applied = 0;
      for (const s of free) {
        await api(e, () => client.applyBoost(e.token, GUILD_ID, s.id, null));
        applied++;
        if (applied < free.length) await sleep(APPLY_DELAY_MS);
      }
      out.push(`applied=${applied}`);

      // 6) Xác minh: đọc lại slots + premium_count.
      await sleep(STAGE_DELAY_MS);
      const slotsAfter = await api(e, () => client.slots(e.token, null));
      const inGuildAfter = slotsAfter.filter((s) => s.usedGuildId === GUILD_ID).length;
      out.push(`slots_in_guild_after=${inGuildAfter}`);
      try {
        const gi = await guildInfo(e);
        lastCount = gi.count;
        lastTier = gi.tier;
        out.push(`guild_count_after=${gi.count} tier=${gi.tier}`);
      } catch (err) {
        out.push(`guild_count_after=unknown (${errText(err)})`);
      }
      console.log(out.join(" "));
    } catch (err) {
      out.push(`FAILED ${errText(err)}`);
      console.log(out.join(" "));
    }
    if (i < entries.length - 1) await sleep(5000);
  }

  console.log(
    `FINAL baseline_count=${baseline?.count ?? "?"} baseline_tier=${baseline?.tier ?? "?"} final_count=${lastCount ?? "?"} final_tier=${lastTier ?? "?"}`,
  );
}

main().catch((e) => {
  console.log(`FATAL ${errText(e)}`);
  process.exitCode = 1;
});
