// ==========================================
// KONFIGURASI ABSENSI ZURA SABLON
// ==========================================
const CONFIG = {
  APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbx6HChrrqBmo_PGIoU0twUFxoF-ZaYnJI6-IInK2YDf_F_uoost5OuTHVRuiiTCm9tT/exec",

  // Koordinat titik pusat Zura Sablon
  KANTOR_LAT: -7.665708,
  KANTOR_LON: 109.714254,
  RADIUS_MAKS_METER: 15.0,

  // Ambang batas kemiripan Face ID (0.0 - 1.0)
  MIN_FACE_SIMILARITY: 0.78,

  // Data akun contoh untuk uji coba lokal sebelum terhubung penuh ke Apps Script
  DEMO_USERS: {
    "KRY-001": { id: "KRY-001", nama: "Budi Santoso", jabatan: "Staff Operasional", pin: "1234", status: "Aktif" },
    "KRY-002": { id: "KRY-002", nama: "Siti Aminah", jabatan: "Admin Keuangan", pin: "1234", status: "Aktif" },
    "KRY-003": { id: "KRY-003", nama: "Andi Wijaya", jabatan: "Teknisi Lapangan", pin: "1234", status: "Aktif" }
  }
};

// ==========================================
// STATE APLIKASI
// ==========================================
const state = {
  user: null,
  gps: { ok: false, jarak: null, lat: null, lon: null, accuracy: null },
  face: { verified: false, score: 0, enrolled: false },
  stream: null,
  prevFrameData: null
};

// ==========================================
// ELEMENT REFERENCES
// ==========================================
const el = {
  viewLogin: document.getElementById("view-login"),
  viewMain: document.getElementById("view-main"),
  loginId: document.getElementById("login-id"),
  loginPin: document.getElementById("login-pin"),
  btnLogin: document.getElementById("btn-login"),
  loginPesan: document.getElementById("login-pesan"),

  liveClock: document.getElementById("live-clock"),
  gpsBadge: document.getElementById("gps-badge"),
  gpsDetail: document.getElementById("gps-detail"),
  btnCekGps: document.getElementById("btn-cek-gps"),

  video: document.getElementById("camera-video"),
  canvas: document.getElementById("camera-canvas"),
  cameraPlaceholder: document.getElementById("camera-placeholder"),
  btnBukaKamera: document.getElementById("btn-buka-kamera"),
  btnDaftarFace: document.getElementById("btn-daftar-face"),
  btnVerifikasiFace: document.getElementById("btn-verifikasi-face"),
  faceBadge: document.getElementById("face-badge"),

  absenKeterangan: document.getElementById("absen-keterangan"),
  absenPesan: document.getElementById("absen-pesan"),
  btnAbsenList: document.querySelectorAll(".btn-absen"),

  navBtns: document.querySelectorAll(".nav-btn"),
  tabPanels: document.querySelectorAll(".tab-panel"),

  rekapanList: document.getElementById("rekapan-list"),
  btnRefreshRekapan: document.getElementById("btn-refresh-rekapan"),

  profilNama: document.getElementById("profil-nama"),
  profilId: document.getElementById("profil-id"),
  profilJabatan: document.getElementById("profil-jabatan"),
  profilStatus: document.getElementById("profil-status"),
  profilFace: document.getElementById("profil-face"),
  btnLogout: document.getElementById("btn-logout")
};

// ==========================================
// JAM REAL-TIME WIB
// ==========================================
function mulaiJam() {
  const render = () => {
    const now = new Date();
    const tgl = now.toLocaleDateString("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Asia/Jakarta"
    });
    const jam = now.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZone: "Asia/Jakarta"
    });
    el.liveClock.textContent = `${tgl} • ${jam} WIB`;
  };
  render();
  setInterval(render, 1000);
}

