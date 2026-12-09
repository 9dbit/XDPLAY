'use client';

import {useActionState, useState, type FormEvent} from 'react';
import {matchGameAddress} from '../../../config/verification.mjs';
import {checkRound} from './actions';

type Entry = {name: string; addresses: string[]};

export default function Checks({entries}: {entries: Entry[]}) {
  const [addressResult, setAddressResult] = useState('');
  const [roundResult, action, pending] = useActionState(checkRound, '');
  function checkAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem('game-address') as HTMLInputElement;
    const game = matchGameAddress(input.value, entries);
    setAddressResult(game ? `Alamat terdaftar untuk ${game}.` : 'Alamat ini tidak cocok dengan alamat peluncuran di katalog publik XDPLAY.');
    input.value = '';
  }
  return <>
    <section><h2>Alamat game</h2>
      <form onSubmit={checkAddress}>
        <label htmlFor="game-address">Alamat peluncuran game</label>
        <input id="game-address" type="url" required autoComplete="off" maxLength={4096}
          placeholder="https://xd-play.com/games/uno-luck/play" />
        <small>Alamat diperiksa di perangkat ini. Bagian setelah ? atau # tidak diperlukan.</small>
        <button>Cek alamat</button>
      </form><p role="status">{addressResult}</p>
    </section>
    <section><h2>Bukti ronde</h2>
      <form action={action}>
        <label htmlFor="round-code">Kode verifikasi ronde</label>
        <input id="round-code" name="code" required autoComplete="off" spellCheck={false}
          placeholder="XD1-…" maxLength={36} pattern="[Xx][Dd]1-[0-9A-Fa-f]{32}" />
        <small>Kode berlaku 30 hari sejak ronde selesai. Anda hanya memerlukan kode verifikasi.</small>
        <button disabled={pending}>{pending ? 'Memeriksa…' : 'Cek ronde'}</button>
      </form><p role="status">{roundResult}</p>
    </section>
  </>;
}
