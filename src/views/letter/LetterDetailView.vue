<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useToast } from 'primevue/usetoast'
import AppButton from '@/components/common/AppButton.vue'
import AppModal from '@/components/common/AppModal.vue'
import AppSelect from '@/components/common/AppSelect.vue'
import { useAuthStore } from '@/stores/auth.store'
import { useLetterStore } from '@/stores/useLetterStore'
import { useLetterTypeStore } from '@/stores/useLetterTypeStore'
import {
  downloadLetterPdf,
  downloadPdfBlob,
  getLetterBundlePdf,
  getLetterPdf,
  getLetterRequestShareLink,
} from '@/services/letter-request.service'
import { mediaUrl } from '@/services/media'
import { getPublicFooterSettings } from '@/services/footer.service'
import { BUNDLES } from '@/data/letterBundles'

const route = useRoute()
const router = useRouter()
const toast = useToast()
const authStore = useAuthStore()
const letterStore = useLetterStore()
const typeStore = useLetterTypeStore()

/* ------------------------------- State ------------------------------- */

const record = ref(null)
const loading = ref(true)

// Verifikasi
const notes = ref('')
const verifying = ref(false)

// Otorisasi
const selectedSignerId = ref(null)
const signatureType = ref('manual')
const authorizing = ref(false)
const withStamp = ref(true) // pilihan: TTE + stempel atau TTE saja
const stampUrl = ref('') // stempel desa (Pengaturan Footer) - otomatis ditumpuk di atas TTD saat TTE
const stampAvailability = ref('loading') // loading | available | missing | error

// Preview & unduhan
const selectedLetterId = ref(null) // id pengajuan (surat) yang sedang dipilih di dropdown
const bundleRecords = ref([]) // semua surat dalam paket (urutan sama dengan ?with=); kosong untuk surat tunggal
const previewUrl = ref('')
const previewLoading = ref(false)
const previewError = ref('')
const previewFrame = ref(null)
const pageRoot = ref(null)
let initialScrollPending = true
const downloading = ref(false)
const downloadingBundle = ref(false)
const printingBundle = ref(false)
const actionModalVisible = ref(false)
const actionModalType = ref('download') // 'download' | 'print'
let previewToken = 0

/* ------------------------------ Konstanta ------------------------------ */

const statusMeta = {
  submitted: { label: 'Pending', class: 'bg-amber-100 text-amber-700' },
  verified: { label: 'Pending', class: 'bg-amber-100 text-amber-700' },
  authorized: { label: 'Selesai', class: 'bg-emerald-100 text-emerald-700' },
  completed: { label: 'Selesai', class: 'bg-emerald-100 text-emerald-700' },
  rejected: { label: 'Ditolak', class: 'bg-red-100 text-red-700' },
}

const signatureOptions = [
  { value: 'digital', label: 'Tanda Tangan Digital (TTE)' },
  { value: 'manual', label: 'Tanda Tangan Manual + Cap Desa' },
]

/* ------------------------------ Hak akses ------------------------------ */

// Sama seperti sidebar: kalau daftar permission tidak tersedia, anggap boleh.
function hasPermission(permission) {
  const permissions = authStore.user?.permissions
  return !Array.isArray(permissions) || permissions.includes(permission)
}

/* ------------------------------ Status ------------------------------ */

const backendStatus = computed(() => record.value?.backendStatus)
const status = computed(
  () =>
    statusMeta[backendStatus.value] ?? {
      label: record.value?.status ?? '-',
      class: 'bg-slate-100 text-slate-700',
    },
)

const isAuthorized = computed(() => ['authorized', 'completed'].includes(backendStatus.value))
const isRejected = computed(() => backendStatus.value === 'rejected')
const canVerify = computed(() => backendStatus.value === 'submitted' && hasPermission('verifikasi-surat'))
const canAuthorize = computed(() => backendStatus.value === 'verified' && hasPermission('otorisasi-surat'))
const showAuthorizationCard = computed(() =>
  ['verified', 'authorized', 'completed', 'rejected'].includes(backendStatus.value),
)

/* --------------------------- Informasi pemohon --------------------------- */

const infoCells = computed(() => {
  if (!record.value) return []
  return [
    { label: 'Nama Pemohon', value: record.value.citizenName },
    { label: 'NIK', value: record.value.citizenId },
    { label: 'Nomor Telepon', value: record.value.citizenPhone },
    { label: 'Jenis Surat', value: record.value.purpose },
    { label: 'Kategori', value: record.value.category },
    { label: 'Sumber', value: record.value.source },
    { label: 'Tanggal Pengajuan', value: record.value.date },
  ]
})

/* ------------------------------ Lampiran ------------------------------ */

const attachments = computed(() => record.value?.attachments ?? [])
const isImage = (name) => /\.(png|jpe?g|gif|webp|bmp)$/i.test(name || '')
const isPdf = (name) => /\.pdf$/i.test(name || '')
const documentName = (item) => item?.letter_type_document?.document_name || 'Dokumen'

function attachmentIcon(item) {
  if (isPdf(item.file_name)) return 'pi pi-file-pdf'
  if (/ktp/i.test(documentName(item)) || /ktp/i.test(item.file_name || '')) return 'pi pi-id-card'
  if (isImage(item.file_name)) return 'pi pi-image'
  return 'pi pi-file'
}

