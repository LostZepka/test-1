"use strict";

const COST_GROWTH=1.22;
const UPGRADE_LIMIT=500;
const eventLabels={vein:"Редкое месторождение",surge:"Резонанс жилы",market:"Высокий спрос",forge:"Горячая печь"};
const effectLabels={manual:"сила удара",crit:"шанс критического удара",critPower:"критический урон",depth:"ручная проходка",boss:"урон по стражам",auto:"автодобыча",refine:"выход плавки",travel:"проходка дронами",factory:"ускорение автопечи",offline:"офлайн-эффективность",luck:"шанс редкой пробы",sale:"цена продажи",duration:"время события",myth:"шанс мифической пробы"};

function threshold(level) {return 30*(level-1)**2;}
function levelOf(s) {return Math.floor(Math.sqrt(s.mined/30))+1;}
function mineNow() {return mines[state.active];}
function regionNow() {return state.regions[state.active];}
function increment(map,key,amount) {map[key]=Math.min(RESOURCE_LIMIT,(map[key]||0)+amount);}
function record(key,amount=1) {increment(state.records,key,amount);}
function activeEvent(type) {return state.event?.type===type && state.event.mine===state.active;}
function credit(amount) {
  for(const key of ["balance","mined","total"]) state[key]=Math.min(RESOURCE_LIMIT,state[key]+amount);
}

function bonuses(s=state) {
  const result={};
  const sets={};
  const add=(key,amount)=>increment(result,key,amount);
  for(const id of Object.values(s.equipped)) {
    const item=gearById[id];
    if(!item) continue;
    add(item.effect[0], effects[item.effect[0]]*item.strength*(1+.2*(s.gear[id]-1)));
    if(item.trait) add(...item.trait);
    if(item.set!==null) increment(sets,item.set,1);
  }
  for(const [tier,size] of Object.entries(sets)) {
    const [pair,trio,complete]=setTraits[tier];
    if(size>=2) add("depth",.12);
    if(size>=2) add(pair,.08);
    if(size>=3) {add("luck",.22);add(trio,.12);}
    if(size>=5) {add("manual",.30);add("auto",.30);add("travel",.25);add(complete,.20);}
  }
  for(const tree of trees) tree.nodes.forEach(([,effect,value],i)=>{
    if(s.skills[tree.id+i]) add(effect,value*(s.focus===tree.id?1:.5));
  });
  permanent.forEach(([, ,effect,value],i)=>add(effect,(s.relics[i]||0)*value));
  return result;
}

function output(s,kind,b=bonuses(s)) {
  const base=upgrades.reduce((sum,item)=>sum+(item.kind===kind ? item.output*(s.owned[item.id]||0) : 0), kind==="manual"?1:0);
  const legacy=s.earned.filter(id=>legacyBadges.some(row=>row[0]===id)).length;
  return base*(1+.03*(levelOf(s)-1)+.02*legacy+.005*(s.earned.length-legacy))*(1+.2*s.stars)*
    (1+(b[kind]||0))*(mines[s.active].rule==="zero"?1.2:1);
}

function price(item) {return Math.ceil(item.cost*COST_GROWTH**(state.owned[item.id]||0));}
function prestigeTarget() {return 20000*1.55**Math.min(state.resets,100);}
function prestigeReward() {return Math.floor(Math.sqrt(state.mined/prestigeTarget()));}

function buyMachine(id) {
  const item=upgrades.find(upgrade=>upgrade.id===id);
  if(!item || state.balance<price(item) || levelOf(state)<item.level || (state.owned[id]||0)>=UPGRADE_LIMIT) return false;
  state.balance-=price(item);
  increment(state.owned,id,1);
  record("machines");
  return true;
}

function depthRate(b=bonuses()) {
  const rate=output(state,"auto",b);
  if(rate<=0) return 0;
  const terrain={drone:1.28,storm:1.12,zero:1.2}[mineNow().rule]||1;
  return (.16+Math.min(.62,Math.log10(1+rate)*.14))*(1+(b.travel||0))*terrain;
}

function progressTrial(type,amount) {
  if(state.trial && trialGoals[state.trial.index].type===type) state.trial.progress+=amount;
}

function dig(amount,manual=false) {
  const region=regionNow();
  const actual=Math.min(amount,mineNow().depth-region.depth);
  region.depth+=actual;
  region.best=Math.max(region.best,region.depth);
  record("depthTotal",actual);
  if(manual) progressTrial("depth",amount);
  openNext();
}

