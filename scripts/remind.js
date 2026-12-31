// 식사 입력 알림: 정해 둔 시간에 GitHub Actions가 실행해요.
// 점심만 있는 사람 → 2시 알림(점심), 저녁까지 있는 사람 → 8시 알림(안 적은 점심·저녁)
const fs = require("fs"), path = require("path");

function loadHolidays() {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const a = html.indexOf("var HOLIDAYS = {};"), b = html.indexOf("function holidayName");
  const out = {}; let m; const re = /(\d{4}-\d{2}-\d{2}) ([^|"]+)/g, seg = html.slice(a, b);
  while ((m = re.exec(seg))) out[m[1]] = m[2];
  return out;
}
const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const dow = (date) => new Date(date + "T00:00:00Z").getUTCDay();
const norm = (n) => String(n || "").replace(/\s+/g, "");

// members: {uid: profile}, mmDocs: [{uid,name,dept,month,e}], pushDocs: [{id,token,mid}]
function computeTargets(members, mmDocs, pushDocs, date, meal, holidays) {
  if (holidays[date]) return [];
  const day = date.slice(8, 10), month = date.slice(0, 7);
  const active = Object.keys(members).filter((u) => !members[u].hidden && !members[u].mergedInto);
  const entered = {};   // uid -> Set("l"/"d")
  const mark = (u, k) => { (entered[u] = entered[u] || new Set()).add(k); };
  mmDocs.forEach((d) => {
    if (d.month !== month) return;
    ["l", "d"].forEach((k) => {
      if (!(d.e && d.e[k + day])) return;
      if (String(d.uid).startsWith("x_")) {   // 엑셀에서 가져온 기록은 이름·부서가 같은 사람에게 이어 붙여요
        const c = active.filter((u) => norm(members[u].name) === norm(d.name));
        const hit = c.filter((u) => members[u].dept === d.dept);
        const u = hit.length ? hit[0] : (c.length === 1 ? c[0] : null);
        if (u) mark(u, k);
      } else mark(d.uid, k);
    });
  });
  const need = {};   // uid -> ["점심","저녁"]
  active.forEach((u) => {
    const P = members[u];
    if ((P.leaves || []).includes(date) || date < (P.since || "0000-00-00")) return;
    const sc = (P.schedule && P.schedule[dow(date)]) || {};
    const has = entered[u] || new Set();
    const wantL = !!sc.l, wantD = !!sc.d, miss = [];
    if (meal === "lunch") { if (wantL && !wantD && !has.has("l")) miss.push("점심"); }          // 점심만 있는 사람
    else if (wantD) { if (wantL && !has.has("l")) miss.push("점심"); if (!has.has("d")) miss.push("저녁"); }   // 저녁까지 있는 사람
    if (miss.length) need[u] = miss;
  });
  const out = [];
  pushDocs.forEach((p) => { if (need[p.mid]) out.push({ id: p.id, token: p.token, uid: p.mid, name: members[p.mid].name, miss: need[p.mid] }); });
  return out;
}
const msgFor = (t) => ({ title: "서울준 식사", body: t.name + "님, 오늘 " + t.miss.join("·") + " 식사를 아직 안 적었어요" });

async function main() {
  const admin = require("firebase-admin");
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
  const db = admin.firestore(), meal = process.env.MEAL === "dinner" ? "dinner" : "lunch", dry = process.env.DRY_RUN === "true";
  const date = kstToday();
  const [ms, mm, ps] = await Promise.all([db.collection("members").get(), db.collection("mm").where("month", "==", date.slice(0, 7)).get(), db.collection("push").get()]);
  const members = {}; ms.forEach((d) => (members[d.id] = d.data()));
  const targets = computeTargets(members, mm.docs.map((d) => d.data()), ps.docs.map((d) => ({ id: d.id, ...d.data() })), date, meal, loadHolidays());
  console.log(date, meal, "알림 대상 기기", targets.length, "개 /", new Set(targets.map((t) => t.uid)).size, "명", dry ? "(연습 실행: 보내지 않음)" : "");
  targets.forEach((t) => console.log(" -", t.name, t.miss.join("·")));
  if (dry || !targets.length) return;
  const res = await admin.messaging().sendEach(targets.map((t) => ({ token: t.token, data: { ...msgFor(t), url: "./" }, webpush: { headers: { Urgency: "high", TTL: "7200" } } })));
  let ok = 0;
  for (let i = 0; i < res.responses.length; i++) {
    const r = res.responses[i];
    if (r.success) { ok++; continue; }
    const code = (r.error && r.error.code) || "";
    console.log("실패", targets[i].name, code);
    if (/registration-token-not-registered|invalid-registration-token|invalid-argument/.test(code)) await db.doc("push/" + targets[i].id).delete();
  }
  console.log("보냄", ok, "/", targets.length);
}
module.exports = { computeTargets, msgFor, loadHolidays };
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
