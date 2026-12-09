import {createHash, timingSafeEqual} from 'node:crypto';
import {createOperatorClient} from '../provider-dashboard/sdk/operator-client.mjs';
import {WalletFault} from './wallet.mjs';

const hash = value => createHash('sha256').update(value).digest();
const reject = (status,code) => { throw new WalletFault(status,code); };

// Server-to-server only. The caller must authenticate the viewer before forwarding its opaque player reference.
export function createSandboxAdapter(env, client, credentials, zone) {
  if (!env.WETUBE_ADAPTER_TOKEN) return null;
  if (env.WALLET_ENVIRONMENT !== 'sandbox' || env.WALLET_TEST_CONTROL_ENABLED === 'true' || env.WETUBE_ADAPTER_TOKEN.length < 40 ||
      !env.XDPLAY_OPERATOR_ID || env.XDPLAY_OPERATOR_ID !== env.WALLET_PILOT_OPERATOR_ID || !env.WALLET_PILOT_PLAYER_REF) throw Error('Invalid operator sandbox configuration');
  const returnUrl = new URL(env.WETUBE_GAME_ZONE_URL);
  if (returnUrl.protocol !== 'https:' || returnUrl.username || returnUrl.password || returnUrl.hash || returnUrl.search) throw Error('Invalid operator return URL');
  const api = () => client ?? credentials?.current() ?? createOperatorClient({origin:env.XDPLAY_CORE_ORIGIN,keyId:env.XDPLAY_KEY_ID,secret:env.XDPLAY_CLIENT_SECRET,environment:'sandbox',audience:env.XDPLAY_AUDIENCE});
  async function availableGames(sessionClient) {
    const {games} = await sessionClient.games();
    return games.filter(game => game.enabled && !game.maintenance && game.operator_mode === 'sandbox' &&
      (!zone || (zone.visible(game.id) && game.adapter_verified === true && game.health === 'ok')));
  }
  const expected = hash('Bearer '+env.WETUBE_ADAPTER_TOKEN);
  return {
    authorize(header) { if (typeof header !== 'string' || !timingSafeEqual(hash(header),expected)) reject(401,'OPERATOR_BACKEND_AUTH_REQUIRED'); },
    games() { return availableGames(api()); },
    async launch(input, actionId) {
      if ((input.player_ref !== env.WALLET_PILOT_PLAYER_REF && !zone?.knownViewer(input.player_ref,input.login_id)) || Object.keys(input).some(k=>!['game_id','player_ref','login_id'].includes(k))) reject(403,'PILOT_PLAYER_REQUIRED');
      if (typeof actionId !== 'string' || !/^[\x21-\x7e]{8,100}$/.test(actionId)) reject(422,'IDEMPOTENCY_KEY_REQUIRED');
      const sessionClient = api();
      const available = await availableGames(sessionClient); const game = available.find(g=>g.id === input.game_id);
      if (!game) reject(403,'GAME_UNAVAILABLE');
      if(zone) await zone.beginLaunch(input.player_ref,game.id,actionId,returnUrl.href,input.login_id);
      const result = await sessionClient.launch({game_id:game.id,player_ref:input.player_ref,return_url:returnUrl.href},{idempotencyKey:actionId});
      const launch = new URL(result.launch_url);
      if (result.operator_id !== env.XDPLAY_OPERATOR_ID || result.game_id !== game.id || launch.protocol !== 'https:' || launch.origin !== game.origin ||
          launch.pathname !== game.play_path || launch.username || launch.password || launch.search || !/^#softtech_launch=[A-Za-z0-9_-]+$/.test(launch.hash)) reject(502,'UNEXPECTED_PROVIDER_LAUNCH');
      if(zone && !await zone.track(input.player_ref,result.session_id,actionId)) reject(409,'SESSION_REVOKED');
      return result;
    },
    async roundHistory(input) {
      const {player_ref,login_id} = input ?? {};
      if (!zone?.knownViewer(player_ref,login_id)) reject(403,'PILOT_LOGIN_REQUIRED');
      const result = await api().recentVerifications(player_ref);
      if (result.operator_id !== env.XDPLAY_OPERATOR_ID || result.environment !== 'sandbox' ||
          result.core_deployment_id !== env.XDPLAY_AUDIENCE || !Array.isArray(result.receipts) ||
          result.receipts.length > 20) reject(502,'INVALID_PROVIDER_RECEIPTS');
      if (!zone.knownViewer(player_ref,login_id)) reject(403,'PILOT_LOGIN_REQUIRED');
      return result;
    },
    async continuation(input, resume = false) {
      const {player_ref,login_id,session_id} = input;
      const latest = () => zone?.latestTicket(player_ref,login_id);
      const row = latest();
      if (!row || (resume && session_id !== row.session_id)) {
        if (resume) reject(410,'SESSION_ENDED');
        return {ticket:null};
      }
      const client = api();
      const session = await client.session(row.session_id);
      const valid = session.id === row.session_id && session.operator_id === env.XDPLAY_OPERATOR_ID &&
        session.game_id === row.game_id && session.status === 'active' && Number.isSafeInteger(session.expires_at) && session.expires_at > Date.now();
      if (!valid || latest()?.session_id !== row.session_id) {
        if (resume) reject(410,'SESSION_ENDED');
        return {ticket:null};
      }
      if (!resume) return {ticket:{id:session.id,game_id:row.game_id,expires_at:session.expires_at}};
      let result;
      try { result = await client.resumeSession(row.session_id,row.game_id,player_ref); }
      catch (error) {
        if ([403,404,409,410].includes(error.status)) reject(410,'SESSION_ENDED');
        throw error;
      }
      if (latest()?.session_id !== row.session_id || result.session_id !== row.session_id || result.game_id !== row.game_id ||
          result.operator_id !== env.XDPLAY_OPERATOR_ID) reject(410,'SESSION_ENDED');
      return result;
    },
    invoiceBasis(input) { return api().invoiceBasis(input); },
    schema() { return api().schema(); }
  };
}