function openNext() {
  const mine=mineNow(), region=regionNow();
  if(state.active===state.unlocked && state.active<mines.length-1 &&
      region.depth>=mine.depth && (!mine.boss || region.bossHp===0)) {
    state.unlocked++;
    state.insight+=2;
    announce("Открыта шахта «"+mines[state.unlocked].name+"»");
  }
}

function travel(raw) {
  const index=Number(raw);
  if(!Number.isInteger(index) || index<0 || index>state.unlocked || state.active===index || state.trial) return false;
  state.active=index;
  return true;
}

function drawRarity(b,remote) {
  const boosted=!remote && activeEvent("vein");
  const luck=(1+Math.min(3,b.luck||0))*(mineNow().rule==="rare"||mineNow().rule==="vein"?1.4:1)*(boosted?2.4:1)*(remote?.65:1);
  const roll=Math.random();
  const myth=.0015*luck*(1+(b.myth||0));
  if(roll<myth) return 4;
  if(roll<myth+.009*luck) return 3;
  if(roll<myth+.044*luck) return 2;
  if(roll<myth+.18*luck) return 1;
  return 0;
}

function gather(rolls,b,remote=false) {
  const region=regionNow();
  let best=null;
  // Simulate ordinary shifts precisely and sample large offline batches with bounded work.
  const draws=Math.min(rolls,2000);
  if(draws<1) return null;
  const factor=Math.floor(rolls/draws), rest=rolls%draws;
  for(let i=0;i<draws;i++) {
    const rarity=drawRarity(b,remote);
    const ore=mineNow().ores[rarity], qty=factor+(i<rest?1:0);
    increment(state.bag,ore.id,qty);
    increment(state.collection,ore.id,qty);
    region.samples+=qty;
    if(rarity) {region.rare+=qty;record("rare",qty);}
    if(!remote) {progressTrial("samples",qty);if(rarity) progressTrial("rare",qty);}
    if(!best||rarity>best.rarity) best=ore;
  }
  return best;
}

function startEvent(now,b) {
  const table=mineNow().rule==="forge"?["forge","forge","vein","surge"]:mineNow().rule==="vein"?["vein","vein","market","surge"]:["vein","surge","market","forge"];
  const type=table[Math.floor(Math.random()*table.length)];
  const duration=38000*(1+(b.duration||0))*(mineNow().rule==="event"?1.6:1);
  state.event={type,end:now+Math.min(180000,duration),mine:state.active};
  state.nextEvent=state.event.end+45000+Math.random()*80000;
  record("events");
  announce(eventLabels[type]+" · "+mineNow().name);
}

function manualMine() {
  const b=bonuses(), mine=mineNow(), region=regionNow();
  const crit=Math.random()<Math.min(.65,.05+(b.crit||0)+(mine.rule==="crit"?.12:0));
  const critBonus=mine.rule==="storm"?.65:0;
  const gain=output(state,"manual",b)*(crit?2+critBonus+(b.critPower||0):1)*(activeEvent("surge")?1.5:1);
  state.hits++;
  credit(gain);
  if(crit) record("crit");
  const depth=(crit?1.65:1)*(1+(b.depth||0))*(mine.rule==="hand"?1.25:mine.rule==="zero"?1.2:1);
  dig(depth,true);
  const ore=gather(mine.rule==="double"&&Math.random()<.30?2:1,b);
  if(ore?.rarity>=2) announce("Находка: "+ore.name,ore.rarity);
  if(mine.boss && region.depth>=mine.depth && region.bossHp!==0) {
    if(region.bossHp===null) {region.bossHp=mine.boss.hp;announce("Пробудился страж: "+mine.boss.name);}
    region.bossHp=Math.max(0,region.bossHp-(crit?2.2:1)*(1+(b.boss||0)+Math.min(2,Math.log10(1+gain)*.23)));
    if(region.bossHp===0) {
      region.wins++;
      if(!state.gear[mine.boss.id]) state.gear[mine.boss.id]=1;
      state.insight+=4;
      state.cores+=1;
      announce("Страж повержен: "+mine.boss.name+" · найден артефакт",3);
      openNext();
    }
  }
  return {gain,crit,ore};
}

function quote(ore,now=Date.now(),b=bonuses()) {
  const rarityPrice=[1,4,12,35,110][ore.rarity];
  const phase=Math.floor(now/90000);
  const market=1+.28*Math.sin(phase*1.9+ore.mine*1.2+ore.rarity);
  return rarityPrice*(1+ore.mine*.17)*market*(1+(b.sale||0))*
    (mines[ore.mine].rule==="market"?1.25:1)*(activeEvent("market")&&ore.mine===state.active?1.45:1);
}

