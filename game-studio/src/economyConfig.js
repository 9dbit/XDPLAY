export const ECONOMY_DEFAULTS=Object.freeze({currencyMode:"demo-credit",currencyCode:"DCR",denomination:1,minBet:1,maxBet:100,defaultBet:5,reels:5,rows:3,paylines:20,targetRtp:96,volatility:"medium",maxWinMultiplier:5000,jackpotMode:"disabled",jackpotContributionBps:0,bonusMode:"free-spins",bonusSpins:10});
export function validateEconomy(e){
 const errors=[];if(!e||typeof e!=="object")return ["Economy configuration is missing."];
 const enums={currencyMode:["demo-credit","operator-mapped"],volatility:["low","medium","high"],jackpotMode:["disabled","fixed","local-progressive"],bonusMode:["disabled","free-spins"]};
 for(const [k,v] of Object.entries(enums))if(!v.includes(e[k]))errors.push("Invalid "+k+".");
 if(typeof e.currencyCode!=="string"||!/^[A-Z0-9]{2,8}$/.test(e.currencyCode))errors.push("Currency code must be 2-8 uppercase letters or digits.");
 for(const [k,min,max] of [["denomination",.000001,1000000],["minBet",.000001,1000000],["maxBet",.000001,100000000],["defaultBet",.000001,100000000],["reels",3,8],["rows",1,8],["paylines",1,1000],["targetRtp",0,100],["maxWinMultiplier",1,1000000],["jackpotContributionBps",0,10000],["bonusSpins",0,1000]])if(typeof e[k]!=="number"||!Number.isFinite(e[k])||e[k]<min||e[k]>max)errors.push("Invalid "+k+".");
 if(Number.isFinite(e.minBet)&&Number.isFinite(e.maxBet)&&e.minBet>e.maxBet)errors.push("Minimum bet cannot exceed maximum bet.");
 if(Number.isFinite(e.defaultBet)&&Number.isFinite(e.minBet)&&Number.isFinite(e.maxBet)&&(e.defaultBet<e.minBet||e.defaultBet>e.maxBet))errors.push("Default bet must be inside the bet range.");
 if(e.currencyMode==="operator-mapped"&&e.currencyCode==="DCR")errors.push("Operator mapping needs an explicit currency code.");
 if(e.jackpotMode==="disabled"&&e.jackpotContributionBps!==0)errors.push("Disabled jackpot must have zero contribution.");
 if(e.bonusMode==="disabled"&&e.bonusSpins!==0)errors.push("Disabled bonus must have zero spins.");
 return errors;
}
export const normalizeEconomy=e=>{const v={...ECONOMY_DEFAULTS,...(e||{})};if(Number.isFinite(v.minBet)&&Number.isFinite(v.maxBet)&&v.minBet<=v.maxBet){const requested=Number.isFinite(v.defaultBet)?v.defaultBet:ECONOMY_DEFAULTS.defaultBet;v.defaultBet=Math.min(v.maxBet,Math.max(v.minBet,requested));}if(v.bonusMode==="disabled")v.bonusSpins=0;if(v.jackpotMode==="disabled")v.jackpotContributionBps=0;return validateEconomy(v).length?{...ECONOMY_DEFAULTS}:v;};
export const createEconomyDraft=e=>normalizeEconomy(e);
export const economyExport=p=>({schema:"xdplay/slot-economy-draft-v1",gameId:p.gameId||null,gameName:p.name,mode:"design-only",status:"unverified",configuration:p.economy,validation:{valid:validateEconomy(p.economy).length===0,errors:validateEconomy(p.economy)},runtimeConnected:false,measuredRtp:null,rngAudit:null,payoutSimulation:null,operatorSettlement:null});