function openAttachment(item) {
  if (item?.file_path) window.open(mediaUrl(item.file_path), '_blank', 'noopener,noreferrer')
}

/* ------------------------- Hasil verifikasi ------------------------- */

const verifierName = computed(() => {
  const name = record.value?.verifiedBy
  return name && name !== '-' ? name : '-'
})

const verifierRole = computed(() => {
  const role = record.value?.verifier?.role
  if (!role) return ''
  const text = String(role).replace(/[_-]+/g, ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
})

function formatDateTime(value) {
  if (!value) return '-'
  const date = new Date(value)
  const day = date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  })
  const time = date
    .toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Jakarta',
    })
    .replace('.', ':')
  return `${day}, ${time} WIB`
}

/* --------------------------- Otorisasi / TTD --------------------------- */

const signerOptions = computed(() =>
  typeStore.signers.value.map((signer) => ({
    value: signer.staff_id,
    label: `${signer.name} - ${signer.position}`,
  })),
)

const selectedSigner = computed(
  () => typeStore.signers.value.find((s) => s.staff_id === selectedSignerId.value) ?? null,
)

const signatureImageUrl = computed(() =>
  selectedSigner.value?.signature_image ? mediaUrl(selectedSigner.value.signature_image) : '',
)

// Stempel hanya dibubuhkan otomatis pada TTD digital (TTE). TTD manual = cap basah setelah dicetak.
const missingStamp = computed(
  () => signatureType.value === 'digital' && withStamp.value && stampAvailability.value === 'missing',
)
const availableStamp = computed(
  () => signatureType.value === 'digital' && withStamp.value && stampAvailability.value === 'available',
)
const stampCheckFailed = computed(
  () => signatureType.value === 'digital' && withStamp.value && stampAvailability.value === 'error',
)

async function loadStamp() {
  try {
    const data = await getPublicFooterSettings()
    stampUrl.value = data?.stamp ? mediaUrl(data.stamp) : ''
    stampAvailability.value = stampUrl.value ? 'available' : 'missing'
  } catch {
    stampUrl.value = ''
    stampAvailability.value = 'error'
  }
}

// TTD digital butuh gambar TTD milik penandatangan; TTD manual dikosongkan untuk tanda tangan basah.
const missingSignatureImage = computed(
  () =>
    signatureType.value === 'digital' &&
    !!selectedSigner.value &&
    !selectedSigner.value.signature_image,
)

const signerName = computed(() => {
  if (isAuthorized.value && record.value?.authorizedBy && record.value.authorizedBy !== '-') {
    return record.value.authorizedBy
  }
  return selectedSigner.value?.name ?? ''
})

const signerPosition = computed(() => {
  if (isAuthorized.value && record.value?.authorized_signer?.position) {
    return record.value.authorized_signer.position
  }
  return selectedSigner.value?.position ?? ''
})

const signatureLabel = computed(
  () => signatureOptions.find((option) => option.value === signatureType.value)?.label ?? '-',
)

/* ------------------------------ Preview ------------------------------ */

// Paket surat = beberapa pengajuan terpisah (1 surat = 1 request & 1 template PDF). Daftar id paket dibawa lewat
// ?with=<id>,<id> dari halaman Tambah Surat. Dropdown memilih surat mana yang dipratinjau, diunduh, dan diverifikasi.
const bundleIds = computed(() => {
  const raw = String(route.query.with ?? '')
  const ids = raw.split(',').map((v) => v.trim()).filter(Boolean)
  const current = String(route.params.id)
  return ids.length > 1 ? [...new Set(ids.includes(current) ? ids : [current, ...ids])] : []
})

const letterOptions = computed(() =>
  bundleRecords.value.map((letter, index) => ({
    value: letter.id,
    label: `${index + 1}. ${letter.purpose || 'Surat'} - ${statusMeta[letter.backendStatus]?.label ?? letter.status ?? '-'}`,
  })),
)
const hasMultipleLetters = computed(() => letterOptions.value.length > 1)

// Deteksi nama paket / bundle dari data surat atau template yang dimuat
const bundleTitle = computed(() => {
  if (!bundleRecords.value.length) return 'Paket Surat'

  if (route.query.bundle) {
    const found = BUNDLES.find((b) => b.slug === route.query.bundle)
    if (found) return found.title
  }

  const templateViews = bundleRecords.value
    .map((r) => String(r.templateView ?? '').toLowerCase())
    .filter(Boolean)
  if (templateViews.some((v) => v.includes('married-man'))) {
    return 'Permohonan Nikah Laki-laki'
  }
  if (templateViews.some((v) => v.includes('marriage-women'))) {
    return 'Permohonan Nikah Perempuan'
  }
  if (templateViews.some((v) => v.includes('death'))) {
    return 'Permohonan Akta Kematian'
  }
  if (templateViews.some((v) => v.includes('birth'))) {
    return 'Permohonan Akta Kelahiran'
  }
  if (templateViews.some((v) => v.includes('letter-c'))) {
    return 'Permohonan Data Letter C'
  }
  if (templateViews.some((v) => v.includes('relocation') || v.includes('pindah'))) {
    return 'Permohonan Pindah WNI'
  }

  const letterTitles = bundleRecords.value.map((r) => String(r.purpose ?? '').toLowerCase().trim())
  let bestMatch = null
  let maxHits = 0
  for (const b of BUNDLES) {
    const hits = b.letters.filter((l) =>
      letterTitles.some((t) => t.includes(l.title.toLowerCase()) || l.title.toLowerCase().includes(t)),
    ).length
    if (hits > maxHits) {
      maxHits = hits
      bestMatch = b
    }
  }
  if (bestMatch && maxHits > 0) {
    return bestMatch.title
  }

  const cat = record.value?.category
  if (cat && cat !== '-') {
    return `Paket ${cat}`
  }
  return 'Paket Surat'
})