function sellOre(id,limit) {
  const ore=oreById[id];
  const amount=Math.min(whole(limit),state.bag[id]||0);
  if(!ore||!amount) return false;
  state.bag[id]-=amount;
  state.coins=Math.round((state.coins+quote(ore)*amount)*10)/10;
  state.regions[ore.mine].sold+=amount;
  record("sold",amount);
  return true;
}

function refine(id,limit=1,b=bonuses(),away=false) {
  const ore=oreById[id];
  const batches=Math.min(Math.floor((state.bag[id]||0)/5),whole(limit));
  if(!ore||!batches) return false;
  const rule=mines[ore.mine].rule;
  const bonus=1+(b.refine||0)+(rule==="refine"?.35:rule==="forge"?.55:0)+
    (!away && activeEvent("forge")&&ore.mine===state.active?.55:0);
  state.bag[id]-=batches*5;
  state.alloy+=batches*(1+ore.rarity)*bonus;
  state.regions[ore.mine].refined+=batches;
  record("refined",batches);
  return true;
}

function gearRecipe(item,operation) {
  const rank=state.gear[item.id]||0, tier=item.set??Math.floor(item.mine/2);
  if(operation==="craft") {
    const rarity=tier>=7?2:tier>=4?1:0;
    return {coins:Math.ceil((18+item.slot*4)*1.57**tier),alloy:2+tier*2,ore:item.mine+"-"+rarity,qty:rarity?3+tier:6+tier*2};
  }
  if(operation==="upgrade") {
    const rarity=rank>=9&&tier>=5?4:rank>=8?3:rank>=7?2:rank>=5?1:0;
    return {coins:Math.ceil(18*1.36**tier*1.55**rank),alloy:2+tier+rank,ore:item.mine+"-"+rarity,qty:rarity>=2?Math.max(1,5-rarity):3+rank};
  }
  const rarity=tier>=7?3:tier>=5?2:tier>=3?1:0;
  return {coins:Math.ceil(22*1.45**tier),alloy:4+tier*2,ore:item.mine+"-"+rarity,qty:rarity>=2?4:4+tier};
}
function affordable(recipe) {
  return state.coins>=recipe.coins && state.alloy>=recipe.alloy && (state.bag[recipe.ore]||0)>=recipe.qty;
}
function pay(recipe) {
  state.coins-=recipe.coins;state.alloy-=recipe.alloy;state.bag[recipe.ore]-=recipe.qty;
}
function gearAction(id,operation) {
  const item=gearById[id];
  if(!item) return false;
  const rank=state.gear[id]||0;
  if(operation==="equip"&&rank) {
    if(state.equipped[item.slot]===id) delete state.equipped[item.slot];
    else state.equipped[item.slot]=id;
    return true;
  }
  const recipe=gearRecipe(item,operation);
  if(item.mine>state.unlocked || !affordable(recipe)) return false;
  if(operation==="craft" && !rank && item.set!==null) {
    pay(recipe);state.gear[id]=1;record("crafted");return true;
  }
  if(operation==="upgrade" && rank>0 && rank<10) {
    pay(recipe);state.gear[id]++;return true;
  }
  const prior=gearById["gear"+(item.set-1)+"-"+item.slot];
  if(operation==="combine" && !rank && item.set>0 && state.gear[prior.id]>=2) {
    pay(recipe);delete state.gear[prior.id];
    if(state.equipped[prior.slot]===prior.id) delete state.equipped[prior.slot];
    state.gear[id]=2;record("crafted");return true;
  }
  return false;
}

function buySkill(id) {
  const tree=trees.find(t=>id.startsWith(t.id));
  const index=Number(id.slice(tree?.id.length));
  const node=tree?.nodes[index], cost=1+index;
  if(!node || state.skills[id] || state.insight<cost || !node.slice(3).every(i=>state.skills[tree.id+i])) return false;
  state.insight-=cost;state.skills[id]=true;return true;
}

function changeFocus(id) {
  if(!trees.some(t=>t.id===id) || state.focus===id) return false;
  state.focus=id;return true;
}

function autoFactoryAvailable() {return state.skills.engineer3===true;}

