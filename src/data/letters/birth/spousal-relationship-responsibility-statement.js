// Surat Pernyataan Tanggung Jawab Mutlak Kebenaran Sebagai Pasangan Suami Istri
// Template PDF: letters/birth/spousal-relationship-responsibility-statement.blade.php
// 1 file = 1 surat. Isi `sections` (langkah 1) dan `documents` (langkah 2).
// Langkah 3 (cek ulang, ceklis dokumen asli, kirim, pop-up hasil) sudah ditangani LetterWizard.
import { arrange, DOC, f, opt, birthSpouseApplicant, birthSpousePerson } from "@/data/letterFields";

/* Penjelasan per blok untuk pengisi. Kuncinya = judul blok (jangan diubah, dipakai arrange). */
const HINTS = {
  "Data Pemohon":
    "Orang yang MENANDATANGANI surat ini.",
  "Data Suami":
    "Data suami dari pasangan suami istri yang dinyatakan.",
  "Data Istri":
    "Data istri dari pasangan suami istri yang dinyatakan.",
  "Data Perkawinan":
    "Nomor KK tempat suami dan istri tercantum, serta tanggal perkawinan (opsional).",
};
const withHints = (list) => list.map((s) => (HINTS[s.title] ? { ...s, hint: HINTS[s.title] } : s));

const UNKNOWN = "";

// Langkah 1: isian sesuai surat yang diajukan. PELAPOR tidak ada di sini: diisi petugas/admin kalurahan.
export const sections = withHints(arrange(
  [
    birthSpouseApplicant(),
    birthSpousePerson("husband", "Data Suami"),
    birthSpousePerson("wife", "Data Istri"),
    {
      title: "Data Perkawinan",
      fields: [f.date("marriageDate", "Tanggal Perkawinan", { optional: true })],
    },
    // Saksi opsional seluruhnya: baris boleh dikosongkan, dan baris yang diisi boleh hanya sebagian kolom (mis. nama saja).
    {
      title: "Saksi",
      fields: [
        f.rows(
          "marriageWitnesses",
          "Saksi Perkawinan",
          [
            { key: "name", label: "Nama Saksi", optional: true },
            { key: "nik", label: "NIK Saksi", optional: true },
          ],
          { optional: true, max: 2 },
        ),
      ],
    },
  ],
  {
    // Urutan blok (judul). Pindahkan baris untuk mengubah urutan.
    order: ["Data Pemohon", "Data Suami", "Data Istri", "Data Perkawinan", "Saksi"],
    // Urutan isian di tiap blok (key = variabel blade). Status hubungan tetap di Pemohon;
    // Nomor KK dipindah ke Data Perkawinan karena di surat satu kalimat dengan tanggal perkawinan.
    fields: {
      "Data Pemohon": [
        "name",                // Nama Lengkap
        "nik",                 // NIK
        "birthPlace",          // Tempat Lahir
        "birthDate",           // Tanggal Lahir
        "occupation",          // Pekerjaan
        "address",             // Alamat
        "familyRelationship",  // Status hubungan keluarga (opsional)
      ],
      "Data Suami": [
        "husbandName",
        "husbandNik",
        "husbandBirthPlace",
        "husbandBirthDate",
        "husbandOccupation",
        "husbandAddress",
      ],
      "Data Istri": [
        "wifeName",
        "wifeNik",
        "wifeBirthPlace",
        "wifeBirthDate",
        "wifeOccupation",
        "wifeAddress",
      ],
      "Data Perkawinan": [
        "kkNumber",            // Nomor KK ("Sebagaimana tercantum dalam kartu keluarga (KK) Nomor ...")
        "marriageDate",        // Tanggal Perkawinan ("Yang perkawinannya belum tercatat ... pada ...")
      ],
      "Saksi": ["marriageWitnesses"],
    },
    // Ubah label/placeholder/hint/optional isian khusus surat ini.
    patch: {
      // Pemohon
      name: { label: "Nama Lengkap Pemohon (penandatangan)" },
      familyRelationship: {
        label: "Anda adalah ... dari pasangan suami istri di bawah",
        optional: true,
        hint: "",
      },
      // Suami: NIK & alamat tidak wajib (data orang tua sering tidak lengkap)
      husbandName: { label: "Nama Suami" },
      husbandNik: { label: "NIK Suami", optional: true, hint: UNKNOWN },
      husbandAddress: { optional: true, hint: UNKNOWN },
      // Istri
      wifeName: { label: "Nama Istri" },
      wifeNik: { label: "NIK Istri", optional: true, hint: UNKNOWN },
      wifeAddress: { optional: true, hint: UNKNOWN },
      // Perkawinan (termasuk Nomor KK)
      kkNumber: {
        label: "Nomor KK tempat suami & istri tercantum",
        placeholder: "16 digit",
        hint: "Terisi dari KK pemohon. Ganti bila suami dan istri tercantum di KK yang lain.",
      },
      marriageDate: {
        hint: "Tanggal suami istri menikah.",
      },
    },
  },
));

// Langkah 2: dokumen pendukung (opt(...) = tidak wajib)
export const documents = ["Fotokopi KTP suami dan istri", DOC.kk, opt(DOC.ktpSaksi)];

export const meta = {"title": "Surat Pernyataan Tanggung Jawab Mutlak Kebenaran Sebagai Pasangan Suami Istri", "code": "PHS"};