// ==========================================
// LOGIN & NAVIGASI MENU
// ==========================================
function handleLogin() {
  const idInput = el.loginId.value.trim().toUpperCase();
  const pinInput = el.loginPin.value.trim();

  if (!idInput || !pinInput) {
    el.loginPesan.style.color = "#dc2626";
    el.loginPesan.textContent = "Harap isi ID Karyawan dan PIN.";
    return;
  }

  const demoUser = CONFIG.DEMO_USERS[idInput];
  if (!demoUser || demoUser.pin !== pinInput) {
    el.loginPesan.style.color = "#dc2626";
    el.loginPesan.textContent = "ID Karyawan atau PIN salah. (Contoh uji: KRY-001 / 1234)";
    return;
  }

  if (demoUser.status !== "Aktif") {
    el.loginPesan.style.color = "#dc2626";
    el.loginPesan.textContent = "Akun karyawan tidak aktif.";
    return;
  }

  state.user = demoUser;
  const savedFace = localStorage.getItem(`zura_face_${demoUser.id}`);
  state.face.enrolled = Boolean(savedFace);
  state.face.verified = false;

  el.loginPesan.textContent = "";
  el.loginPin.value = "";
  el.viewLogin.classList.remove("active");
  el.viewMain.classList.add("active");

  renderProfil();
  renderFaceStatus();
  cekLokasiGPS();
  muatRekapan();
}

function handleLogout() {
  tutupKamera();
  state.user = null;
  state.face.verified = false;
  el.viewMain.classList.remove("active");
  el.viewLogin.classList.add("active");
}

function pindahTab(tabId) {
  el.navBtns.forEach(btn => btn.classList.toggle("active", btn.dataset.tab === tabId));
  el.tabPanels.forEach(panel => panel.classList.toggle("active", panel.id === tabId));
  if (tabId === "tab-rekapan") {
    muatRekapan();
  }
}

function renderProfil() {
  if (!state.user) return;
  el.profilNama.textContent = state.user.nama;
  el.profilId.textContent = state.user.id;
  el.profilJabatan.textContent = state.user.jabatan;
  el.profilStatus.textContent = state.user.status;
  el.profilFace.textContent = state.face.enrolled ? "Terdaftar (Akurat)" : "Belum Terdaftar";
}

// ==========================================
// 1. VALIDASI LOKASI GPS (RADIUS <= 15 METER)
// ==========================================
function hitungJarakMeter(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const rad = deg => (deg * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function ambilSatuSampelGPS(timeoutMs = 7000) {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      pos => {
        resolve({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracy: Number(pos.coords.accuracy || 999)
        });
      },
      err => reject(err),
      {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 0
      }
    );
  });
}

async function cekLokasiGPS() {
  el.gpsBadge.className = "badge badge-neutral";
  el.gpsBadge.textContent = "Mengecek...";
  el.gpsDetail.textContent = "Mengambil beberapa sampel GPS untuk mendapatkan akurasi terbaik...";
  el.btnCekGps.disabled = true;

  if (!navigator.geolocation) {
    state.gps = { ok: false, jarak: null, lat: null, lon: null, accuracy: null };
    el.gpsBadge.className = "badge badge-danger";
    el.gpsBadge.textContent = "GPS Tidak Didukung";
    el.gpsDetail.textContent = "Perangkat/browser tidak mendukung layanan lokasi.";
    el.btnCekGps.disabled = false;
    return;
  }

  const JUMLAH_SAMPEL = 3;
  const sampelBerhasil = [];

  for (let i = 0; i < JUMLAH_SAMPEL; i++) {
    try {
      const sample = await ambilSatuSampelGPS(6500);
      sampelBerhasil.push(sample);
      if (sample.accuracy <= 8) break;
    } catch (_) {
      // Lanjut ke percobaan sampel berikutnya bila satu sampel gagal/timeout
    }
  }

  el.btnCekGps.disabled = false;

  if (!sampelBerhasil.length) {
    state.gps = { ok: false, jarak: null, lat: null, lon: null, accuracy: null };
    el.gpsBadge.className = "badge badge-danger";
    el.gpsBadge.textContent = "Lokasi Ditolak/Gagal";
    el.gpsDetail.textContent = "Aktifkan GPS dan izinkan akses lokasi di HP lalu tekan Perbarui Lokasi GPS.";
    return;
  }

  sampelBerhasil.sort((a, b) => a.accuracy - b.accuracy);
  const terbaik = sampelBerhasil[0];

  const jarak = hitungJarakMeter(
    CONFIG.KANTOR_LAT,
    CONFIG.KANTOR_LON,
    terbaik.lat,
    terbaik.lon
  );
  const dalamArea = jarak <= CONFIG.RADIUS_MAKS_METER;

  state.gps = {
    ok: dalamArea,
    jarak,
    lat: terbaik.lat,
    lon: terbaik.lon,
    accuracy: terbaik.accuracy
  };

  const catatanAkurasi =
    terbaik.accuracy > 25
      ? " • Sinyal GPS kurang akurat (>25 m), coba geser ke area lebih terbuka."
      : "";

  if (dalamArea) {
    el.gpsBadge.className = "badge badge-success";
    el.gpsBadge.textContent = `Dalam Area (${jarak.toFixed(1)} m)`;
    el.gpsDetail.textContent = `Jarak ${jarak.toFixed(1)} m dari titik Zura Sablon (maks. ${CONFIG.RADIUS_MAKS_METER} m, akurasi ±${Math.round(terbaik.accuracy)} m dari ${sampelBerhasil.length} sampel)${catatanAkurasi}.`;
  } else {
    el.gpsBadge.className = "badge badge-danger";
    el.gpsBadge.textContent = `Di Luar Area (${jarak.toFixed(1)} m)`;
    el.gpsDetail.textContent = `Jarak Anda ${jarak.toFixed(1)} m (melebihi batas ${CONFIG.RADIUS_MAKS_METER} m, akurasi ±${Math.round(terbaik.accuracy)} m)${catatanAkurasi}.`;
  }
}

