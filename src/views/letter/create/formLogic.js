/* Logika form yang dipakai LetterWizard (1 surat) dan BundleWizard (banyak surat). Disalin dari public (isi sama).
   Tidak ada tampilan di sini — hanya fungsi murni supaya mudah dites. */

export const MAX_FILE_MB = 5;
// Admin: SEMUA dokumen pendukung opsional. Pemohon yang datang langsung ke kalurahan bisa menyerahkan berkas fisik (hardfile).
export const DOCS_OPTIONAL = true;
export const ACCEPTED_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"];

/* String yang bukan tanggal (mis. "SEUMUR HIDUP" pada Masa Berlaku KTP) menghasilkan null, bukan Invalid Date. */
export const toDate = (v) => {
  if (v instanceof Date) return v;
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};
export const isFilled = (v) =>
  v instanceof Date ? !Number.isNaN(v.getTime()) : Array.isArray(v) ? v.length > 0 : String(v ?? "").trim() !== "";
// 1. emptyRow: tahan terhadap columns yang bukan array
export const emptyRow = (columns) =>
  Object.fromEntries((Array.isArray(columns) ? columns : []).map((c) => [c.key, c.default ?? ""]));
export const visible = (field, form) => !field.showIf || field.showIf(form);

export const fmtDate = (d) =>
  d instanceof Date && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })
    : "";

export function display(field, v) {
  if (field.type === "date") return (typeof v === "string" && v.trim() ? v : fmtDate(v)) || "-";
  if (Array.isArray(v)) return v.length ? v.join(", ") : "-";
  return isFilled(v) ? String(v) : "-";
}

/* ---------- Keluarga yang pindah mengikuti "Jenis Kepindahan" ----------
   Field rows dengan `autoByType: "<key jenis kepindahan>"` (surat pindah / datang) TIDAK diisi lewat "Tambah baris",
   tetapi otomatis dari anggota KK pemohon (hasil pencarian NIK), menurut pilihan Jenis Kepindahan:
     1. Kep. Keluarga                          → hanya kepala keluarga           (otomatis, terkunci)
     2. Kep. Keluarga dan seluruh Angg.        → semua anggota KK                (otomatis, terkunci)
     3. Kep. Keluarga dan sbg Angg. Keluarga   → kepala keluarga otomatis + anggota lain DITAMBAH MANUAL
     4. Anggota Keluarga                       → semua anggota KK kecuali kepala keluarga (otomatis, terkunci)
   Bila pilihan otomatis tidak menghasilkan satu pun anggota (mis. mode 4 tetapi KK hanya berisi kepala keluarga),
   baris dibuka sebagai isian MANUAL (tidak terkunci) lewat familyModeFor() → null.
   Daftar anggota KK disimpan di autoFilled.__household (bukan di form, jadi tidak ikut terkirim). */
const canonicalNik = (value) => {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits || String(value ?? "").trim();
};
const personNik = (person) => [person?.nik, person?.nationalId, person?.national_id]
  .map((value) => canonicalNik(value))
  .find((value) => value !== "") ?? "";
const uniquePeopleByNik = (people = []) => {
  const seen = new Set();
  return people.filter((person) => {
    const nik = personNik(person);
    if (!nik) return true;
    if (seen.has(nik)) return false;
    seen.add(nik);
    return true;
  });
};
const isHead = (p) => /kepala\s+keluarga/i.test(String(
  p?.familyRelationship ?? p?.family_relationship ?? p?.familyRelation ?? p?.shdk ?? "",
));
export const relocationMode = (value) => ({ 1: "head", 2: "all", 3: "partial", 4: "others" })[parseInt(String(value ?? "").trim(), 10)] ?? null;
export const householdOf = (autoFilled) => uniquePeopleByNik(
  Array.isArray(autoFilled?.__household) ? autoFilled.__household : [],
);
export const pickFamily = (mode, household = []) => {
  const uniqueHousehold = uniquePeopleByNik(household);
  const heads = uniqueHousehold.filter(isHead);
  const others = uniqueHousehold.filter((p) => !isHead(p));
  if (mode === "head" || mode === "partial") return heads;
  if (mode === "all") return [...heads, ...others];
  if (mode === "others") return others;
  return [];
};
/* Mode efektif untuk tampilan: null bila tidak ada anggota KK yang cocok dengan pilihan Jenis Kepindahan,
   sehingga baris tidak dikunci dan petugas bisa mengisi manual. Mode "partial" selalu dipertahankan
   selama ada kepala keluarga (anggota lain ditambah manual). */
export const familyModeFor = (value, household = []) => {
  const mode = relocationMode(value);
  if (!mode) return null;
  return pickFamily(mode, household).length ? mode : null;
};
/* ---------- Daftar anggota dari KK (field rows dengan `fromHousehold`) ----------
   `fromHousehold` = { kunciKolom: "properti warga" }. Satu baris dibuat per anggota KK (kepala keluarga lebih dulu),
   semua kolom boleh dikoreksi manual. Kolom select (kode bernomor) dicocokkan lewat `source` (nilai di Data Warga) atau label. */
