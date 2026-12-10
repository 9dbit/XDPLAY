import {Worker} from 'node:worker_threads';

const pending = status => ({status, wallet:false, recovery:false, legal:false, complete:false});

// These receipts inform the staff dashboard. Keep verification off the request/ledger event loop.
export function releaseMaterialsReader(core) {
  let running, runningKey, recent, recentKey, readAt = 0;
  return async function read({fresh=false,ownerOriginal,reviewReceipt,providerInboxReceipt,walletReviewReceipt}={}) {
    const {env, deploymentIdentity} = core;
    if (deploymentIdentity.environment !== 'production' || !env.XDPLAY_RELEASE_EVIDENCE_DIR ||
      !env.XDPLAY_REVIEWER_REGISTRY_FILE || !env.XDPLAY_RELEASE_TARGET_FILE) return pending('not_configured');
    const now = Date.now();
    const key=JSON.stringify([env.RAILWAY_GIT_COMMIT_SHA,ownerOriginal?.verification_id || null,ownerOriginal===undefined,reviewReceipt?.review_id || null,providerInboxReceipt || null,walletReviewReceipt?.id || null]);
    if (!providerInboxReceipt && !walletReviewReceipt && !fresh && recent && recentKey===key && now >= readAt && now - readAt < 30000) return recent;
    if (running) {
      if (runningKey===key) return running;
      await running;
      return read({fresh,ownerOriginal,reviewReceipt,providerInboxReceipt,walletReviewReceipt});
    }
    runningKey=key;
    running = new Promise(resolve => {
      const worker = new Worker(new URL('./release-material-worker.mjs', import.meta.url), {env:{}, workerData:{
        reviewReceipt,providerInboxReceipt,walletReviewReceipt,ownerOriginal, root:env.XDPLAY_RELEASE_EVIDENCE_DIR, registryFile:env.XDPLAY_REVIEWER_REGISTRY_FILE,
        targetFile:env.XDPLAY_RELEASE_TARGET_FILE, operatorId:env.XDPLAY_CERTIFICATION_OPERATOR_ID, deployment:deploymentIdentity.deployment_id, commit:env.RAILWAY_GIT_COMMIT_SHA
      }});
      const timer = setTimeout(() => { void worker.terminate(); }, 15000);
      worker.once('message', resolve);
      worker.once('error', () => resolve(pending('unverified')));
      worker.once('exit', () => { clearTimeout(timer); resolve(pending('unverified')); });
    });
    try {
      recent = await running;
      recentKey=key;
      readAt = Date.now();
      return recent;
    } finally { running = null; }
  };
}
