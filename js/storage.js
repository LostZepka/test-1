"use strict";

const SAVE_KEY = "glubina.save.v2";
const LEGACY_KEY = "glubina.save.v1";
const OFFLINE_LIMIT = 28800;
const RESOURCE_LIMIT = 1e100;
const trialGoals = [{depth:120, time:75, type:"depth"}, {depth:24, time:90, type:"samples"}, {depth:10, time:105, type:"rare"}];
const permanent = [
  ["Мантия искателя", "Ручная добыча +20% за ранг", "manual", .20],
  ["Автономный реактор", "Автодобыча +25% за ранг", "auto", .25],
  ["Атлас глубин", "Проходка дронами +12% за ранг", "travel", .12],
  ["Коллектор спектров", "Шанс редких проб +15% за ранг", "luck", .15]
];

function newGame(now) {
  return {
    version:2, balance:0, mined:0, total:0, hits:0, stars:0, resets:0, owned:{}, earned:[], lastTick:now,
    coins:0, alloy:0, insight:2, cores:0, active:0, unlocked:0, focus:"miner",
    regions:mines.map(() => ({depth:0,best:0,samples:0,rare:0,refined:0,sold:0,bossHp:null,wins:0})),
    bag:{}, collection:{}, gear:{}, equipped:{}, skills:{}, relics:{}, quests:{}, records:{},
    history:[], nextEvent:now+60000, event:null, trial:null, factory:false, carry:0, factoryCarry:0
  };
}

function number(value, max=RESOURCE_LIMIT) {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(0,value)) : 0;
}
function whole(value,max) { return Math.floor(number(value,max)); }

function decodeSave(value, now=Date.now()) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Файл не содержит сохранения.");
  if (value.version !== undefined && value.version !== 2 && value.version !== 1) throw Error("Эта версия сохранения не поддерживается.");
  if (typeof value.balance !== "number" || !Number.isFinite(value.balance) ||
      typeof value.mined !== "number" || !Number.isFinite(value.mined) ||
      typeof value.total !== "number" || !Number.isFinite(value.total) ||
      !value.owned || typeof value.owned !== "object" || !Array.isArray(value.earned))
    throw Error("В сохранении отсутствуют обязательные поля.");
  if (value.version===2 && (!Array.isArray(value.regions) || value.regions.length!==mines.length)) throw Error("В сохранении нет карты мира.");
  const clean = newGame(now);
  for (const key of ["balance","mined","total","hits","stars","resets"]) clean[key] = number(value[key]);
  for (const item of upgrades) clean.owned[item.id] = whole(value.owned[item.id],500);
  clean.earned = badges.filter(b => value.earned.includes(b.id)).map(b => b.id);
  clean.lastTick = number(value.lastTick,now) || now;
  if (value.version !== 2) {
    clean.records.machines = Object.values(clean.owned).reduce((a,b)=>a+b,0);
    return clean;
  }
  for (const key of ["coins","alloy","insight","cores"]) clean[key] = number(value[key]);
  clean.unlocked=whole(value.unlocked,mines.length-1);
  clean.active=whole(value.active,clean.unlocked);
  clean.focus=trees.some(t=>t.id===value.focus) ? value.focus : clean.focus;
  clean.regions.forEach((region,i)=>{
    const source=value.regions[i] || {};
    for (const key of ["depth","best"]) region[key]=number(source[key],mines[i].depth);
    region.best=Math.max(region.depth,region.best);
    for(const key of ["samples","rare","refined","sold","wins"]) region[key]=whole(source[key]);
    if (source.bossHp !== null && typeof source.bossHp === "number" && mines[i].boss)
      region.bossHp=number(source.bossHp,mines[i].boss.hp);
  });
  for (const ore of ores) {
    if (value.bag?.[ore.id]) clean.bag[ore.id]=whole(value.bag[ore.id]);
    if (value.collection?.[ore.id]) clean.collection[ore.id]=whole(value.collection[ore.id]);
  }
  for (const item of gear) {
    if (value.gear?.[item.id]) clean.gear[item.id]=whole(value.gear[item.id],10);
    if (clean.gear[item.id] && value.equipped?.[item.slot]===item.id) clean.equipped[item.slot]=item.id;
  }
  for (const tree of trees) tree.nodes.forEach((_,i)=>{if(value.skills?.[tree.id+i]===true) clean.skills[tree.id+i]=true;});
  permanent.forEach((_,i)=>{if(value.relics?.[i]) clean.relics[i]=whole(value.relics[i],20);});
  for (const quest of quests) if(value.quests?.[quest.id]===true) clean.quests[quest.id]=true;
  for (const type of ["day","week"]) {
    const cycle = value.quests?.[type];
    if(cycle && typeof cycle.period==="string")
      clean.quests[type]={period:cycle.period.slice(0,20), start:number(cycle.start), claimed:cycle.claimed===true};
  }
  for (const key of ["machines","rare","refined","sold","crafted","contracts","autoCycles","depthTotal","trials","crit","events"])
    clean.records[key]=number(value.records?.[key]);
  clean.history=Array.isArray(value.history) ? value.history.slice(-48).map(p=>number(p)) : [];
  clean.nextEvent=number(value.nextEvent,now+300000) || now+60000;
  if(value.event && ["vein","surge","market","forge"].includes(value.event.type) && number(value.event.end)>now)
    clean.event={type:value.event.type,end:number(value.event.end,now+300000),mine:whole(value.event.mine,mines.length-1)};
  if(value.trial && number(value.trial.end)>now)
    clean.trial={index:whole(value.trial.index,trialGoals.length-1), end:number(value.trial.end,now+180000),
      progress:number(value.trial.progress,1e6)};
  clean.factory=value.factory===true;
  clean.carry=number(value.carry,10);
  clean.factoryCarry=number(value.factoryCarry,60);
  return clean;
}

function readGame(now) {
  for (const key of [SAVE_KEY,LEGACY_KEY]) {
    try {
      const raw=localStorage.getItem(key);
      if(raw) return {state:decodeSave(JSON.parse(raw),now),migrated:key===LEGACY_KEY};
    } catch { /* Try the earlier save before creating a new expedition. */ }
  }
  return {state:newGame(now),migrated:false};
}