const lc = (v) => String(v ?? "").trim().toLowerCase();
const bareNumber = (v) => String(v ?? "").replace(/^\s*\d+\s*[.)\-:]\s*/, "").trim();
const canon = (v) => String(v ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
export function matchCode(column, raw) {
  if (canon(raw) === "belumada") raw = "Tidak Ada"; // Data Warga menyimpan "Belum Ada" untuk pilihan "1. Tidak Ada"
  const options = Array.isArray(column.options) ? column.options : [];
  const src = (o) => (o && typeof o === "object" ? (o.source ?? o.value) : o);
  const lab = (o) => (o && typeof o === "object" ? o.label : o);
  const hit = options.find((o) => lc(src(o)) === lc(raw) || lc(bareNumber(lab(o))) === lc(bareNumber(raw)))
    ?? options.find((o) => canon(src(o)) === canon(raw) || canon(lab(o)) === canon(raw));
  return hit === undefined ? "" : (hit && typeof hit === "object" ? hit.value : hit);
}
export function rowFromPerson(field, person) {
  const row = emptyRow(field.columns);
  for (const c of field.columns) {
    const prop = field.fromHousehold[c.key];
    const raw = prop ? person?.[prop] : undefined;
    if (!isFilled(raw)) continue;
    row[c.key] = c.type === "date" ? toDate(raw) : c.type === "select" ? matchCode(c, raw) : String(raw).trim();
  }
  // kolom yang tidak berlaku (mis. akta kawin saat belum kawin) dikosongkan, sama seperti saat dipilih manual
  for (const c of field.columns) if (c.disabledWhen && c.disabledWhen(row)) row[c.key] = c.default ?? "";
  return row;
}
const familyRow = (p) => ({
  nik: personNik(p),
  name: p.fullName ?? p.full_name ?? "",
  validUntil: "",
  shdk: p.familyRelationship ?? p.family_relationship ?? p.familyRelation ?? p.shdk ?? "",
});
const rowNik = (row) => [row?.nik, row?.nationalId, row?.national_id]
  .map((value) => canonicalNik(value))
  .find((value) => value !== "") ?? "";
export const uniqueRowsByNik = (rows = []) => {
  const seen = new Set();
  return rows.filter((row) => {
    const nik = rowNik(row);
    if (!nik || nik.length < 16) return true;
    if (seen.has(nik)) return false;
    seen.add(nik);
    return true;
  });
};

/* Susun ulang baris keluarga sesuai Jenis Kepindahan. Dipanggil saat NIK pemohon dicari dan saat Jenis Kepindahan diganti.
   Mengembalikan daftar key field yang berubah. `prevHousehold` = KK pemohon sebelumnya (supaya barisnya ikut dibersihkan). */
export function syncFamilyRows(form, sections, autoFilled = {}, prevHousehold = []) {
  const household = householdOf(autoFilled);
  const nikSet = (list) => new Set(list.map((p) => personNik(p)).filter(Boolean));
  const headNiks = nikSet([...pickFamily("head", household), ...pickFamily("head", prevHousehold)]);
  const currNiks = nikSet(household);
  const prevOnly = new Set([...nikSet(prevHousehold)].filter((n) => !currNiks.has(n))); // anggota KK pemohon sebelumnya
  const changed = [];
  for (const section of sections) {
    for (const field of section.fields) {
      if (field.type !== "rows" || !field.autoByType) continue;
      const rawOld = Array.isArray(form[field.key]) ? form[field.key] : [];
      const old = uniqueRowsByNik(rawOld);
      if (old.length !== rawOld.length) form[field.key] = old;
      const minRows = field.min ?? (field.optional ? 0 : 1);
      const pad = (rows) => [...rows, ...Array.from({ length: Math.max(0, minRows - rows.length) }, () => emptyRow(field.columns))];
      const mode = relocationMode(form[field.autoByType]);
      const prevMode = autoFilled[`__mode_${field.key}`]; // baris dari mode otomatis (1/2/4) tidak dianggap input manual
      if (!household.length) {
        // KK tidak ditemukan / pencarian dihapus: buang baris otomatis milik KK lama, sisanya (manual) dibiarkan.
        if (prevHousehold.length) {
          form[field.key] = pad(old.filter((r) => !prevHousehold.some((p) => personNik(p) === rowNik(r))));
          delete autoFilled[field.key];
          delete autoFilled[`__mode_${field.key}`];
          changed.push(field.key);
        }
        continue;
      }
      if (!mode) continue; // Jenis Kepindahan belum dipilih
      const picked = pickFamily(mode, household);
      if (!picked.length) {
        // Tidak ada anggota KK yang cocok dengan pilihan ini (mis. "Anggota Keluarga" padahal KK hanya berisi kepala keluarga).
        // Jangan sisakan baris kosong yang terkunci: buang baris otomatis sebelumnya, biarkan isian manual, buka baris untuk diisi manual.
        const wasAuto = !!prevMode && prevMode !== "partial" && prevMode !== "manual";
        const autoNiks = new Set([...nikSet(household), ...nikSet(prevHousehold)]);
        const keep = old.filter((r) => Object.values(r).some(isFilled) && !(wasAuto && autoNiks.has(rowNik(r))));
        form[field.key] = pad(keep);
        delete autoFilled[field.key];
        autoFilled[`__mode_${field.key}`] = "manual";
        changed.push(field.key);
        continue;
      }
      const validByNik = new Map(old.filter((r) => rowNik(r) && r.validUntil).map((r) => [rowNik(r), r.validUntil]));
      const auto = picked.map((p) => ({ ...familyRow(p), validUntil: validByNik.get(personNik(p)) ?? "" }));
      const manual = mode === "partial" && (!prevMode || prevMode === "partial" || prevMode === "manual") ? old.filter((r) => Object.values(r).some(isFilled) && !headNiks.has(rowNik(r)) && !prevOnly.has(rowNik(r))) : [];
      form[field.key] = pad(uniqueRowsByNik([...auto, ...manual]).slice(0, field.max ?? 20));
      autoFilled[field.key] = true;
      autoFilled[`__mode_${field.key}`] = mode;
      changed.push(field.key);
    }
  }
  return changed;
}

export const filledRows = (field, form) => uniqueRowsByNik(form[field.key] ?? []).filter((r) => Object.values(r).some(isFilled));

/* Normalisasi daftar dokumen: "Nama" atau { label, optional } → { id, label, optional }.
   Mendukung fungsi dinamis (form) => [] dan prefix unik untuk paket surat. */
export function normalizeDocs(documents = [], prefix = "", form = null) {
  const list = typeof documents === "function" ? documents(form) : documents;
  if (!Array.isArray(list)) return [];
  const seen = new Map();
  return list.map((d, i) => {
    const base = typeof d === "string" ? { label: d, optional: false } : { optional: false, ...d };
    const labelKey = base.label || String(i);
    const count = seen.get(labelKey) || 0;
    seen.set(labelKey, count + 1);
    const uniqueKey = count === 0 ? labelKey : `${labelKey}_${count}`;
    const id = base.id ?? (prefix ? `${prefix}::${uniqueKey}` : uniqueKey);
    // Admin: semua dokumen dipaksa opsional, apa pun isi `documents` di data/letters/*.
    return { ...base, optional: DOCS_OPTIONAL || !!base.optional, id };
  });
}

/* Isi form dari data warga (field.from) / default. Di admin `lookup` belum disambungkan ke data warga (mengembalikan undefined),
   jadi isian hanya terisi dari default. Sambungkan nanti bila pencarian warga sudah ada. Aman dipanggil berkali-kali dan untuk
   banyak surat sekaligus: kunci yang sama dipakai bersama, nilai yang sudah diisi tidak ditimpa. */
export function fillForm(form, sections, lookup = () => undefined) {
  for (const section of sections) {
    for (const field of section.fields) {
     // 2. fillForm: beri peringatan yang menyebut field-nya
      if (field.type === "rows") {
        if (!Array.isArray(field.columns)) console.error(`[fillForm] field rows "${field.key}" tidak punya columns array`, field);
        if (!(field.key in form)) form[field.key] = Array.from({ length: field.min ?? (field.optional ? 0 : 1) }, () => emptyRow(field.columns));
        continue;
      }
      if (field.type === "checks") {
        if (!(field.key in form)) form[field.key] = [];
        continue;
      }
      let value = field.default ?? "";
      if (field.from) {
        const fromStore = lookup(field.from);
        if (fromStore) value = field.type === "date" ? toDate(fromStore) : fromStore;
      }
      if (!(field.key in form) || (!isFilled(form[field.key]) && isFilled(value))) form[field.key] = value;
    }
  }
  return form;
}

/* ---------- Isian dari data warga (pencarian NIK) ----------
   `resident` = hasil services/resident-lookup.service.js. Kunci `from` biasa (fullName, nik, address, ...) membaca langsung;
   `asFather:x` / `asMother:x` hanya terisi bila jenis kelamin warga cocok (laki-laki → blok Ayah, perempuan → blok Ibu).
   `asGroom:x` / `asBride:x` dipakai untuk blok calon pengantin, sedangkan `parentFather:x` /
   `parentMother:x` membaca data ayah/ibu yang terhubung ke NIK warga.
   Jenis kelamin dibandingkan secara longgar (huruf besar/kecil, "L"/"P", "Male"/"Female", dst.). */
const MALE = ["laki-laki", "laki laki", "l", "male", "pria"];
const FEMALE = ["perempuan", "p", "female", "wanita"];
const normGender = (value) => {
  const gender = String(value ?? "").trim().toLowerCase();
  if (MALE.includes(gender)) return "Laki-laki";
  if (FEMALE.includes(gender)) return "Perempuan";
  return String(value ?? "").trim();
};

export function makeResidentLookup(resident) {
  return (key) => {
    if (!resident) return undefined;
    const m = /^(asFather|asMother|asGroom|asBride|asHusband|asWife|parentFather|parentMother|spouse):(.+)$/.exec(key);
    if (!m) return resident[key];
    const [, relation, property] = m;
    const g = String(resident.gender ?? "").trim().toLowerCase();
    if (relation === "parentFather") return resident.father?.[property];
    if (relation === "parentMother") return resident.mother?.[property];
    if (relation === "spouse") return resident.spouse?.[property];
    if (relation === "asHusband" || relation === "asWife") {
      const status = String(resident.maritalStatus ?? "").trim().toLowerCase();
      const familyRelation = String(resident.familyRelationship ?? "").trim().toLowerCase();
      const eligible = resident.spouse
        && status
        && !/belum|cerai|janda|duda|jejaka|perawan/i.test(status)
        && /kawin|menikah/i.test(status)
        && familyRelation
        && !/anak|menantu|cucu|orang ?tua|saudara|famili/i.test(familyRelation)
        && /suami|istri|kepala|\bkk\b/i.test(familyRelation);
      if (!eligible) return undefined;
      const requestedGender = relation === "asHusband" ? "Laki-laki" : "Perempuan";
      const source = normGender(resident.gender) === requestedGender ? resident : resident.spouse;
      return source?.[property];
    }
    const role = MALE.includes(g) ? "Father" : FEMALE.includes(g) ? "Mother" : null;
    const coupleRole = MALE.includes(g) ? "asGroom" : FEMALE.includes(g) ? "asBride" : null;
    if (relation === "asFather" || relation === "asMother") return relation === `as${role}` ? resident[property] : undefined;
    return relation === coupleRole ? resident[property] : undefined;
  };
}

/* Untuk field `select`: samakan nilai dari data warga dengan pilihan di form (tanpa peduli huruf besar/kecil),
   supaya "ISLAM" cocok dengan opsi "Islam". Bila tidak ada yang cocok, nilai aslinya dipakai apa adanya. */
const bareOption = (value) => String(value ?? "")
  .replace(/^\s*\d+\s*[.)\-:]\s*/, "")
  .trim()
  .toLowerCase();