function recurring(now=Date.now()) {
  const day=Math.floor(now/86400000);
  return [
    {id:"day",name:"Ежедневный контракт",period:String(day),key:day%2?"sold":"refined",target:day%2?25:5,reward:2},
    {id:"week",name:"Еженедельный контракт",period:String(Math.floor((day+3)/7)),key:"rare",target:120,reward:8}
  ].map(q=>{
    if(state.quests[q.id]?.period!==q.period) state.quests[q.id]={period:q.period,start:state.records[q.key]||0,claimed:false};
    return {...q,progress:(state.records[q.key]||0)-state.quests[q.id].start};
  });
}
function questProgress(q) {
  const region=state.regions[q.mine];
  return q.type==="depth"?region.best:region[q.type];
}
function claim(id) {
  const q=quests.find(q=>q.id===id);
  if(q && !state.quests[id] && q.mine<=state.unlocked && questProgress(q)>=q.target) {
    state.quests[id]=true;state.coins+=q.coins;state.insight+=q.insight;
  } else {
    const repeat=recurring().find(q=>q.id===id);
    if(!repeat || repeat.progress<repeat.target || state.quests[id].claimed) return false;
    state.quests[id].claimed=true;
    state.insight+=repeat.reward;state.coins+=repeat.reward*20;
    if(id==="week") state.cores+=2;
  }
  record("contracts");return true;
}

function performPrestige(now=Date.now()) {
  const reward=prestigeReward();
  if(reward<1) return false;
  state.stars+=reward;state.cores+=reward;state.resets++;state.trial=null;
  state.balance=0;state.mined=0;state.owned={};state.carry=0;state.factoryCarry=0;
  // Access to discovered mines, equipment, quest records and currencies survive rebirth.
  state.regions.forEach(region=>{region.depth=0;region.bossHp=null;});
  state.event=null;state.nextEvent=now+60000;
  return true;
}
function relicCost(index) {return 2+(state.relics[index]||0)*2;}
function buyRelic(raw) {
  const index=Number(raw);
  if(!permanent[index] || !state.resets || state.cores<relicCost(index) || (state.relics[index]||0)>=20) return false;
  state.cores-=relicCost(index);increment(state.relics,index,1);return true;
}

function startTrial(now=Date.now()) {
  if(state.active!==11 || !state.regions[11].wins || state.trial) return false;
  const index=(state.records.trials||0)%trialGoals.length;
  state.trial={index,end:now+trialGoals[index].time*1000,progress:0};return true;
}
function trialTarget(index) {
  return Math.ceil(trialGoals[index].depth*Math.min(2.5,1+.12*Math.floor((state.records.trials||0)/trialGoals.length)));
}
function settleTrial(now) {
  const trial=state.trial;
  if(!trial) return;
  if(now>trial.end) {state.trial=null;announce("Время испытания истекло");return;}
  if(trial.progress>=trialTarget(trial.index)) {
    record("trials");state.cores+=2+trial.index;state.insight+=2;state.trial=null;
    announce("Испытание пройдено · получены ядра",4);
  }
}

function simulate(now,away=false) {
  const elapsed=Math.min(OFFLINE_LIMIT,Math.max(0,(now-state.lastTick)/1000));
  state.lastTick=now;
  const b=bonuses(), rate=output(state,"auto",b);
  if(state.event?.end<=now) state.event=null;
  if(!away&&now>=state.nextEvent&&!state.event) startEvent(now,b);
  const real=elapsed*(away?Math.min(.9,.5+(b.offline||0)):1);
  const amount=real*rate*(!away&&activeEvent("surge")?1.5:1);
  credit(amount);
  if(rate>0 && real>0) {
    dig(real*depthRate(b));
    state.carry+=real*(.13+Math.min(.65,Math.log10(1+rate)*.16));
    const rolls=Math.floor(state.carry);
    state.carry-=rolls;
    if(rolls) {gather(rolls,b,true);record("autoCycles",rolls);}
    if(autoFactoryAvailable()&&state.factory) {
      const interval=12/(1+(b.factory||0));
      state.factoryCarry+=real;
      const batches=Math.floor(state.factoryCarry/interval);
      state.factoryCarry-=batches*interval;
      if(batches) refine(mineNow().ores[0].id,batches,b,away);
    }
  }
  settleTrial(now);
  return amount;
}

function badgeValue(b) {
  if(b.key.startsWith("guardian")) return state.regions[Number(b.key.slice(8))].wins;
  switch(b.key) {
    case "catalog":return Object.keys(state.collection).length;
    case "rate":return output(state,"auto");
    case "level":return levelOf(state);
    case "crafted":return state.records.crafted||0;
    default:return state[b.key]??state.records[b.key]??0;
  }
}
function updateBadges() {
  for(const badge of badges) if(!state.earned.includes(badge.id) && badgeValue(badge)>=badge.target) {
    state.earned.push(badge.id);announce("Достижение: "+badge.name);
  }
}