async function loadBundle() {
  if (!bundleIds.value.length) {
    bundleRecords.value = []
    return
  }
  const results = await Promise.allSettled(
    bundleIds.value.map((id) => letterStore.getSuratById(id) ?? letterStore.fetchById(id)),
  )
  bundleRecords.value = results.filter((r) => r.status === 'fulfilled' && r.value).map((r) => r.value)
}

// Jaga daftar paket tetap sinkron setelah verifikasi/otorisasi mengubah status surat yang aktif.
function syncBundleRecord(updated) {
  const i = bundleRecords.value.findIndex((r) => String(r.id) === String(updated?.id))
  if (i >= 0) bundleRecords.value[i] = updated
}

async function readErrorMessage(error) {
  const data = error.response?.data
  if (data instanceof Blob) {
    try {
      return JSON.parse(await data.text()).message
    } catch {
      return ''
    }
  }
  return data?.message ?? ''
}

function clearPreviewUrl() {
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
  previewUrl.value = ''
}

async function loadPreview() {
  if (!record.value) return
  const token = ++previewToken
  previewLoading.value = true
  previewError.value = ''
  try {
    const blob = await getLetterPdf(record.value.id)
    if (token !== previewToken) return
    clearPreviewUrl()
    previewUrl.value = URL.createObjectURL(blob)
  } catch (error) {
    if (token !== previewToken) return
    clearPreviewUrl()
    previewError.value = (await readErrorMessage(error)) || 'Pratinjau dokumen gagal dimuat.'
  } finally {
    if (token === previewToken) previewLoading.value = false
  }
}

async function onLetterChange(value) {
  if (value === null || value === undefined || String(value) === String(record.value?.id)) return
  const target = bundleRecords.value.find((r) => String(r.id) === String(value))
  if (!target) return
  selectedLetterId.value = target.id
  applyRecord(target) // form verifikasi/otorisasi ikut berpindah ke surat yang dipilih
  router.replace({ name: 'letter-detail', params: { id: target.id }, query: route.query })
  loadPreview()
  try {
    const fresh = await letterStore.fetchById(target.id) // status terbaru (mis. sudah diotorisasi di tab lain)
    if (String(record.value?.id) === String(fresh.id)) {
      applyRecord(fresh)
      syncBundleRecord(fresh)
    }
  } catch {
    /* pakai data yang sudah ada */
  }
}

const safeFilePart = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)

function onClickDownload() {
  if (hasMultipleLetters.value) {
    actionModalType.value = 'download'
    actionModalVisible.value = true
  } else {
    downloadSinglePdf()
  }
}

function onClickPrint() {
  if (hasMultipleLetters.value) {
    actionModalType.value = 'print'
    actionModalVisible.value = true
  } else {
    printCurrentPreview()
  }
}

