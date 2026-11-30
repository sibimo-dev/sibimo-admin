import api from './api'

// Backend utama membungkus payload di `data`, tetapi fallback ke body mentah
// menjaga kompatibilitas dengan versi API lama yang mengembalikan objek langsung.
const unwrap = (request) => request.then((response) => response.data?.data ?? response.data ?? null)

export const getLetterRequests = () => unwrap(api.get('/letter-requests'))
export const getLetterRequest = (id) => unwrap(api.get('/letter-requests/' + id))
export const createLetterRequest = (payload, config) =>
  unwrap(api.post('/letter-requests', payload, config))
export const updateLetterRequest = (id, payload) =>
  unwrap(api.put('/letter-requests/' + id, payload))
export const deleteLetterRequest = (id) =>
  unwrap(api.delete('/letter-requests/' + id))

export const verifyLetterRequest = (id, payload) =>
  unwrap(api.post('/letter-requests/' + id + '/verify', payload))
export const authorizeLetterRequest = (id, payload) =>
  unwrap(api.post('/letter-requests/' + id + '/authorize', payload))

export const getLetterRequestShareLink = (id) =>
  unwrap(api.get('/letter-requests/' + id + '/share-link'))

// PDF dirender backend dari template blade (resources/views/letters) sesuai tipe surat.
// Mendukung pemanggilan lama dengan boolean dan pemanggilan baru dengan object options.
export const getLetterPdf = async (id, options = {}) => {
  const download = typeof options === 'boolean' ? options : Boolean(options?.download)
  const signerId = typeof options === 'object' && options?.signer_id ? options.signer_id : undefined
  const response = await api.get('/letter-requests/' + id + '/pdf', {
    params: {
      download: download ? 1 : 0,
      ...(signerId ? { signer_id: signerId } : {}),
    },
    responseType: 'blob',
  })

  return response.data
}

export const downloadLetterPdf = (id) => getLetterPdf(id, { download: true })

// Unduh/preview GABUNGAN beberapa surat dalam 1 PDF.
// Backend merender tiap surat (DomPDF) lalu menggabungkan halaman-halamannya berurutan
// sesuai urutan `ids` via FPDI (setasign/fpdi).
// Dipakai halaman Verifikasi + Otorisasi (views/letter/review/LetterBundleAuthorization.vue).
export const getLetterBundlePdf = async (ids, options = {}) => {
  const params = { ids: ids.join(','), download: options?.download ? 1 : 0 }
  if (options?.filename) params.filename = options.filename
  const response = await api.get('/letter-requests/bundle/pdf', {
    params,
    responseType: 'blob',
  })
  return response.data
}

export function openPdfBlob(blob) {
  const url = URL.createObjectURL(blob)
  window.open(url, '_blank', 'noopener,noreferrer')
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export function downloadPdfBlob(blob, filename = 'surat.pdf') {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename || 'surat.pdf'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export const getStatusHistories = (id) =>
  unwrap(api.get('/letter-requests/' + id + '/status-histories'))
export const getAttachments = (id) =>
  unwrap(api.get('/letter-requests/' + id + '/attachments'))
export const uploadAttachment = (id, payload) =>
  unwrap(api.post('/letter-requests/' + id + '/attachments', payload))