const numberedGender = (value) => {
  const bare = bareOption(value);
  if (bare === "laki-laki") return "1. Laki-laki";
  if (bare === "perempuan") return "2. Perempuan";
  return value;
};
const isGenderField = (field) => {
  const key = String(field.key ?? "").toLowerCase();
  const label = String(field.label ?? "").toLowerCase();
  return field.from === "gender" || key.includes("gender") || key.includes("jeniskelamin") || label.includes("jenis kelamin");
};
/* Pemetaan nilai pendidikan dari Dukcapil/DB ke pilihan form.
   DB menyimpan: "Tamat SD/Sederajat", "SLTA/Sederajat", dll.
   Form memakai: "SD", "SMP", "SMA/SMK", "D1/D2/D3", "D4/S1", dst. */
const EDUCATION_EQUIVALENTS = {
  "tamatsddsederajat": "SD", "tamatsd": "SD", "belumsdsederajat": "SD",
  "belumtamatsd": "SD", "belumtamatsddsederajat": "SD", "sd": "SD",
  "sltpsederajat": "SMP", "sltp": "SMP", "smp": "SMP",
  "sltasederajat": "SMA/SMK", "slta": "SMA/SMK", "smasmk": "SMA/SMK", "sma": "SMA/SMK", "smk": "SMA/SMK",
  "akademidiplomaiiiisarjanamuda": "D1/D2/D3", "akademidiplomaii": "D1/D2/D3",
  "akademidiploma": "D1/D2/D3", "d3": "D1/D2/D3", "d1": "D1/D2/D3", "d2": "D1/D2/D3", "d1d2d3": "D1/D2/D3",
  "diplomaivstratai": "D4/S1", "d4s1": "D4/S1", "s1": "D4/S1", "d4": "D4/S1",
  "s2": "S2", "s3": "S3",
  "tidakbelumsekolah": "Tidak/Belum Sekolah", "tidaksekolah": "Tidak/Belum Sekolah",
  "tidakbelum": "Tidak/Belum Sekolah",
};
const isEducationField = (field) => {
  const key = String(field.key ?? "").toLowerCase();
  return key.includes("education") || key.includes("pendidikan");
};
const matchOption = (field, raw) => {
  if (field.type !== "select" || !Array.isArray(field.options)) return isGenderField(field) ? numberedGender(raw) : raw;
  /* Pendidikan: petakan nilai DB (mis. "Tamat SD/Sederajat") ke label form (mis. "SD"). */
  if (isEducationField(field)) {
    const normalized = canon(String(raw ?? ""));
    const mapped = EDUCATION_EQUIVALENTS[normalized];
    if (mapped) {
      const hit = field.options.find((o) => {
        const v = o && typeof o === "object" ? (o.value ?? o.label) : o;
        return String(v).trim() === mapped;
      });
      if (hit !== undefined) return hit && typeof hit === "object" ? (hit.value ?? hit.label) : hit;
    }
  }
  /* Status perkawinan catin: petakan Dukcapil (mis. "Belum Kawin") ke opsi nikah ("Jejaka" / "Perawan"). */
  const isCatinStatus = field.options.some((o) => {
    const v = String(o && typeof o === "object" ? (o.value ?? o.label) : o).trim().toLowerCase();
    return ["jejaka", "perawan", "duda", "janda", "beristri"].includes(v);
  });
  if (isCatinStatus) {
    const rawLower = String(raw ?? "").trim().toLowerCase();
    let target = null;
    if (/belum|lajang|single|unmarried|jejaka|perawan/.test(rawLower)) {
      target = field.options.some((o) => /jejaka/i.test(o?.value ?? o)) ? "Jejaka" : "Perawan";
    } else if (/duda|janda|cerai|widow|balu/.test(rawLower)) {
      target = field.options.some((o) => /duda/i.test(o?.value ?? o)) ? "Duda" : "Janda";
    } else if (/kawin|menikah|beristri/.test(rawLower)) {
      target = field.options.some((o) => /beristri/i.test(o?.value ?? o)) ? "Beristri" : null;
    }
    if (target) {
      const hit = field.options.find((o) => {
        const v = o && typeof o === "object" ? (o.value ?? o.label) : o;
        return String(v).trim().toLowerCase() === target.toLowerCase();
      });
      if (hit !== undefined) return hit && typeof hit === "object" ? (hit.value ?? hit.label) : hit;
    }
  }
  const text = String(raw ?? "").trim().toLowerCase();
  const hit = field.options.find((option) => {
    const value = option && typeof option === "object" ? option.value ?? option.label : option;
    return String(value).trim().toLowerCase() === text || bareOption(value) === bareOption(raw);
  });
  if (hit === undefined) return raw;
  return hit && typeof hit === "object" ? hit.value ?? hit.label : hit;
};

