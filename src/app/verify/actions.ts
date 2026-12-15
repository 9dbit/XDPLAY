'use server';

import {lookupRound} from '../../../config/verification.mjs';

export async function checkRound(_previous: string, form: FormData): Promise<string> {
  const raw = form.get('code');
  const code = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  const result = await lookupRound(code, process.env.XDPLAY_VERIFICATION_CORE_ORIGIN ?? '');
  if (result.status === 'verified' && result.settledAt) {
    const date = new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'long', timeStyle: 'medium', timeZone: 'Asia/Jakarta'
    }).format(new Date(result.settledAt));
    return `Ronde ${result.game} tercatat selesai di XDPLAY pada ${date} WIB.`;
  }
  if (result.status === 'unknown') return 'Kode tidak ditemukan atau masa verifikasi 30 harinya sudah berakhir.';
  if (result.status === 'invalid') return 'Masukkan kode XD1- dari riwayat ronde.';
  if (result.status === 'limited') return 'Terlalu banyak pemeriksaan. Coba lagi sebentar.';
  return 'Layanan verifikasi belum tersedia. Coba lagi nanti.';
}
