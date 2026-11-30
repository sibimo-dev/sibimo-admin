<script setup>
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useConfirm } from "primevue/useconfirm";
import { useToast } from "primevue/usetoast";
import Card from "primevue/card";
import Tag from "primevue/tag";
import InputText from "primevue/inputtext";
import IconField from "primevue/iconfield";
import InputIcon from "primevue/inputicon";
import Select from "primevue/select";
import AppDataTable from "@/components/common/AppDataTable.vue";
import AppButton from "@/components/common/AppButton.vue";
import { deleteComplaint, getComplaints, getComplaintFilterOptions } from "@/services/complaint.service";
import { setListCache } from "@/services/list-cache";
const router = useRouter();
const confirm = useConfirm();
const toast = useToast();
const rows = ref([]);
const loading = ref(true);
const loadError = ref("");
let latestLoadRequest = 0;
const searchQuery = ref("");
const currentYear = new Date().getFullYear();
const selectedYear = ref(currentYear);
const selectedMonth = ref(null);
const availableYears = ref([currentYear]);
const yearOptions = computed(() => [
  { label: "Semua Tahun", value: null },
  ...[...new Set([currentYear, ...availableYears.value])]
    .sort((a, b) => b - a)
    .map((year) => ({ label: String(year), value: year })),
]);
const monthOptions = [
  { label: "Januari", value: 1 }, { label: "Februari", value: 2 },
  { label: "Maret", value: 3 }, { label: "April", value: 4 },
  { label: "Mei", value: 5 }, { label: "Juni", value: 6 },
  { label: "Juli", value: 7 }, { label: "Agustus", value: 8 },
  { label: "September", value: 9 }, { label: "Oktober", value: 10 },
  { label: "November", value: 11 }, { label: "Desember", value: 12 },
];
const statusFilters = [
  { label: "Semua Status", value: "" },
  { label: "Menunggu", value: "Submitted" },
  { label: "Diproses", value: "In Progress" },
  { label: "Selesai", value: "Resolved" },
  { label: "Ditolak", value: "Rejected" },
];
const activeFilter = ref("");
const columns = [
  { field: "complaint_code", header: "ID / Tanggal", sortable: true },
  { field: "reporter_name", header: "Pelapor & Topik", sortable: true },
  { field: "category", header: "Kategori", sortable: true },
  { field: "status", header: "Status" },
];
const statusMeta = {
  Submitted: { label: "Menunggu Verifikasi", severity: "warn" },
  "In Progress": { label: "Sedang Diproses", severity: "info" },
  Resolved: { label: "Selesai", severity: "success" },
  Rejected: { label: "Ditolak", severity: "danger" },
};
const categoryMeta = {
  Infrastructure: "Infrastruktur",
  "Public Service": "Pelayanan Publik",
  Environment: "Lingkungan",
  Security: "Keamanan",
  Other: "Lainnya",
};
const filteredRows = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return rows.value.filter((r) => {
    if (activeFilter.value && r.status !== activeFilter.value) return false;
    if (!q) return true;
    return `${r.complaint_id} ${r.reporter_name} ${r.title}`
      .toLowerCase()
      .includes(q);
  });
});
const stats = computed(() => ({
  total: rows.value.length,
  published: rows.value.filter((r) => r.is_published).length,
  unpublished: rows.value.filter((r) => !r.is_published).length,
  submitted: rows.value.filter((r) => r.status === "Submitted").length,
  progress: rows.value.filter((r) => r.status === "In Progress").length,
  resolved: rows.value.filter((r) => r.status === "Resolved").length,
}));
function mapComplaint(item) {
  const hasReporterData = Boolean(
    item.reporter_name?.trim() || item.reporter_phone?.trim()
  );

  return {
    ...item,
    complaint_code: `#AD-${String(item.submitted_at ?? "").slice(0, 10)}-${
      item.complaint_id
    }`,
    reporter_name: hasReporterData ? item.reporter_name : "Anonim",
    phone: hasReporterData ? item.reporter_phone : "Anonim",
    submitted_at: item.submitted_at
      ? new Date(item.submitted_at).toLocaleString("id-ID")
      : "-",
  };
}
async function loadComplaints({ background = false } = {}) {
  const requestId = ++latestLoadRequest;
  if (!background) loading.value = true;
  try {
    const params = {
      ...(selectedYear.value ? { year: selectedYear.value } : {}),
      ...(selectedMonth.value ? { month: selectedMonth.value } : {}),
    };
    const data = (await getComplaints(params)).map(mapComplaint);
    if (requestId !== latestLoadRequest) return;
    setListCache("complaints", data);
    rows.value = data;
    loadError.value = "";
  } catch (error) {
    if (requestId !== latestLoadRequest) return;
    loadError.value =
      error.response?.data?.message ?? "Gagal memuat pengaduan.";
    if (!background) rows.value = [];
  } finally {
    if (requestId === latestLoadRequest && !background) loading.value = false;
  }
}
async function loadFilterOptions() {
  try {
    const years = await getComplaintFilterOptions();
    availableYears.value = Array.isArray(years) ? years : [];
  } catch {
    // Filter tetap bisa digunakan untuk tahun berjalan jika opsi gagal dimuat.
  }
}
function onPeriodFilterChange() {
  loadComplaints();
}
function openDetail(complaint) {
  router.push({
    name: "complaint-response",
    params: { id: complaint.complaint_id },
  });
}
function confirmDelete(complaint) {
  confirm.require({
    message: `Hapus aduan "${complaint.title}"? Aduan, lampiran, dan riwayatnya akan dihapus permanen.`,
    header: "Konfirmasi Hapus Aduan",
    icon: "pi pi-exclamation-triangle",
    acceptLabel: "Hapus Permanen",
    rejectLabel: "Batal",
    acceptClass: "p-button-danger",
    accept: async () => {
      try {
        await deleteComplaint(complaint.complaint_id);
        rows.value = rows.value.filter((item) => item.complaint_id !== complaint.complaint_id);
        setListCache("complaints", rows.value);
        toast.add({ severity: "success", summary: "Aduan berhasil dihapus", life: 2500 });
        loadFilterOptions();
      } catch (error) {
        toast.add({
          severity: "error",
          summary: "Aduan gagal dihapus",
          detail: error.response?.data?.message ?? "Periksa koneksi lalu coba lagi.",
          life: 3500,
        });
      }
    },
  });
}
onMounted(() => {
  loadFilterOptions();
  loadComplaints();
});
</script>
<template>
  <div>
    <h1 class="text-2xl font-bold text-gray-800 m-0">Kelola Pengaduan</h1>
    <p class="text-sm text-gray-500 mb-6">
      Kelola laporan pengaduan masyarakat. Angka mengikuti filter periode dan mencakup aduan yang belum dipublikasikan; public menampilkan aduan yang sudah dipublikasikan.
    </p>
    <p v-if="loadError" class="text-sm text-red-600">{{ loadError }}</p>

    <div class="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
      <Card>
        <template #content>
          <div class="text-xs text-gray-500">TOTAL ADUAN</div>
          <div class="text-3xl font-bold mt-2">{{ stats.total }}</div>
          <div class="mt-1 text-xs text-gray-500">{{ stats.published }} tayang · {{ stats.unpublished }} belum dipublikasikan</div>
        </template>
      </Card>
      <Card>
        <template #content>
          <div class="text-xs text-gray-500">MENUNGGU VERIFIKASI</div>
          <div class="text-3xl font-bold mt-2">{{ stats.submitted }}</div>
        </template>
      </Card>
      <Card>
        <template #content>
          <div class="text-xs text-gray-500">SEDANG DIPROSES</div>
          <div class="text-3xl font-bold mt-2">{{ stats.progress }}</div>
        </template>
      </Card>
      <Card>
        <template #content>
          <div class="text-xs text-gray-500">SELESAI</div>
          <div class="text-3xl font-bold mt-2">{{ stats.resolved }}</div>
        </template>
      </Card>
    </div>

    <Card>
      <template #content>
        <div class="mb-4 flex flex-col gap-3">
          <div class="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div class="flex flex-wrap items-center gap-2">
              <Select
                v-model="selectedYear"
                :options="yearOptions"
                option-label="label"
                option-value="value"
                aria-label="Filter tahun aduan"
                class="w-full md:w-36"
                @change="onPeriodFilterChange"
              />
              <Select
                v-model="selectedMonth"
                :options="monthOptions"
                option-label="label"
                option-value="value"
                placeholder="Semua Bulan"
                show-clear
                aria-label="Filter bulan aduan"
                class="w-full md:w-40"
                @change="onPeriodFilterChange"
              />
            </div>
            <IconField class="w-full md:w-auto">
              <InputIcon class="pi pi-search" />
              <InputText
                v-model="searchQuery"
                placeholder="Cari ID, pelapor, atau topik..."
                class="w-full md:w-72"
              />
            </IconField>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <AppButton
              v-for="filter in statusFilters"
              :key="filter.value"
              :label="filter.label"
              size="small"
              :variant="activeFilter === filter.value ? 'primary' : 'outline'"
              @click="activeFilter = filter.value"
            />
          </div>
        </div>

        <div class="complaint-table">
          <AppDataTable
            :columns="columns"
            :rows="filteredRows"
            :loading="loading"
            data-key="complaint_id"
          >
            <template #complaint_code="{ data }">
              <strong>{{ data.complaint_code }}</strong>
              <div class="text-xs text-gray-400">{{ data.submitted_at }}</div>
            </template>
            <template #reporter_name="{ data }">
              <div class="font-medium">{{ data.reporter_name }}</div>
              <div class="text-sm font-semibold">{{ data.title }}</div>
              <div class="text-xs text-gray-500 line-clamp-2">
                {{ data.description }}
              </div>
            </template>
            <template #category="{ data }">
              <Tag
                :value="categoryMeta[data.category] ?? data.category"
                severity="secondary"
              />
            </template>
            <template #status="{ data }">
              <Tag
                :value="statusMeta[data.status]?.label ?? data.status"
                :severity="statusMeta[data.status]?.severity"
              />
            </template>
            <template #actions="{ data }">
              <AppButton
                label="Detail"
                variant="secondary"
                outlined
                size="small"
                @click="openDetail(data)"
              />
              <AppButton
                icon="pi pi-trash"
                variant="danger-ghost"
                rounded-icon
                aria-label="Hapus aduan"
                @click="confirmDelete(data)"
              />
            </template>
          </AppDataTable>
        </div>
      </template>
    </Card>
  </div>
</template>

<style scoped>
/* Mobile: tabel dibiarkan selebar isinya dan bisa digeser ke samping */
.complaint-table :deep(.p-datatable-table-container) { overflow-x: auto; }
.complaint-table :deep(.p-datatable-table) { min-width: 44rem; }

/* Tablet/desktop: lebar kolom tetap berbasis persentase */
@media (min-width: 768px) {
  .complaint-table :deep(.p-datatable-table) { table-layout: fixed; width: 100%; min-width: 0; }
  .complaint-table :deep(th:nth-child(1)), .complaint-table :deep(td:nth-child(1)) { width: 18%; }
  .complaint-table :deep(th:nth-child(2)), .complaint-table :deep(td:nth-child(2)) { width: 40%; }
  .complaint-table :deep(th:nth-child(3)), .complaint-table :deep(td:nth-child(3)) { width: 16%; }
  .complaint-table :deep(th:nth-child(4)), .complaint-table :deep(td:nth-child(4)) { width: 16%; }
  .complaint-table :deep(th:nth-child(5)), .complaint-table :deep(td:nth-child(5)) { width: 10%; }
}
</style>