// ==========================================
// 2. KAMERA & FACE ID (ANTI-TITIP ABSEN - AKURAT)
// ==========================================
const FACE_RULES = {
  MIN_LUMA: 50,
  MIN_MOTION_DIFF: 1.8,
  MAX_EUCLIDEAN_DIST: 0.42,
  SAMPLES_ENROLL: 3
};

async function bukaKamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setAbsenFeedback("Kamera tidak didukung di browser ini.", true);
    return;
  }

  try {
    tutupKamera();
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "user",
        width: { ideal: 640 },
        height: { ideal: 640 }
      },
      audio: false
    });
    state.stream = stream;
    state.prevFrameData = null;
    el.video.srcObject = stream;
    el.cameraPlaceholder.classList.add("hidden");
    setAbsenFeedback("Kamera aktif. Hadapkan wajah lurus ke kamera dengan cahaya cukup.", false);
  } catch (_) {
    setAbsenFeedback("Gagal mengakses kamera. Pastikan izin kamera diizinkan di browser/HP.", true);
  }
}

function tutupKamera() {
  if (state.stream) {
    state.stream.getTracks().forEach(track => track.stop());
    state.stream = null;
  }
  state.prevFrameData = null;
  el.cameraPlaceholder.classList.remove("hidden");
}

function normalisasiL2(vec) {
  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0));
  if (!norm) return vec.map(() => 0);
  return vec.map(v => v / norm);
}

function jarakEuclidean(a, b) {
  if (!a || !b || a.length !== b.length) return 999;
  let sumSq = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sumSq += diff * diff;
  }
  return Math.sqrt(sumSq);
}

function rataRataVektor(vectors) {
  if (!vectors.length) return [];
  const len = vectors[0].length;
  const avg = new Array(len).fill(0);
  for (const vec of vectors) {
    for (let i = 0; i < len; i++) {
      avg[i] += vec[i];
    }
  }
  return normalisasiL2(avg.map(v => v / vectors.length));
}

function jedaMs(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function ekstrakFiturWajahAkurat() {
  const vw = el.video.videoWidth || 320;
  const vh = el.video.videoHeight || 320;
  if (!vw || !vh) {
    return { ok: false, alasan: "Video belum siap. Tunggu sebentar lalu coba lagi." };
  }

  const cropW = vw * 0.55;
  const cropH = vh * 0.55;
  const cropX = (vw - cropW) / 2;
  const cropY = (vh - cropH) / 2;

  const gridSize = 24;
  el.canvas.width = gridSize;
  el.canvas.height = gridSize;
  const ctx = el.canvas.getContext("2d");
  ctx.drawImage(el.video, cropX, cropY, cropW, cropH,