async function downloadSinglePdf() {
  if (!record.value) return
  downloading.value = true
  try {
    const blob = await downloadLetterPdf(record.value.id)
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${[record.value.requestId || 'surat', hasMultipleLetters.value ? safeFilePart(record.value.purpose) : ''].filter(Boolean).join('-')}.pdf`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    actionModalVisible.value = false
  } catch {
    toast.add({
      severity: 'error',
      summary: 'Gagal mengunduh surat',
      detail: 'Template PDF untuk tipe surat ini mungkin belum tersedia.',
      life: 3000,
    })
  } finally {
    downloading.value = false
  }
}

async function downloadBundlePdf() {
  if (!bundleIds.value.length) return
  downloadingBundle.value = true
  try {
    const filename = `${[
      safeFilePart(bundleTitle.value),
      record.value?.requestId || 'paket',
    ].filter(Boolean).join('-')}.pdf`
    const blob = await getLetterBundlePdf(bundleIds.value, { download: true, filename })
    downloadPdfBlob(blob, filename)
    actionModalVisible.value = false
  } catch (error) {
    toast.add({
      severity: 'error',
      summary: 'Gagal mengunduh bundle surat',
      detail: (await readErrorMessage(error)) || 'Terjadi kesalahan saat menggabungkan PDF surat.',
      life: 3000,
    })
  } finally {
    downloadingBundle.value = false
  }
}

function printCurrentPreview() {
  if (!previewUrl.value) return
  actionModalVisible.value = false
  try {
    previewFrame.value?.contentWindow?.focus()
    previewFrame.value?.contentWindow?.print()
  } catch {
    window.open(previewUrl.value, '_blank', 'noopener,noreferrer')
  }
}

async function printBundle() {
  if (!bundleIds.value.length) return
  printingBundle.value = true
  try {
    const blob = await getLetterBundlePdf(bundleIds.value)
    const url = URL.createObjectURL(blob)
    const printIframe = document.createElement('iframe')
    printIframe.style.position = 'fixed'
    printIframe.style.right = '0'
    printIframe.style.bottom = '0'
    printIframe.style.width = '0'
    printIframe.style.height = '0'
    printIframe.style.border = '0'
    printIframe.src = url
    document.body.appendChild(printIframe)
    printIframe.onload = () => {
      try {
        printIframe.contentWindow?.focus()
        printIframe.contentWindow?.print()
      } catch {
        window.open(url, '_blank', 'noopener,noreferrer')
      }
      setTimeout(() => {
        printIframe.remove()
        URL.revokeObjectURL(url)
      }, 60_000)
    }
    actionModalVisible.value = false
  } catch (error) {
    toast.add({
      severity: 'error',
      summary: 'Gagal mencetak bundle surat',
      detail: (await readErrorMessage(error)) || 'Terjadi kesalahan saat menggabungkan PDF surat.',
      life: 3000,
    })
  } finally {
    printingBundle.value = false
  }
}

function printPreview() {
  if (!previewUrl.value) return
  try {
    previewFrame.value?.contentWindow?.focus()
    previewFrame.value?.contentWindow?.print()
  } catch {
    window.open(previewUrl.value, '_blank', 'noopener,noreferrer')
  }
}

/* ------------------------- Posisi scroll halaman ------------------------- */

// Layout admin men-scroll sebuah container (bukan window), jadi posisi scroll
// halaman sebelumnya terbawa. Selain itu viewer PDF di iframe bisa menarik
// fokus dan menggulung halaman ke bawah. Reset semua ancestor yang bisa di-scroll.
function scrollToTop() {
  let el = pageRoot.value?.parentElement
  while (el) {
    if (el.scrollHeight > el.clientHeight && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) {
      el.scrollTop = 0
    }
    el = el.parentElement
  }
  window.scrollTo(0, 0)
}

function onPreviewLoad() {
  if (!initialScrollPending) return
  initialScrollPending = false
  scrollToTop()
  setTimeout(scrollToTop, 200)
}

/* --------------------------------- Muat data --------------------------------- */

function applyRecord(data) {
  record.value = data
  notes.value = data?.notes ?? ''
  selectedSignerId.value = data?.authorized_by_signer_id ?? data?.letter_type?.signer_id ?? null
  signatureType.value = data?.signature_type ?? 'manual'
  withStamp.value = data?.with_stamp ?? true
  selectedLetterId.value = data?.id ?? null
}

onMounted(async () => {
  scrollToTop()
  const cached = letterStore.getSuratById(route.params.id)
  if (cached) {
    applyRecord(cached)
    loading.value = false
  }
  loadBundle() // dropdown paket muncul secepatnya (pakai cache bila ada)
  loadStamp()

  try {
    const [fresh] = await Promise.all([
      letterStore.fetchById(route.params.id),
      typeStore.fetchSigners(),
    ])
    applyRecord(fresh)
    await loadBundle()
  } catch {
    if (!record.value) {
      toast.add({ severity: 'error', summary: 'Gagal memuat detail surat', life: 3000 })
    }
  } finally {
    loading.value = false
  }

  await nextTick()
  scrollToTop()
  loadPreview()
})

onBeforeUnmount(() => clearPreviewUrl())

/* -------------------------------- Aksi -------------------------------- */

async function verify(newStatus) {
  if (!record.value || !canVerify.value) return
  if (newStatus === 'rejected' && !notes.value.trim()) {
    toast.add({ severity: 'warn', summary: 'Isi catatan alasan penolakan terlebih dahulu', life: 2500 })
    return
  }

  verifying.value = true
  try {
    const updated = await letterStore.verifySurat(record.value.id, newStatus, notes.value.trim() || null)
    record.value = updated
    syncBundleRecord(updated)
    toast.add({
      severity: 'success',
      summary: newStatus === 'verified' ? 'Surat berhasil diverifikasi' : 'Surat berhasil ditolak',
      life: 2200,
    })
    // Disetujui: tetap di halaman ini supaya bisa langsung lanjut otorisasi.
    if (newStatus === 'rejected') {
      router.push({ name: 'letter-list', query: { highlight: updated.requestId } })
    }
  } catch (error) {
    toast.add({
      severity: 'error',
      summary: 'Perubahan status gagal',
      detail: error.response?.data?.message ?? 'Periksa status request.',
      life: 3000,
    })
  } finally {
    verifying.value = false
  }
}

async function authorize() {
  if (!record.value || !canAuthorize.value) return
  if (!selectedSignerId.value) {
    toast.add({ severity: 'warn', summary: 'Pilih penandatangan terlebih dahulu', life: 2500 })
    return
  }
  if (missingSignatureImage.value) {
    toast.add({
      severity: 'warn',
      summary: 'Penandatangan belum punya gambar TTD digital',
      detail: 'Unggah gambar TTD-nya dulu atau pilih tanda tangan manual.',
      life: 3500,
    })
    return
  }

  authorizing.value = true
  try {
    record.value = await letterStore.authorizeSurat(record.value.id, {
      status: 'authorized',
      authorized_by_signer_id: selectedSignerId.value,
      signature_type: signatureType.value,
      with_stamp: signatureType.value === 'digital' ? withStamp.value : false,
    })
    syncBundleRecord(record.value)
    toast.add({ severity: 'success', summary: 'Surat berhasil diotorisasi', life: 2200 })
    loadPreview()
  } catch (error) {
    toast.add({
      severity: 'error',
      summary: 'Otorisasi gagal',
      detail: error.response?.data?.message ?? 'Periksa status request.',
      life: 3000,
    })
  } finally {
    authorizing.value = false
  }
}

function normalizePhone(value) {
  if (!value) return null
  let digits = String(value).replace(/\D/g, '')
  if (!digits) return null
  if (digits.startsWith('0')) digits = '62' + digits.slice(1)
  else if (!digits.startsWith('62')) digits = '62' + digits
  return digits.length < 10 ? null : digits
}

async function sendNotification() {
  const r = record.value
  const phone = normalizePhone(r?.citizenPhone)
  if (!phone) {
    toast.add({
      severity: 'error',
      summary: 'Nomor WhatsApp pemohon tidak tersedia',
      detail: 'Tidak bisa mengirim notifikasi tanpa nomor telepon.',
      life: 3000,
    })
    return
  }
  const waWindow = window.open('about:blank', '_blank')
  if (!waWindow) {
    toast.add({
      severity: 'error',
      summary: 'Gagal membuka WhatsApp',
      detail: 'Popup diblokir browser. Izinkan popup lalu coba lagi.',
      life: 3500,
    })
    return
  }

  try {
    const { url } = await getLetterRequestShareLink(r.id)
    const requestCode = r.requestId || r.request_code || '-'
    const rejected = backendStatus.value === 'rejected'
    const completed = backendStatus.value === 'completed'
    const number = r.letterNumber ? `\nNomor Surat: ${r.letterNumber}` : ''
    const reason = r.notes || r.rejection_reason || r.rejectionReason
    const how = r.signature_type === 'digital'
      ? 'Surat telah ditandatangani secara digital (TTE).'
      : 'Silakan datang ke kantor kalurahan untuk proses tanda tangan dan cap resmi.'
    const statusMessage = rejected
      ? `Pengajuan *${r.purpose}* Anda (No. Permohonan: ${requestCode}) telah *DITOLAK*.${reason ? `\nAlasan: ${reason}` : ''}`
      : completed
        ? `Pengajuan *${r.purpose}* Anda (No. Permohonan: ${requestCode})${number} telah *SELESAI*.\n${how}`
        : `Pengajuan *${r.purpose}* Anda (No. Permohonan: ${requestCode})${number} telah *DISETUJUI*.\n${how}`
    const message =
      `Halo ${r.citizenName || 'Bapak/Ibu'},\n\n${statusMessage}\n\n` +
      `Cek status pengajuan${rejected ? '' : ' dan lihat/unduh surat PDF'} melalui tautan berikut:\n${url}\n\n` +
      'Tautan ini berlaku selama 30 hari. Terima kasih.'
    waWindow.location.href = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
  } catch (error) {
    waWindow.close()
    toast.add({
      severity: 'error',
      summary: 'Template WhatsApp gagal disiapkan',
      detail: error.response?.data?.message ?? 'Gagal membuat tautan akses pengajuan.',
      life: 3500,
    })
  }
}
</script>

<template>
  <div ref="pageRoot" class="min-w-0 max-w-full overflow-x-hidden">
    <div v-if="loading" class="p-6 text-base text-slate-500">Memuat detail...</div>

    <div v-else-if="!record" class="max-w-md mx-auto text-center py-20 px-4">
      <p class="text-slate-500 text-base mb-4">Data surat tidak ditemukan.</p>
      <AppButton label="Kembali" variant="outline" @click="router.push('/letter')" />
    </div>

    <div v-else class="min-w-0">
      <!-- Header -->
      <div class="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <h1 class="text-2xl sm:text-3xl font-bold text-slate-800 break-words">
            Detail Surat #{{ record.requestId }}
          </h1>
          <span
            class="mt-2 inline-block text-sm font-semibold rounded px-2 py-0.5"
            :class="status.class"
          >
            {{ status.label }}
          </span>
        </div>
        <AppButton label="Kembali" variant="outline" @click="router.push('/letter')" />
      </div>

      <!-- Informasi pemohon: kartu selebar halaman (landscape) -->
      <section class="bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-5 mb-5 min-w-0">
        <h2 class="font-semibold text-slate-800 mb-3 text-lg">Informasi Pemohon</h2>
        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <div
            v-for="cell in infoCells"
            :key="cell.label"
            class="border border-slate-200 rounded-lg px-4 py-3 flex flex-col gap-0.5 min-w-0"
          >
            <p class="text-sm font-semibold text-slate-800">{{ cell.label }}</p>
            <p class="text-base text-slate-600 break-words">{{ cell.value || '-' }}</p>
          </div>
          <div class="border border-slate-200 rounded-lg px-4 py-3 flex flex-col gap-0.5 min-w-0">
            <p class="text-sm font-semibold text-slate-800">Alamat Lengkap</p>
            <p class="text-base text-slate-600 break-words">{{ record.citizenAddress || '-' }}</p>
          </div>
        </div>
      </section>

      <div class="grid grid-cols-1 lg:grid-cols-[420px_minmax(0,1fr)] gap-5 items-start min-w-0">
        <!-- ===================== Kolom kiri: data & tindakan ===================== -->
        <div class="flex flex-col gap-4 min-w-0">
          <!-- Dokumen terlampir -->
          <section class="bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-5 min-w-0">
            <h2 class="font-semibold text-slate-800 mb-3 text-lg">Dokumen Terlampir</h2>
            <div v-if="attachments.length" class="flex flex-col gap-2">
              <div
                v-for="item in attachments"
                :key="item.attachment_id"
                class="flex items-center justify-between gap-2 border border-slate-200 rounded-lg px-3 py-2"
              >
                <div class="flex items-center gap-3 min-w-0">
                  <div
                    class="w-9 h-9 shrink-0 rounded-lg bg-slate-100 flex items-center justify-center text-slate-600"
                  >
                    <i :class="attachmentIcon(item)" />
                  </div>
                  <div class="min-w-0">
                    <p class="text-base font-medium text-slate-800 truncate">{{ item.file_name }}</p>
                    <p class="text-sm text-slate-500 truncate">{{ documentName(item) }}</p>
                  </div>
                </div>
                <button
                  type="button"
                  class="w-8 h-8 shrink-0 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                  title="Buka lampiran"
                  @click="openAttachment(item)"
                >
                  <i class="pi pi-external-link" />
                </button>
              </div>
            </div>
            <p v-else class="text-base text-slate-500">Belum ada lampiran.</p>
          </section>

          <!-- Langkah 1: Verifikasi -->
          <section class="bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-5 min-w-0">
            <h2 class="flex items-center gap-2 font-semibold text-slate-800 mb-3 text-lg">
              <i class="pi pi-check-circle text-slate-600" />
              Verifikasi
            </h2>

            <template v-if="canVerify">
              <label class="text-sm font-semibold text-slate-500 mb-1 block">
                Catatan untuk pemohon (wajib diisi jika menolak)
              </label>
              <textarea
                v-model="notes"
                rows="4"
                placeholder="Tuliskan alasan penolakan atau catatan tambahan di sini..."
                class="w-full border border-slate-300 rounded-lg px-3 py-2 text-base resize-y outline-none focus:border-slate-500 focus:ring-1 focus:ring-slate-500 transition-colors"
              />
              <p class="text-sm text-slate-500 my-3">
                Pastikan semua dokumen telah diperiksa sebelum mengambil keputusan.
              </p>
              <div class="flex flex-col gap-2">
                <AppButton
                  label="Setujui Permohonan"
                  icon="pi pi-check-circle"
                  variant="dark"
                  class="w-full"
                  :loading="verifying"
                  @click="verify('verified')"
                />
                <AppButton
                  label="Tolak Permohonan"
                  icon="pi pi-times-circle"
                  variant="outline"
                  class="w-full"
                  :disabled="verifying"
                  @click="verify('rejected')"
                />
              </div>
            </template>

            <template v-else-if="backendStatus === 'submitted'">
              <p class="text-base text-slate-500 bg-slate-50 rounded-lg p-3">
                Surat ini menunggu verifikasi. Anda tidak memiliki hak akses untuk memverifikasi.
              </p>
            </template>

            <template v-else>
              <div class="mb-3">
                <p class="text-sm text-slate-500">Diverifikasi Oleh</p>
                <p class="text-base font-semibold text-slate-800 break-words">{{ verifierName }}</p>
                <p v-if="verifierRole" class="text-sm text-slate-500">{{ verifierRole }}</p>
              </div>
              <div class="mb-3">
                <p class="text-sm text-slate-500">Waktu Verifikasi</p>
                <p class="text-sm text-slate-800">{{ formatDateTime(record.verified_at) }}</p>
              </div>
              <div>
                <p class="text-sm text-slate-500 mb-1">
                  {{ isRejected ? 'Alasan Penolakan' : 'Catatan Verifikator' }}
                </p>
                <div
                  class="bg-slate-100 border border-slate-200 rounded-md px-3 py-2 text-sm text-slate-600 break-words"
                >
                  {{ record.notes || '-' }}
                </div>
              </div>
            </template>
          </section>

          <!-- Langkah 2: Otorisasi -->
          <section
            v-if="showAuthorizationCard"
            class="bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-5 min-w-0"
          >
            <h2 class="flex items-center gap-2 font-semibold text-slate-800 mb-3 text-lg">
              <i class="pi pi-key text-slate-600" />
              Otorisasi
            </h2>

            <template v-if="canAuthorize">
              <label class="block text-sm font-semibold text-slate-500 mb-1">
                Penandatangan
              </label>
              <AppSelect
                v-model="selectedSignerId"
                :options="signerOptions"
                placeholder="Pilih penandatangan"
                class="app-select-responsive w-full min-w-0 mb-3"
              />

              <label class="block text-sm font-semibold text-slate-500 mb-1">
                Jenis Tanda Tangan
              </label>
              <AppSelect
                v-model="signatureType"
                :options="signatureOptions"
                placeholder="Pilih jenis tanda tangan"
                class="app-select-responsive w-full min-w-0 mb-2"
              />
              <div
                class="mb-4 h-24 rounded-lg border border-dashed flex items-center justify-center overflow-hidden px-3 text-center"
                :class="missingSignatureImage ? 'border-red-300 bg-red-50' : 'border-slate-300 bg-slate-50'"
              >
                <div
                  v-if="signatureType === 'digital' && signatureImageUrl"
                  class="relative h-full w-full flex items-center justify-center"
                >
                  <img
                    :src="signatureImageUrl"
                    alt="TTD digital"
                    class="max-w-full max-h-full object-contain"
                  />
                  <!-- Stempel menumpuk di atas TTD, sama seperti hasil PDF -->
                  <img
                    v-if="stampUrl && withStamp"
                    :src="stampUrl"
                    alt="Stempel"
                    class="absolute left-[16%] top-1/2 h-24 -translate-x-1/2 -translate-y-1/2 object-contain opacity-80 pointer-events-none"
                  />
                </div>
                <span v-else-if="missingSignatureImage" class="text-sm text-red-600">
                  Penandatangan ini belum punya gambar TTD digital. Unggah di menu Penandatangan.
                </span>
                <span v-else-if="signatureType === 'manual'" class="text-sm text-slate-400">
                  Area tanda tangan basah. Dikosongkan, ditandatangani setelah dicetak.
                </span>
                <span v-else class="text-sm text-slate-400">Pilih penandatangan untuk melihat TTD.</span>
              </div>

              <label
                v-if="signatureType === 'digital'"
                class="mb-3 flex cursor-pointer items-center gap-2 text-sm text-slate-600"
              >
                <input v-model="withStamp" type="checkbox" class="h-4 w-4" />
                Bubuhkan stempel desa di atas TTD
              </label>

              <p v-if="availableStamp" class="mb-3 text-xs text-amber-600">
                Stempel desa sudah tersedia di Pengaturan Footer dan akan dibubuhkan di atas TTD.
              </p>

              <p v-else-if="missingStamp" class="mb-3 text-xs text-amber-600">
                Stempel desa belum diunggah, jadi TTE akan terbit tanpa stempel.
                <router-link to="/footer" class="underline">Unggah di Pengaturan Footer</router-link>
              </p>

              <p v-else-if="stampCheckFailed" class="mb-3 text-xs text-amber-600">
                Status stempel belum dapat diperiksa. Pastikan koneksi tersedia atau cek Pengaturan Footer.
              </p>

              <AppButton
                label="Otorisasi Surat"
                icon="pi pi-verified"
                variant="dark"
                class="w-full"
                :loading="authorizing"
                @click="authorize"
              />
            </template>

            <template v-else-if="isAuthorized || isRejected">
              <div v-if="isAuthorized" class="bg-slate-700 text-slate-50 rounded-lg p-4 mb-3">
                <div class="mb-3">
                  <p class="text-sm text-slate-300">Otorisator</p>
                  <p class="text-base font-semibold break-words">{{ signerName || '-' }}</p>
                  <p v-if="signerPosition" class="text-sm text-slate-300 break-words">{{ signerPosition }}</p>
                </div>
                <div>
                  <p class="text-sm text-slate-300 mb-1">Tipe Tanda Tangan</p>
                  <p class="text-sm font-medium flex items-center gap-1.5">
                    <i class="pi pi-verified text-slate-200" />
                    {{ signatureLabel }}
                  </p>
                </div>
              </div>
              <AppButton
                :label="isRejected ? 'Siapkan Pesan Penolakan WhatsApp' : 'Siapkan Pesan WhatsApp'"
                icon="pi pi-send"
                variant="outline"
                class="w-full"
                @click="sendNotification"
              />
              <p class="text-sm text-slate-400 mt-2">WhatsApp terbuka dengan pesan status dan tautan akses pengajuan.</p>
            </template>

            <template v-else>
              <p class="text-base text-slate-500 bg-slate-50 rounded-lg p-3">
                Surat ini menunggu otorisasi. Anda tidak memiliki hak akses untuk mengotorisasi.
              </p>
            </template>
          </section>
        </div>

        <!-- ===================== Kolom kanan: preview surat ===================== -->
        <section
          class="bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-5 min-w-0 flex flex-col lg:sticky lg:top-4 lg:h-[calc(100vh-7rem)]"
        >
          <div class="flex flex-wrap items-center justify-between gap-3 mb-4 shrink-0">
            <h2 class="flex items-center gap-2 text-lg font-semibold text-slate-800">
              <i class="pi pi-file text-slate-500" />
              Pratinjau Surat
            </h2>
            <div class="flex flex-wrap items-center gap-2">
              <AppButton
                label="Cetak"
                icon="pi pi-print"
                variant="light"
                :disabled="!previewUrl || printingBundle"
                :loading="printingBundle"
                @click="onClickPrint"
              />
              <AppButton
                :label="isAuthorized ? 'Unduh PDF' : 'Unduh Draft'"
                icon="pi pi-download"
                variant="light"
                :loading="downloading || downloadingBundle"
                @click="onClickDownload"
              />
            </div>
          </div>

          <!-- Dropdown hanya muncul untuk paket (lebih dari satu surat). Pratinjau, cetak, unduh, dan aksi
               verifikasi/otorisasi di halaman ini mengikuti surat yang dipilih. -->
          <div v-if="hasMultipleLetters" class="mb-3 min-w-0">
            <label class="block text-sm font-semibold text-slate-500 mb-1">
              Pilih Surat ({{ letterOptions.length }} surat dalam paket)
            </label>
            <AppSelect
              :model-value="selectedLetterId"
              :options="letterOptions"
              placeholder="Pilih surat untuk dipratinjau"
              class="app-select-responsive w-full min-w-0"
              @update:model-value="onLetterChange"
            />
          </div>

          <div
            class="relative flex-1 rounded-lg border border-slate-200 bg-slate-100 overflow-hidden h-[70vh] min-h-[420px] lg:h-auto"
          >
            <iframe
              v-if="previewUrl"
              ref="previewFrame"
              @load="onPreviewLoad"
              :src="previewUrl + '#view=FitH'"
              title="Pratinjau surat"
              class="absolute inset-0 w-full h-full bg-white"
            />
            <div
              v-else
              class="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center text-base text-slate-500"
            >
              <template v-if="previewLoading">
                <i class="pi pi-spinner pi-spin text-xl" />
                Memuat pratinjau...
              </template>
              <template v-else>
                <p>{{ previewError || 'Pratinjau belum tersedia.' }}</p>
                <AppButton label="Coba lagi" variant="outline" @click="loadPreview" />
              </template>
            </div>
            <div
              v-if="previewUrl && previewLoading"
              class="absolute inset-0 bg-white/60 flex items-center justify-center"
            >
              <i class="pi pi-spinner pi-spin text-xl text-slate-500" />
            </div>
          </div>
          <p class="text-sm text-slate-400 mt-2">
            Pratinjau mengikuti template surat dari backend. Penandatangan yang tampil mengikuti
            pengaturan tipe surat sampai surat diotorisasi.
          </p>
        </section>
      </div>
    </div>

    <!-- Modal Pilihan Cetak / Unduh untuk Paket Bundle -->
    <AppModal
      v-model="actionModalVisible"
      :title="actionModalType === 'print' ? 'Pilih Opsi Cetak' : 'Pilih Opsi Unduh'"
      width="min(28rem, calc(100vw - 2rem))"
      hide-footer
    >
      <p class="text-sm text-slate-500 -mt-2 mb-2">
        Surat ini merupakan bagian dari paket ({{ letterOptions.length }} surat). Silakan pilih dokumen yang ingin {{ actionModalType === 'print' ? 'dicetak' : 'diunduh' }}:
      </p>
      <div class="flex flex-col gap-3">
        <!-- Opsi 1: Surat yang sedang aktif -->
        <button
          type="button"
          class="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 hover:border-slate-800 hover:bg-slate-50 transition-all text-left group cursor-pointer"
          :disabled="downloading || printingBundle"
          @click="actionModalType === 'print' ? printCurrentPreview() : downloadSinglePdf()"
        >
          <div class="w-10 h-10 rounded-lg bg-slate-100 group-hover:bg-slate-200 flex items-center justify-center shrink-0 text-slate-700">
            <i :class="actionModalType === 'print' ? 'pi pi-print' : 'pi pi-file'" class="text-lg" />
          </div>
          <div class="flex-1 min-w-0">
            <p class="font-semibold text-slate-800 text-sm group-hover:text-slate-900 break-words">
              {{ actionModalType === 'print' ? 'Cetak Surat Ini Saja' : 'Unduh Surat Ini Saja' }}
            </p>
            <p class="text-xs text-slate-500 truncate mt-0.5">
              {{ record?.purpose || 'Surat yang sedang aktif' }}
            </p>
          </div>
        </button>

        <!-- Opsi 2: Semua surat dalam paket (Bundle) -->
        <button
          type="button"
          class="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 hover:border-slate-800 hover:bg-slate-50 transition-all text-left group cursor-pointer"
          :disabled="downloadingBundle || printingBundle"
          @click="actionModalType === 'print' ? printBundle() : downloadBundlePdf()"
        >
          <div class="w-10 h-10 rounded-lg bg-slate-100 group-hover:bg-slate-200 flex items-center justify-center shrink-0 text-slate-700">
            <i v-if="downloadingBundle || printingBundle" class="pi pi-spinner pi-spin text-lg" />
            <i v-else class="pi pi-copy text-lg" />
          </div>
          <div class="flex-1 min-w-0">
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p class="font-semibold text-slate-800 text-sm group-hover:text-slate-900 break-words min-w-0">
                {{ actionModalType === 'print' ? `Cetak Semua Surat (${bundleTitle})` : `Unduh ${bundleTitle}` }}
              </p>
              <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 shrink-0">
                {{ letterOptions.length }} Surat
              </span>
            </div>
            <p class="text-xs text-slate-500 mt-0.5">
              Seluruh surat dalam {{ bundleTitle }} digabung menjadi 1 file PDF berurutan
            </p>
          </div>
        </button>
      </div>
    </AppModal>
  </div>
</template>

<!--
  Style GLOBAL (tanpa `scoped`) karena panel dropdown PrimeVue di-append ke <body>,
  di luar komponen ini, sehingga style scoped tidak akan menjangkaunya.
  Berlaku untuk PrimeVue v4 (Select) dan v3 (Dropdown).
-->
<style>
/* Trigger: teks terpilih dipotong dengan ellipsis, tidak melebarkan kolom */
.app-select-responsive,
.app-select-responsive .p-select,
.app-select-responsive .p-dropdown {
  min-width: 0;
  max-width: 100%;
}
.app-select-responsive .p-select-label,
.app-select-responsive .p-dropdown-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Panel overlay: tidak boleh lebih lebar dari layar */
.p-select-overlay,
.p-dropdown-panel {
  max-width: calc(100vw - 1rem) !important;
  box-sizing: border-box;
}

/* Opsi panjang membungkus ke baris berikutnya */
.p-select-overlay .p-select-list .p-select-option,
.p-dropdown-panel .p-dropdown-items .p-dropdown-item {
  white-space: normal !important;
  overflow-wrap: anywhere;
  line-height: 1.35;
}
</style>
