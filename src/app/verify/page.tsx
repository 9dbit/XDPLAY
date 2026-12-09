import type {Metadata} from 'next';
import {gameRuntimes} from '@/lib/game-runtime';
import registry from '../../../config/game-runtimes.json';
import {gamePlayPath, gameLaunchUrl} from '../../../config/runtime-policy.mjs';
import {logo} from '@/data/games';
import Checks from './checks';
import './verify.css';

export const metadata: Metadata = {title: 'Verifikasi game | XDPLAY', alternates: {canonical: '/verify'}};

export default function VerifyPage() {
  const entries = gameRuntimes.filter(game => game.publicLaunch === 'enabled').map(game => {
    const addresses = [registry.portalOrigin + gamePlayPath(game)];
    const launch = gameLaunchUrl(game);
    if (game.domainReady && launch) addresses.push(launch.replace(/\/$/, ''));
    return {name: game.name, addresses};
  });
  return <main className="verify-hub" lang="id">
    <a href="/" aria-label="Beranda XDPLAY"><img src={logo} alt="XDPLAY" width="128" height="43" style={{filter: "none"}} /></a>
    <h1>Verifikasi game</h1><Checks entries={entries}/>
  </main>;
}