/* Isi semua field yang punya `from` dari data warga. Isian yang sudah diketik manual TIDAK ditimpa; isian yang sebelumnya
   terisi otomatis (autoFilled) boleh diganti saat NIK diganti. Blok reporter lama yang tidak memiliki `from` tetap
   manual, sedangkan Data Pelapor kematian yang secara eksplisit memiliki `from` mengikuti NIK pemohon. */
export function applyResident(form, sections, resident, autoFilled = {}, options = {}) {
  const lookup = makeResidentLookup(resident);
  const filled = [];
  // Keluarga yang pindah (autoByType): simpan anggota KK pemohon, barisnya disusun di akhir fungsi.
  const hasFamilyRows = sections.some((s) => s.fields.some((x) => x.type === "rows" && (x.autoByType || x.fromHousehold)));
  const prevHousehold = hasFamilyRows ? householdOf(autoFilled) : [];
  if (hasFamilyRows) autoFilled.__household = Array.isArray(resident?.household) ? resident.household : [];
  const norm = (v) => String(v ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
  const identityAliases = [
    { from: "fullName", keys: ["name", "applicantName", "fullName", "nama", "namaPemohon", "namaLengkap"], labels: ["nama", "nama pemohon", "nama lengkap", "nama warga"] },
    { from: "nik", keys: ["nik", "applicantNik", "nationalId", "citizenNik"], labels: ["nik", "nik pemohon", "nomor induk kependudukan"] },
    { from: "address", keys: ["address", "applicantAddress", "alamat", "alamatPemohon"], labels: ["alamat", "alamat pemohon", "alamat sesuai ktp", "alamat tempat tinggal"] },
    { from: "birthPlaceDate", keys: ["birthPlaceDate", "tempatTanggalLahir"], labels: ["tempat/tgl lahir", "tempat tanggal lahir", "tempat dan tanggal lahir"] },
    { from: "birthPlace", keys: ["birthPlace", "tempatLahir"], labels: ["tempat lahir"] },
    { from: "birthDate", keys: ["birthDate", "tanggalLahir"], labels: ["tanggal lahir"] },
    { from: "gender", keys: ["gender", "jenisKelamin"], labels: ["jenis kelamin"] },
    { from: "maritalStatus", keys: ["maritalStatus", "statusPerkawinan"], labels: ["status perkawinan", "status pernikahan"] },
    { from: "religion", keys: ["religion", "agama"], labels: ["agama"] },
    { from: "occupation", keys: ["occupation", "pekerjaan"], labels: ["pekerjaan"] },
    { from: "education", keys: ["education", "pendidikan", "pendidikanTerakhir", "brideEducation", "groomEducation"], labels: ["pendidikan terakhir", "pendidikan", "riwayat pendidikan"] },
    { from: "phoneNumber", keys: ["phoneNumber", "phone", "whatsapp", "nomorTelepon", "noHp"], labels: ["nomor telepon", "telepon", "nomor hp", "whatsapp"] },
  ];
  // Label "Nama Lengkap" muncul di banyak blok (calon pengantin, orang tua, saksi, dst.).
  // Hanya field pemohon/root yang boleh memakai fallback label; blok orang lain harus memakai
  // `field.from` eksplisit agar tidak ikut terisi dengan nama pemohon.
  const directIdentityKeys = new Set([
    "name", "nik", "address", "birthPlace", "birthDate", "gender", "maritalStatus", "religion", "occupation", "education",
    "applicantName", "applicantNik", "applicantAddress", "applicantPhone", "fullName", "phoneNumber",
  ]);
  const residentGender = String(resident?.gender ?? "").trim().toLowerCase();
  const residentRole = MALE.includes(residentGender) ? "groom" : FEMALE.includes(residentGender) ? "bride" : null;
  const clearAutoFilledSection = (section) => {
    for (const field of section.fields) {
      if (!autoFilled[field.key]) continue;
      if (field.type === "rows") {
        form[field.key] = Array.from({ length: field.min ?? (field.optional ? 0 : 1) }, () => emptyRow(field.columns));
      } else if (field.type === "checks") {
        form[field.key] = [];
      } else {
        form[field.key] = field.default ?? "";
      }
      delete autoFilled[field.key];
    }
  };
  for (const section of sections) {
    // Data orang tua catin hanya boleh mengikuti catin yang sedang dicari.
    // Jangan mengisi orang tua catin wanita dari NIK catin pria, atau sebaliknya.
    if (!options.force && section.parentOf && residentRole && section.parentOf !== residentRole) {
      // Bila sebelumnya terisi otomatis dari pencarian catin lain, jangan biarkan
      // data lama terlihat seperti data orang tua pasangan yang baru dicari.
      clearAutoFilledSection(section);
      continue;
    }
    for (const field of section.fields) {
      if (field.type === "rows") {
        if (field.autoByType) continue; // disusun oleh syncFamilyRows (mengikuti Jenis Kepindahan)
        if (field.fromHousehold) {
          // Daftar anggota keluarga = anggota KK yang terdaftar di database. Isian manual tidak ditimpa.
          const household = householdOf(autoFilled);
          const current = form[field.key];
          const manual = Array.isArray(current) && current.some((row) => Object.values(row).some(isFilled)) && !autoFilled[field.key];
          if (household.length && !manual) {
            const heads = pickFamily("head", household);
            const ordered = [...heads, ...household.filter((p) => !heads.includes(p))].slice(0, field.max ?? 20);
            form[field.key] = ordered.map((p) => rowFromPerson(field, p));
            autoFilled[field.key] = true;
            filled.push(field.key);
          } else if (!household.length && autoFilled[field.key]) {
            form[field.key] = Array.from({ length: field.min ?? (field.optional ? 0 : 1) }, () => emptyRow(field.columns));
            delete autoFilled[field.key];
          }
          continue;
        }
        if (field.key === "familyMembers" && Array.isArray(resident.household)) {
          const current = form[field.key];
          const manual = Array.isArray(current)
            && current.some((row) => Object.values(row).some(isFilled))
            && !autoFilled[field.key];
          if (!manual && resident.household.length) {
            form[field.key] = uniquePeopleByNik(resident.household).map((person) => ({
              nik: personNik(person),
              name: person.fullName ?? person.full_name ?? "",
              validUntil: "",
              shdk: person.familyRelationship ?? person.family_relationship ?? person.familyRelation ?? person.shdk ?? "",
            }));
            autoFilled[field.key] = true;
            filled.push(field.key);
          }
        }
        continue;
      }
      if (field.type === "checks" || (/^reporter/i.test(field.key) && !field.from)) continue;
      const alias = identityAliases.find(a => a.keys.includes(field.key) || (directIdentityKeys.has(field.key) && a.labels.some(l => norm(l) === norm(field.label))));
      const source = field.from || alias?.from;
      if (!source) continue;
      const raw = lookup(source);
      if (!isFilled(raw)) {
        // Bila NIK diganti ke warga yang belum menikah/tidak memiliki pasangan,
        // jangan tinggalkan data pasangan otomatis dari pencarian sebelumnya.
        if (/^(spouse|asHusband|asWife):/.test(String(field.from ?? "")) && autoFilled[field.key]) {
          form[field.key] = field.default ?? "";
          delete autoFilled[field.key];
        }
        continue;
      }
      const current = form[field.key];
      // Pencarian catin adalah perintah eksplisit untuk mengganti isi blok catin
      // dan orang tuanya dengan hasil NIK yang baru dicari. Pencarian pemohon
      // biasa tetap memakai perilaku aman: isian manual tidak ditimpa.
      const manual = !options.force && isFilled(current) && !autoFilled[field.key] && (field.default === undefined || current !== field.default);
      if (manual) continue;
      form[field.key] = field.type === "date" ? toDate(raw) : matchOption(field, raw);
      autoFilled[field.key] = true;
      if (!filled.includes(field.key)) filled.push(field.key);
    }
  }
  if (hasFamilyRows) {
    for (const key of syncFamilyRows(form, sections, autoFilled, prevHousehold)) if (!filled.includes(key)) filled.push(key);
  }
  return filled;
}

/* Pencarian khusus calon pengantin: section calon suami/istri memakai `from` berbentuk
   asGroom:* atau asBride:* agar bisa terisi dari NIK pemohon utama. Saat NIK pasangan
   dicari langsung, blok yang dipilih harus menerima data warga tanpa bergantung gendernya. */
export function applyResidentToSection(form, section, resident, autoFilled = {}) {
  const directSection = {
    ...section,
    fields: section.fields.map((field) => ({
      ...field,
      from: field.from?.includes(":") ? field.from.split(":").slice(1).join(":") : field.from,
    })),
  };
  return applyResident(form, [directSection], resident, autoFilled, { force: true });
}

export function applyResidentToSections(form, section, parentSections, resident, autoFilled = {}) {
  const filled = applyResidentToSection(form, section, resident, autoFilled);
  return [...filled, ...applyResident(form, parentSections, resident, autoFilled, { force: true }).filter((key) => !filled.includes(key))];
}

/* Lokasi halaman Verifikasi + Otorisasi setelah surat disimpan: LetterDetailView (route `letter-detail`).
   Halaman itu membuka satu pengajuan per id; surat pertama yang dibuka. Untuk paket, seluruh id dibawa lewat
   `?with=<id>,<id>` supaya halaman detail menampilkan dropdown pilihan surat (pratinjau & unduh per surat). */
export const reviewLocation = (ids) => ({
  name: "letter-detail",
  params: { id: ids[0] },
  ...(ids.length > 1 ? { query: { with: ids.join(",") } } : {}),
});

/* ---------- Validasi ---------- */
export function validateFields(sections, form) {
  const e = {};
  for (const section of sections) {
    for (const field of section.fields) {
      if (!visible(field, form)) continue;
      const v = form[field.key];
      const isFieldOptional = Boolean(field.optional || field.required === false);
      if (field.type === "rows") {
        const rows = v.filter((r) => Object.values(r).some(isFilled));
        if (!isFieldOptional && rows.length < (field.min ?? 1)) e[field.key] = `${field.label} minimal ${field.min ?? 1} baris.`;
        // 3. validateFields: dua baris yang memakai field.columns
        else if (rows.some((r) => (field.columns ?? []).some((c) => !c.optional && !isFilled(r[c.key])))) e[field.key] = "Lengkapi semua kolom pada setiap baris yang diisi.";
        continue;
      }
      if (!isFilled(v)) {
        if (!isFieldOptional && !section.requireOne) e[field.key] = `${field.label} wajib diisi.`;
        continue;
      }
      if (field.digits && !new RegExp(`^\\d{${field.digits}}$`).test(String(v).trim())) e[field.key] = `${field.label} harus ${field.digits} digit angka.`;
      if (field.key === "whatsapp" && !/^(\+62|62|0)8\d{7,12}$/.test(String(v).replace(/[\s-]/g, ""))) e[field.key] = "Nomor WhatsApp tidak valid.";
    }
    // section.requireOne: minimal satu isian di section ini harus terisi (mis. jenis permohonan pada F-1.02)
    if (section.requireOne && !section.fields.some((x) => isFilled(form[x.key]))) e[section.fields[0].key] = "Pilih minimal satu jenis permohonan.";
  }
  return e;
}

export function validateDocs(docs, files) {
  const e = {};
  if (DOCS_OPTIONAL) return e;
  for (const d of docs) if (!files[d.id] && !d.optional) e[d.id] = `${d.label} wajib diunggah.`;
  return e;
}

/* Cek 1 file: kembalikan pesan error atau null. */
export function checkFile(file) {
  if (!file) return "File tidak terbaca.";
  if (file.size > MAX_FILE_MB * 1024 * 1024) return `Ukuran file maksimal ${MAX_FILE_MB} MB (file ini ${(file.size / 1024 / 1024).toFixed(1)} MB).`;
  const okType = ACCEPTED_TYPES.includes(file.type) || /\.(pdf|jpe?g|png|webp|heic)$/i.test(file.name || "");
  if (!okType) return "Format file harus JPG, PNG, atau PDF.";
  return null;
}

export const fileSizeLabel = (file) => {
  const kb = file.size / 1024;
  return kb < 1024 ? `${Math.max(1, Math.round(kb))} KB` : `${(kb / 1024).toFixed(1)} MB`;
};

/* ---------- Isian otomatis antar surat ----------
   Banyak surat memakai kunci field berbeda untuk orang yang sama (mis. `name` = pemohon,
   `groomName` = calon suami). `aliases` = daftar pasangan kunci yang artinya sama; pasangan
   yang bersinggungan digabung jadi satu kelompok. */
export function buildAliasIndex(pairs = []) {
  const parent = new Map();
  const find = (k) => {
    if (!parent.has(k)) parent.set(k, k);
    while (parent.get(k) !== k) {
      parent.set(k, parent.get(parent.get(k)));
      k = parent.get(k);
    }
    return k;
  };
  for (const [a, b] of pairs) parent.set(find(a), find(b));
  const groups = new Map();
  for (const k of parent.keys()) {
    const r = find(k);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(k);
  }
  const index = {};
  for (const members of groups.values()) for (const k of members) index[k] = members;
  return index;
}

/* Isi field yang MASIH KOSONG dari kunci setara yang sudah terisi. Nilai yang sudah ada
   (termasuk hasil revisi pengguna) tidak pernah ditimpa. Mengembalikan daftar kunci yang terisi. */
export function applyAliases(form, sections, index) {
  const filled = [];
  const aliasValue = (field, peer, value) => {
    const hasCatinOption = Array.isArray(field.options) && field.options.some((o) => {
      const optVal = String(o && typeof o === "object" ? (o.value ?? o.label) : o).toLowerCase();
      return ["jejaka", "perawan", "duda", "janda", "beristri"].includes(optVal);
    });
    if (hasCatinOption) {
      const status = bareOption(value);
      if (/jejaka|perawan|belum|lajang|single|unmarried/.test(status)) {
        return field.options.some((o) => /jejaka/i.test(o?.value ?? o)) ? "Jejaka" : "Perawan";
      }
      if (/duda|janda|cerai|widow|balu/.test(status)) {
        return field.options.some((o) => /duda/i.test(o?.value ?? o)) ? "Duda" : "Janda";
      }
      if (/beristri|kawin|menikah|married/.test(status)) {
        return field.options.some((o) => /beristri/i.test(o?.value ?? o)) ? "Beristri" : (field.options.some((o) => /duda/i.test(o?.value ?? o)) ? "Beristri" : "Kawin");
      }
    }
    if (field.key === "maritalStatus" && /status$/i.test(String(peer))) {
      const status = bareOption(value);
      if (/jejaka|perawan|belum|lajang|single|unmarried/.test(status)) return "Belum Kawin";
      if (/duda|janda|cerai|widow|balu/.test(status)) return "Cerai Hidup";
      if (/beristri|kawin|menikah|married/.test(status)) return "Kawin";
    }
    return value;
  };
  for (const section of sections) {
    for (const field of section.fields) {
      if (field.type === "rows" || field.type === "checks") continue;
      if (!visible(field, form) || isFilled(form[field.key])) continue;
      const peer = (index[field.key] ?? []).find((k) => k !== field.key && isFilled(form[k]));
      if (!peer) continue;
      const v = aliasValue(field, peer, form[peer]);
      form[field.key] = v instanceof Date ? new Date(v.getTime()) : v;
      filled.push(field.key);
    }
  }
  return filled;
}

/* Sinkronisasi data wali nikah (paket permohonan nikah perempuan):
   - Jika pilih "Ayah Kandung": data wali nikah (guardian*) diisi otomatis dari data ayah catin wanita (brideFather*).
   - Jika pilih "Wali Nasab": data wali nikah (guardian*) diisi dari isian manual wali nasab (wali*). */
export function syncWaliNikah(form, bundleSlug = "permohonan-nikah-perempuan") {
  if (bundleSlug && bundleSlug !== "permohonan-nikah-perempuan") return;
  const isNasab = String(form.waliType ?? "").trim() === "Wali Nasab";
  if (isNasab) {
    if (form.waliName !== undefined) form.guardianName = form.waliName;
    if (form.waliBin !== undefined) form.guardianBin = form.waliBin;
    if (form.waliNik !== undefined) form.guardianNik = form.waliNik;
    if (form.waliBirthPlace !== undefined) form.guardianBirthPlace = form.waliBirthPlace;
    if (form.waliBirthDate !== undefined) form.guardianBirthDate = form.waliBirthDate;
    if (form.waliNationality !== undefined) form.guardianNationality = form.waliNationality;
    if (form.waliReligion !== undefined) form.guardianReligion = form.waliReligion;
    if (form.waliOccupation !== undefined) form.guardianOccupation = form.waliOccupation;
    if (form.waliAddress !== undefined) form.guardianAddress = form.waliAddress;
    if (form.waliRelation !== undefined) form.guardianRelation = form.waliRelation;
    if (form.waliReason !== undefined) form.guardianReason = form.waliReason;
  } else {
    // Ayah Kandung
    if (form.brideFatherName !== undefined) form.guardianName = form.brideFatherName;
    if (form.brideFatherBin !== undefined) form.guardianBin = form.brideFatherBin;
    if (form.brideFatherNik !== undefined) form.guardianNik = form.brideFatherNik;
    if (form.brideFatherBirthPlace !== undefined) form.guardianBirthPlace = form.brideFatherBirthPlace;
    if (form.brideFatherBirthDate !== undefined) form.guardianBirthDate = form.brideFatherBirthDate;
    if (form.brideFatherNationality !== undefined) form.guardianNationality = form.brideFatherNationality || "WNI";
    if (form.brideFatherReligion !== undefined) form.guardianReligion = form.brideFatherReligion;
    if (form.brideFatherOccupation !== undefined) form.guardianOccupation = form.brideFatherOccupation;
    if (form.brideFatherAddress !== undefined) form.guardianAddress = form.brideFatherAddress;
    form.guardianRelation = "Ayah kandung";
    form.guardianReason = "";
  }
}

/* Area isi halaman admin adalah <main> yang bisa di-scroll (bukan window), jadi scroll ke atas lewat elemen itu. */
export function scrollTop() {
  const main = document.querySelector("main.overflow-y-auto");
  (main ?? window).scrollTo({ top: 0, behavior: "smooth" });
}

/* Data pemohon (NIK, nama, telepon, alamat) diambil dari field yang punya `from` yang sesuai (hasil pencarian NIK).
   Dipakai saat menyimpan pengajuan ke backend. `sections` = daftar section surat, `values` = isi form.
   PENTING: surat yang tidak punya field `from: "address"` menghasilkan applicant.address kosong → backend menolak (422). */
const APPLICANT_FROM = { nik: "nik", name: "fullName", phone: "phoneNumber", address: "address" };
const APPLICANT_LABELS = {
  nik: ["nik", "nik pemohon", "nomor induk kependudukan"],
  name: ["nama", "nama pemohon", "nama lengkap", "nama warga"],
  phone: ["nomor telepon", "telepon", "nomor hp", "whatsapp"],
  address: ["alamat", "alamat pemohon", "alamat sesuai ktp", "alamat tempat tinggal"],
};
const normalizeApplicantText = (v) => String(v ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
export function applicantOf(sections, values, preferredRole = null) {
  // Pada form nikah dua catin, tidak ada lagi satu pencarian pemohon umum.
  // Ambil metadata pemohon dari blok catin utama agar payload tetap punya
  // identitas, bukan salah mengambil nama ayah/ibu dari section sebelumnya.
  let primaryCatin = null;
  if (preferredRole === "bride") {
    primaryCatin = sections.find((section) => section.lookupKey === "bride")
      ?? sections.find((section) => section.lookupKey === "groom");
  } else if (preferredRole === "groom") {
    primaryCatin = sections.find((section) => section.lookupKey === "groom")
      ?? sections.find((section) => section.lookupKey === "bride");
  } else {
    primaryCatin = sections.find((section) => section.lookupKey === "groom")
      ?? sections.find((section) => section.lookupKey === "bride");
  }
  const fields = [
    ...(primaryCatin?.fields ?? []),
    ...sections.filter((section) => section !== primaryCatin).flatMap((section) => section.fields ?? []),
  ];
  const pick = (kind, from) => {
    let f = fields.find((x) => x.from === from && String(values[x.key] ?? "").trim());
    if (!f) f = fields.find((x) => (APPLICANT_LABELS[kind] || []).some(label => normalizeApplicantText(label) === normalizeApplicantText(x.label)) && String(values[x.key] ?? "").trim());
    if (!f) f = fields.find((x) => {
      const k = normalizeApplicantText(x.key), labels = (APPLICANT_LABELS[kind] || []).map(normalizeApplicantText);
      return (labels.includes(k) || labels.some(label => normalizeApplicantText(x.label).includes(label))) && String(values[x.key] ?? "").trim();
    });
    return f ? String(values[f.key]).trim() : "";
  };
  return Object.fromEntries(Object.entries(APPLICANT_FROM).map(([k, from]) => [k, pick(k, from)]));
}

/* Setelah "Lanjut" gagal validasi: scroll ke isian wajib pertama (urutan tampil di layar) yang belum terisi lalu fokuskan.
   keys = key isian yang error (mis. Object.keys(validateFields(...))). Elemen dicari lewat atribut data-field-key di LetterFormFields. */
export function focusFirstInvalid(keys = []) {
  const wanted = new Set(keys.filter((k) => k && !k.startsWith("_")));
  const go = (tries = 0) => {
    const el = [...document.querySelectorAll("[data-field-key]")].find((n) => wanted.has(n.dataset.fieldKey));
    if (!el) return tries < 5 ? requestAnimationFrame(() => go(tries + 1)) : undefined; // halaman/surat baru mungkin belum selesai dirender
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.querySelector("input:not([type=hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex='-1'])")?.focus({ preventScroll: true });
  };
  requestAnimationFrame(() => go());
}


/* Pasangan kunci yang SELALU dianggap sama di semua paket surat (digabung dengan `bundle.aliases`).
   Dipakai BundleWizard: isian yang masih kosong terisi otomatis dari surat lain yang sudah diisi, walau nama kuncinya beda.
   Kunci yang namanya persis sama sudah otomatis dibagi antar surat (satu form untuk semua surat dalam paket).
   Sengaja TIDAK memasukkan alamat (address ↔ originAddress): di surat pindah datang/SKTS alamat asal berbeda dengan alamat pemohon. */
export const COMMON_ALIASES = [
  // Nomor KK (KTP/Pindah WNI = kkNumber, F-1.02/Akta/SKTS = familyCardNumber, Pindah Datang = originKkNumber)
  ["kkNumber", "familyCardNumber"],
  ["kkNumber", "originKkNumber"],
  // Nama Kepala Keluarga
  ["headOfFamily", "headOfFamilyName"],
  ["headOfFamily", "originHeadOfFamily"],
  // Nomor telepon / WhatsApp pemohon
  ["whatsapp", "phone"],
  ["phone", "applicantPhone"],
];