import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lookupRound, matchGameAddress} from '../config/verification.mjs';

const entries = [{name:'UNO LUCK',addresses:['https://xd-play.com/games/uno-luck/play','https://uno.xd-play.com/play']}];
test('match only registered HTTPS launch locations without sending the address', () => {
  for (const url of ['https://xd-play.com/games/uno-luck/play','https://uno.xd-play.com/play/?lang=id#test']) {
    assert.equal(matchGameAddress(url,entries),'UNO LUCK');
  }
  for (const url of ['https://uno.xd-play.com.example/play','https://example.test','https://xd-play.com/verify',
    'http://uno.xd-play.com/play','https://user@uno.xd-play.com/play','https://uno.xd-play.com:444/play']) {
    assert.equal(matchGameAddress(url,entries),null);
  }
});

test('public verifier releases production receipt fields and handles outages separately', async () => {
  const code = 'XD1-' + 'AB'.repeat(16), origin = 'https://core.example';
  const row = {game_id:'uno-luck',game_name:'UNO LUCK',settled_at:'2026-12-09T03:00:00.000Z',
    environment:'production',player_ref:'private'};
  const upstream = (status, data) => async (url, request) => {
    assert.equal(url,origin + '/public/v1/verify-round');
    assert.equal(request.body,JSON.stringify({code}));
    assert.equal(request.redirect,'error');
    return Response.json(data,{status});
  };
  assert.deepEqual(await lookupRound(code,origin,upstream(200,row)),{status:'verified',game:'UNO LUCK',settledAt:row.settled_at});
  assert.deepEqual(await lookupRound(code,origin,upstream(200,{...row,environment:'sandbox'})),{status:'unavailable'});
  assert.deepEqual(await lookupRound(code,origin,upstream(404,{error:'RECEIPT_NOT_FOUND'})),{status:'unknown'});
  assert.deepEqual(await lookupRound(code,origin,upstream(404,{error:'NOT_FOUND'})),{status:'unavailable'});
  assert.deepEqual(await lookupRound(code,origin,upstream(429,{})),{status:'limited'});
  let called = false;
  const never = async () => { called = true; };
  assert.deepEqual(await lookupRound('unknown',origin,never),{status:'invalid'});
  assert.deepEqual(await lookupRound(code,'http://example.test',never),{status:'unavailable'});
  assert.equal(called,false);
});
